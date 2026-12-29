// Búsqueda del mejor contrato entre todas las combinaciones de 10 skins de un grupo.
//
// Con 150 skins hay ~10^15 combinaciones. El truco: lo que vale cada resultado solo cambia cuando el float promedio
// cruza un desgaste. Se parte el eje del float en esos tramos y, dentro de cada uno, cada skin aporta un valor fijo
// (su parte del resultado menos su costo), así que el problema pasa a ser una mochila: elegir 10 skins de valor
// máximo cuya suma de floats caiga en el tramo. Se resuelve con programación dinámica sobre (cantidad, suma).
import { CORTES, claveGrupo, desgaste, nombreMercado } from './skins.js';
import { TAMANO, evaluar, normalizar } from './contrato.js';

const PASO = 0.002; // resolución de la suma de floats
const CASILLAS = Math.ceil(TAMANO / PASO) + 2;
const BORDE = 1e-6; // distancia que se deja a cada corte de desgaste
const suma = (l) => l.reduce((t, x) => t + x, 0);

/** Tramos de float promedio en los que ningún resultado cambia de desgaste */
function tramos(items, ctx, floats) {
  const orden = [...floats].sort((a, b) => a - b);
  const min = suma(orden.slice(0, TAMANO)) / TAMANO, max = suma(orden.slice(-TAMANO)) / TAMANO;
  const cortes = new Set(), vistas = new Set();
  for (const i of items) {
    if (vistas.has(i.col)) continue;
    vistas.add(i.col);
    for (const s of ctx.posibles(i)) for (const c of CORTES) {
      const donde = (c - s.min) / (s.max - s.min);
      if (donde > min && donde < max) cortes.add(donde);
    }
  }
  const bordes = [min - 0.001, ...[...cortes].sort((a, b) => a - b), max + 0.001];
  return bordes.slice(1).map((hasta, n) => [(bordes[n] + BORDE) * TAMANO, (hasta - BORDE) * TAMANO]).filter(([a, b]) => b > a);
}

/** Aporte de cada colección al valor esperado si el float promedio es `medio`. NaN = falta un precio */
function aportes(items, ctx, medio, faltan) {
  const porCol = new Map();
  for (const i of items) {
    if (porCol.has(i.col)) continue;
    const salen = ctx.posibles(i);
    let total = 0;
    for (const s of salen) {
      const clave = nombreMercado(s.nombre, i.st, desgaste(s.min + medio * (s.max - s.min))), v = ctx.mercado[clave];
      if (v == null) { faltan.add(clave); total = NaN; } else total += ctx.neto(v) / salen.length;
    }
    porCol.set(i.col, total / TAMANO);
  }
  return porCol;
}

/** Mochila de un tramo: 10 skins de valor máximo con suma de floats entre lo y hi. Devuelve índices o null */
function mochila(floats, valores, lo, hi, piso) {
  const n = floats.length, val = [], sum = [], tope = new Int32Array(TAMANO + 1).fill(-1);
  const previo = new Int16Array(n * (TAMANO + 1) * CASILLAS).fill(-1);
  for (let c = 0; c <= TAMANO; c++) { val.push(new Float64Array(CASILLAS).fill(-Infinity)); sum.push(new Float64Array(CASILLAS)); }
  val[0][0] = 0; tope[0] = 0;
  for (let j = 0; j < n; j++) {
    const x = floats[j], v = valores[j];
    for (let c = Math.min(j, TAMANO - 1); c >= 0; c--) {
      const va = val[c], sa = sum[c], vb = val[c + 1], sb = sum[c + 1], base = (j * (TAMANO + 1) + c + 1) * CASILLAS;
      for (let b = 0; b <= tope[c]; b++) {
        if (va[b] === -Infinity) continue;
        const s = sa[b] + x;
        if (s > hi) continue;
        const d = Math.floor(s / PASO);
        if (va[b] + v > vb[d]) { vb[d] = va[b] + v; sb[d] = s; previo[base + d] = b; if (d > tope[c + 1]) tope[c + 1] = d; }
      }
    }
  }
  let fin = -1;
  for (let b = 0; b <= tope[TAMANO]; b++) if (sum[TAMANO][b] >= lo && val[TAMANO][b] > (fin < 0 ? piso : val[TAMANO][fin])) fin = b;
  if (fin < 0) return null;
  const elegidos = [];
  for (let j = n - 1, c = TAMANO, b = fin; c > 0; j--) {
    const p = previo[(j * (TAMANO + 1) + c) * CASILLAS + b];
    if (p >= 0) { elegidos.push(j); b = p; c--; }
  }
  return { elegidos, valor: val[TAMANO][fin] };
}

/** Maximiza (valor esperado - lambda * costo). Con `todos` devuelve el mejor de cada tramo; si no, solo el mejor */
function maximizar(items, ctx, lambda, faltan, todos = false) {
  const floats = items.map(normalizar), hallados = [];
  let piso = -Infinity;
  for (const [lo, hi] of tramos(items, ctx, floats)) {
    const porCol = aportes(items, ctx, (lo + hi) / 2 / TAMANO, faltan), indices = [], valores = [];
    items.forEach((i, j) => {
      const a = porCol.get(i.col);
      if (!Number.isNaN(a)) { indices.push(j); valores.push(a - lambda * ctx.costo(i)); }
    });
    if (indices.length < TAMANO) continue;
    // Cota: ni juntando las 10 de más valor, sin mirar floats, se supera lo que ya hay
    if (suma([...valores].sort((a, b) => b - a).slice(0, TAMANO)) <= piso + 1e-9) continue;
    const r = mochila(indices.map((j) => floats[j]), valores, lo, hi, piso);
    if (!r) continue;
    hallados.push({ items: r.elegidos.map((k) => items[indices[k]]), valor: r.valor });
    if (!todos) piso = r.valor;
  }
  return hallados.sort((a, b) => b.valor - a.valor);
}

const PUNTAJES = {
  ganancia: (r) => [r.ganancia],
  roi: (r) => [r.roi ?? (r.ganancia > 0 ? Infinity : -Infinity)],
  seguro: (r) => [Math.round(r.prob * 1e6), r.ganancia],
};
export const OBJETIVOS = Object.keys(PUNTAJES);

/** Compara puntajes en orden: el segundo criterio solo desempata */
function supera(a, b) {
  for (let n = 0; n < a.length; n++) {
    if (a[n] > b[n] + 1e-9) return true;
    if (a[n] < b[n] - 1e-9) return false;
  }
  return false;
}

/** Cambia de a una skin mientras mejore: corrige lo que la mochila pierde por redondear la suma de floats */
function pulir(inicial, items, ctx, puntaje) {
  let actual = inicial, r = evaluar(actual, ctx);
  for (let vuelta = 0; vuelta < 25; vuelta++) {
    let mejora = null;
    const usadas = new Set(actual);
    for (let k = 0; k < TAMANO; k++) for (const nueva of items) {
      if (usadas.has(nueva)) continue;
      const prueba = actual.with(k, nueva), rp = evaluar(prueba, ctx);
      if (!rp.faltan && supera(puntaje(rp), puntaje(mejora?.r ?? r))) mejora = { items: prueba, r: rp };
    }
    if (!mejora) break;
    ({ items: actual, r } = mejora);
  }
  return { items: actual, r };
}

/** El mejor contrato de un grupo de skins de la misma rareza y tipo.
 * - ganancia: mayor ganancia promedio en dólares.
 * - roi: mayor ganancia por dólar gastado.
 * - seguro: mayor probabilidad de ganar; entre iguales, la de mayor ganancia. Es heurístico: esa probabilidad no
 *   se puede sumar skin por skin, así que se parte del mejor contrato de cada tramo y se mejora cambiando de a una.
 * @returns {{mejor: {items, r}|null, faltan: string[]}} faltan = nombres sin precio que limitaron la búsqueda */
export function buscarMejor(items, ctx, objetivo = 'ganancia') {
  const puntaje = PUNTAJES[objetivo], faltan = new Set();
  const sirven = items.filter((i) => ctx.posibles(i).length && ctx.costo(i) !== undefined);
  const salir = (mejor) => ({ mejor, faltan: [...faltan] });
  if (sirven.length < TAMANO) return salir(null);
  let semillas = maximizar(sirven, ctx, 1, faltan, objetivo === 'seguro').slice(0, 6);
  if (!semillas.length) return salir(null);
  if (objetivo === 'roi') {
    // Dinkelbach: maximizar esperado/costo equivale a maximizar esperado - λ·costo con λ = el mejor cociente hallado
    for (let vuelta = 0, lambda = -Infinity; vuelta < 8; vuelta++) {
      const r = evaluar(semillas[0].items, ctx), cociente = r.costo > 0 ? r.esperado / r.costo : null;
      if (cociente === null || cociente <= lambda + 1e-9) break;
      lambda = cociente;
      const siguiente = maximizar(sirven, ctx, lambda, faltan);
      if (!siguiente.length) break;
      semillas = siguiente;
    }
  }
  let mejor = null;
  for (const s of semillas) {
    const p = pulir(s.items, sirven, ctx, puntaje);
    if (!p.r.faltan && (!mejor || supera(puntaje(p.r), puntaje(mejor.r)))) mejor = p;
  }
  return salir(mejor);
}

/** Reparte todo el inventario en contratos rentables: toma el mejor, saca esas skins y repite.
 * Es voraz: cada contrato es el mejor con lo que queda, aunque el reparto global podría no ser el óptimo. */
export function planificar(items, ctx, objetivo = 'ganancia', avance = () => {}) {
  const grupos = new Map(), plan = [], faltan = new Set();
  for (const i of items) { const k = claveGrupo(i); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(i); }
  for (const [grupo, lista] of grupos) {
    for (let quedan = lista; quedan.length >= TAMANO;) {
      const b = buscarMejor(quedan, ctx, objetivo);
      b.faltan.forEach((f) => faltan.add(f));
      if (!b.mejor || b.mejor.r.ganancia < 0.005) break;
      plan.push({ grupo, ...b.mejor });
      avance(plan.length);
      const usadas = new Set(b.mejor.items);
      quedan = quedan.filter((i) => !usadas.has(i));
    }
  }
  return { plan: plan.sort((a, b) => b.r.ganancia - a.r.ganancia), faltan: [...faltan] };
}
