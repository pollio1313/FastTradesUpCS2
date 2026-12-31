// Busca contratos nuevos entre todas las skins del mercado, sin mirar el inventario.
//
// Con la ganancia promedio como meta y un solo límite (el float promedio), a lo mejor siempre se llega con una o dos
// skins distintas. Por eso alcanza con probar todos los pares y sus cantidades: es rápido y da contratos fáciles de comprar.
import { CORTES, DESGASTES, RANGOS, desgaste, nombreMercado } from './skins.js';
import { crearNeto } from './dinero.js';
import { TAMANO } from './contrato.js';

const MARGEN = 0.003; // float promedio que tiene que sobrar antes de que algo baje de desgaste
const POR_COLECCION = 3; // para que una sola colección no ocupe toda la lista

/** Tramo de float que puede tener una skin dentro de un desgaste, o null si no existe en ese desgaste */
export function rangoDe(s, w) {
  const a = Math.max(s.min, RANGOS[w][0]), z = Math.min(s.max, RANGOS[w][1]);
  return z - a > 1e-6 ? [a, z] : null;
}
/** Float que se supone al comprar: `posicion` 0 = el más bajo del desgaste, 1 = el más alto */
export const floatSupuesto = (s, w, posicion) => { const r = rangoDe(s, w); return r && r[0] + posicion * (r[1] - r[0]); };

/** Skins -> lo que puede salir al gastar cada colección y rareza, con la forma que usa crearContexto */
export function salidasDe(skins) {
  const res = {};
  for (const s of skins) (res[`${s.col}|${s.rareza - 1}`] ??= []).push(s);
  return res;
}

/** Valor promedio de lo que da una colección en cada tramo de float promedio. NaN = falta algún precio */
function tramosDe(salen, st, vender, neto) {
  const cortes = [...new Set(salen.flatMap((s) => CORTES.map((c) => (c - s.min) / (s.max - s.min))))].filter((c) => c > 0 && c < 1).sort((a, b) => a - b);
  return [...cortes, Infinity].map((hasta, n) => {
    const desde = n ? cortes[n - 1] : 0, medio = (desde + Math.min(hasta, 1)) / 2;
    const netos = salen.map((s) => { const v = vender[nombreMercado(s.nombre, st, desgaste(s.min + medio * (s.max - s.min)))]; return v == null ? NaN : neto(v); });
    return { hasta, netos, valor: netos.reduce((a, b) => a + b, 0) / netos.length };
  });
}
/** El tramo que toca, o undefined si queda a menos de `margen` del corte siguiente */
function tramo(tramos, media, margen) {
  for (const t of tramos) if (media < t.hasta) return media <= t.hasta - margen ? t : undefined;
}
/** Vale n skins de la colección `a` y el resto de la `b`. Devuelve null si no es rentable, si falta un precio o si no llega a minProb */
function valuar(a, b, n, media, costo, minProb, margen) {
  const m = TAMANO - n, ta = tramo(a.tramos, media, margen), tb = m ? tramo(b.tramos, media, margen) : ta;
  if (!ta || !tb) return null;
  const ganancia = (n * ta.valor + m * tb.valor) / TAMANO - costo;
  if (!(ganancia > 0.005)) return null; // también descarta los NaN: falta un precio
  let prob = 0;
  for (const v of ta.netos) if (v - costo > 1e-9) prob += n / TAMANO / ta.netos.length;
  if (m) for (const v of tb.netos) if (v - costo > 1e-9) prob += m / TAMANO / tb.netos.length;
  return prob < minProb - 1e-9 ? null : { costo, ganancia, roi: costo > 0 ? ganancia / costo : Infinity, prob };
}
const parte = (x, n) => ({ nombre: x.s.nombre, w: x.w, float: x.float, precio: x.precio, n });
/** Colecciones que sirven para contratos, por 'colección|rareza', con lo que da cada una */
function agrupar(skins, { salidas, rareza, st, vender, neto }) {
  const res = new Map();
  for (const [clave, lista] of Object.entries(Object.groupBy(skins.filter((s) => s.rareza <= 5 && (!rareza || s.rareza === rareza)), (s) => `${s.col}|${s.rareza}`))) {
    if (salidas[clave]) res.set(clave, { col: lista[0].col, rareza: lista[0].rareza, lista, tramos: tramosDe(salidas[clave], st, vender, neto) });
  }
  return res;
}

/** Skins para comprar de una colección, sin las que cuestan más que otra de igual o menor float */
function candidatas(skins, grupo, st, comprar, posicion) {
  const lista = [];
  for (const s of skins) for (const w of DESGASTES) {
    const float = floatSupuesto(s, w, posicion), precio = comprar[nombreMercado(s.nombre, st, w)];
    if (float !== null && precio > 0) lista.push({ s, w, float, precio, x: (float - s.min) / (s.max - s.min), grupo });
  }
  lista.sort((a, b) => a.precio - b.precio || a.x - b.x);
  let menor = Infinity;
  return lista.filter((c) => c.x < menor - 1e-9 && ((menor = c.x), true));
}

const PUNTOS = { ganancia: (c) => c.ganancia, roi: (c) => c.roi, seguro: (c) => Math.round(c.prob * 1e4) * 1e4 + Math.min(c.roi, 99) };

/** Contratos comprando las 10.
 * @param {{skins: {nombre, col, rareza, min, max}[], comprar: Record<string, number>, vender: Record<string, number>, comision?, rareza?: number, st?: boolean, cols?: string[],
 *   maximo?: number, minProb?: number, objetivo?: 'ganancia'|'roi'|'seguro', posicion?: number, cuantos?: number}} o  rareza 0 = todas; maximo = lo que se gasta; cols = de qué colecciones se compra (si falta, de todas)
 * @returns {{partes: {nombre, w, float, precio, n}[], rareza, st, costo, compras, ganancia, roi, prob}[]} solo contratos rentables, del mejor al peor */
export function explorar({ skins, comprar, vender, comision = { tipo: 'steam' }, rareza = 0, st = false, cols = null, maximo = Infinity, minProb = 0, objetivo = 'roi', posicion = 0.6, cuantos = 40 }) {
  const puntos = PUNTOS[objetivo], mejores = new Map(), porRareza = new Map(), tope = cols ? Infinity : POR_COLECCION;
  for (const g of agrupar(cols ? skins.filter((s) => cols.includes(s.col)) : skins, { salidas: salidasDe(skins), rareza, st, vender, neto: crearNeto(comision) }).values()) {
    if (!porRareza.has(g.rareza)) porRareza.set(g.rareza, []);
    porRareza.get(g.rareza).push(...candidatas(g.lista, g, st, comprar, posicion));
  }
  const probar = (r, a, b, n) => {
    const m = TAMANO - n, costo = n * a.precio + m * b.precio;
    if (costo > maximo) return;
    const v = valuar(a.grupo, b.grupo, n, (n * a.x + m * b.x) / TAMANO, costo, minProb, MARGEN);
    if (!v) return;
    const c = { ...v, a, b, n, m, rareza: r }, clave = `${r}|${[a.grupo.col, b.grupo.col].sort().join('|')}`, antes = mejores.get(clave);
    if (!antes || puntos(c) > puntos(antes)) mejores.set(clave, c);
  };
  for (const [r, lista] of porRareza) lista.forEach((a, i) => {
    probar(r, a, a, TAMANO);
    for (let j = i + 1; j < lista.length; j++) for (let n = 1; n < TAMANO; n++) probar(r, a, lista[j], n);
  });
  const usos = new Map(), res = [];
  for (const { a, b, n, m, ...c } of [...mejores.values()].sort((x, y) => puntos(y) - puntos(x))) {
    const claves = [...new Set([a, ...(m ? [b] : [])].map((x) => `${c.rareza}|${x.grupo.col}`))];
    if (claves.some((k) => (usos.get(k) || 0) >= tope)) continue;
    claves.forEach((k) => usos.set(k, (usos.get(k) || 0) + 1));
    res.push({ ...c, st, compras: c.costo, partes: [parte(a, n), ...(m ? [parte(b, m)] : [])].sort((x, y) => y.n - x.n) });
    if (res.length === cuantos) break;
  }
  return res;
}

const PASO = 0.01, CASILLAS = Math.ceil(TAMANO / PASO) + TAMANO; // resolución de la suma de floats

/** Las propias tienen floats y costos distintos. Para cada cantidad n y cada suma de floats, la forma más barata de juntar n
 * (mochila). La suma se redondea; `x` guarda la verdadera, que es con la que se valúa */
function mochila(lista) {
  const N = Math.min(TAMANO, lista.length), usa = new Uint8Array(lista.length * (N + 1) * CASILLAS);
  const costo = Array.from({ length: N + 1 }, () => new Float64Array(CASILLAS).fill(Infinity)), x = costo.map(() => new Float64Array(CASILLAS));
  const pesos = lista.map((i) => Math.round(i.x / PASO));
  costo[0][0] = 0;
  lista.forEach((i, j) => {
    for (let n = Math.min(j + 1, N); n > 0; n--) for (let b = CASILLAS - 1; b >= pesos[j]; b--) {
      const c = costo[n - 1][b - pesos[j]] + i.costo;
      if (c < costo[n][b] - 1e-12) { costo[n][b] = c; x[n][b] = x[n - 1][b - pesos[j]] + i.x; usa[(j * (N + 1) + n) * CASILLAS + b] = 1; }
    }
  });
  const elegir = (n, b) => {
    const res = [];
    for (let j = lista.length - 1; n > 0; j--) if (usa[(j * (N + 1) + n) * CASILLAS + b]) { res.push(lista[j]); b -= pesos[j]; n--; }
    return res;
  };
  return { costo, x, elegir };
}
/** Los cortes de dos colecciones juntos, como suma de floats, dejando `margen` */
const topes = (a, b, margen) => [...new Set([...a.tramos, ...b.tramos].map((t) => t.hasta))].sort((x, y) => x - y).map((c) => (c - margen) * TAMANO);
/** Entre dos cortes todo vale lo mismo: de cada tramo alcanza con la casilla más barata */
function masBaratas(limites, costo, x, extra) {
  const mejor = new Array(limites.length).fill(-1);
  let l = 0;
  for (let b = 0; b < CASILLAS; b++) {
    if (costo[b] === Infinity) continue;
    const s = x[b] + extra;
    while (l > 0 && s < limites[l - 1]) l--;
    while (s >= limites[l]) l++;
    if (mejor[l] < 0 || costo[b] < costo[mejor[l]]) mejor[l] = b;
  }
  return mejor.filter((b) => b >= 0);
}
/** Suma de dos mochilas: para cada total, el reparto más barato */
function unir(ca, xa, cb, xb) {
  const costo = new Float64Array(CASILLAS).fill(Infinity), x = new Float64Array(CASILLAS), de = new Int16Array(CASILLAS), llenas = [];
  for (let q = 0; q < CASILLAS; q++) if (cb[q] < Infinity) llenas.push(q);
  for (let p = 0; p < CASILLAS; p++) {
    if (ca[p] === Infinity) continue;
    for (const q of llenas) {
      const s = p + q;
      if (s >= CASILLAS) break;
      if (ca[p] + cb[q] < costo[s] - 1e-12) { costo[s] = ca[p] + cb[q]; x[s] = xa[p] + xb[q]; de[s] = p; }
    }
  }
  return { costo, x, de };
}

/** Contratos que gastan skins propias: solas, juntando dos colecciones propias o completando con una comprada.
 * @param {{mias: {id, nombre, col, rareza, st, float, min, max, costo, origen?}[], usar?: string}} o  usar = nombre de la skin que tiene que estar; maximo = lo que se gasta en compras. Lo demás, como en explorar
 * @returns igual que explorar; en las partes propias, `propias` trae cada skin y `precio` es el costo promedio */
export function explorarMias({ skins, mias, usar = '', comprar, vender, comision = { tipo: 'steam' }, rareza = 0, st = false, maximo = Infinity, minProb = 0, objetivo = 'roi', posicion = 0.6, cuantos = 40 }) {
  const puntos = PUNTOS[objetivo], mejores = new Map(), porRareza = new Map();
  const grupos = agrupar(skins, { salidas: salidasDe(skins), rareza, st, vender, neto: crearNeto(comision) });
  const sirven = mias.filter((i) => i.st === st && Number.isFinite(i.costo) && grupos.has(`${i.col}|${i.rareza}`)).map((i) => ({ ...i, x: (i.float - i.min) / (i.max - i.min) }));
  for (const [clave, lista] of Object.entries(Object.groupBy(sirven, (i) => `${i.col}|${i.rareza}${usar && i.nombre === usar ? '|usar' : ''}`))) {
    const g = grupos.get(clave.replace(/\|usar$/, ''));
    if (!porRareza.has(g.rareza)) porRareza.set(g.rareza, []);
    porRareza.get(g.rareza).push({ grupo: g, lista, usada: clave.endsWith('|usar'), mochila: mochila(lista) });
  }
  const anotar = (c, clave) => { const antes = mejores.get(clave); if (!antes || puntos(c) > puntos(antes)) mejores.set(clave, c); };
  for (const [r, lotes] of porRareza) {
    const principales = usar ? lotes.filter((l) => l.usada) : lotes;
    if (!principales.length) continue;
    const mercado = [...grupos.values()].filter((g) => g.rareza === r).flatMap((g) => candidatas(g.lista, g, st, comprar, posicion));
    for (const a of principales) {
      const A = a.mochila, maxA = Math.min(TAMANO - 1, a.lista.length);
      if (a.lista.length >= TAMANO) for (const p of masBaratas(topes(a.grupo, a.grupo, 0), A.costo[TAMANO], A.x[TAMANO], 0)) {
        const v = valuar(a.grupo, a.grupo, TAMANO, A.x[TAMANO][p] / TAMANO, A.costo[TAMANO][p], minProb, 1e-6); // el float propio es exacto: no hace falta margen
        if (v) anotar({ ...v, a, p, n: TAMANO, compras: 0, rareza: r }, `${r}|${a.grupo.col}`);
      }
      for (const b of lotes) {
        if (b === a || (!usar && b.grupo.col < a.grupo.col)) continue;
        const B = b.mochila, limites = topes(a.grupo, b.grupo, 0);
        for (let n = Math.max(1, TAMANO - b.lista.length); n <= maxA; n++) {
          const j = unir(A.costo[n], A.x[n], B.costo[TAMANO - n], B.x[TAMANO - n]);
          for (const s of masBaratas(limites, j.costo, j.x, 0)) {
            const v = valuar(a.grupo, b.grupo, n, j.x[s] / TAMANO, j.costo[s], minProb, 1e-6);
            if (v) anotar({ ...v, a, p: j.de[s], b, q: s - j.de[s], n, compras: 0, rareza: r }, `${r}|${a.grupo.col}|${b.grupo.col}`);
          }
        }
      }
      const cortes = new Map();
      for (const c of mercado) {
        if (!cortes.has(c.grupo)) cortes.set(c.grupo, topes(a.grupo, c.grupo, MARGEN));
        for (let n = 1; n <= maxA; n++) {
          const m = TAMANO - n, compras = m * c.precio;
          if (compras > maximo) continue;
          for (const p of masBaratas(cortes.get(c.grupo), A.costo[n], A.x[n], m * c.x)) {
            const v = valuar(a.grupo, c.grupo, n, (A.x[n][p] + m * c.x) / TAMANO, A.costo[n][p] + compras, minProb, MARGEN);
            if (v) anotar({ ...v, a, p, c, n, compras, rareza: r }, `${r}|${a.grupo.col}|comprando ${c.grupo.col}`);
          }
        }
      }
    }
  }
  const propias = (lote, n, tope) => Object.values(Object.groupBy(lote.mochila.elegir(n, tope), (i) => `${i.nombre}|${desgaste(i.float)}|${i.origen}`)).map((l) => {
    const media = (f) => l.reduce((t, i) => t + f(i), 0) / l.length;
    return { nombre: l[0].nombre, w: desgaste(l[0].float), float: media((i) => i.float), precio: media((i) => i.costo), n: l.length, propias: l.map(({ id, float, costo, origen }) => ({ id, float, costo, origen })) };
  });
  const usos = new Map(), res = [];
  for (const { a, p: pa, b, q: pb, c, n, ...x } of [...mejores.values()].sort((y, z) => puntos(z) - puntos(y))) {
    // Variedad: ni siempre la misma compra ni, si no se pidió una skin, siempre la misma colección propia
    const cupos = [...(usar ? [] : [[`mía ${x.rareza} ${a.grupo.col}`, 12]]), ...(c ? [[`compra ${x.rareza} ${c.grupo.col}`, POR_COLECCION]] : [])];
    if (cupos.some(([k, tope]) => (usos.get(k) || 0) >= tope)) continue;
    cupos.forEach(([k]) => usos.set(k, (usos.get(k) || 0) + 1));
    res.push({ ...x, st, partes: [...propias(a, n, pa), ...(b ? propias(b, TAMANO - n, pb) : []), ...(c ? [parte(c, TAMANO - n)] : [])] });
    if (res.length === cuantos) break;
  }
  return res;
}
