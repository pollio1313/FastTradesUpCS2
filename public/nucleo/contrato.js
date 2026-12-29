// Matemática de un contrato: qué puede salir, con qué float, con qué probabilidad y cuánto deja.
import { CORTES, desgaste, nombreMercado } from './skins.js';
import { crearNeto } from './dinero.js';

export const TAMANO = 10;

/** Float llevado a 0..1 dentro del rango propio de la skin */
export const normalizar = (i) => (i.float - i.min) / (i.max - i.min);

/** Todo lo que hace falta para valuar un contrato, a partir de datos que se pueden mandar a un worker.
 * base 'pagado': lo que costó la skin (si no se sabe, lo que darían hoy).
 * base 'hoy': lo que darían hoy por ella, o sea lo que se resigna al gastarla (costo de oportunidad). */
export function crearContexto({ salidas, mercado, comision = { tipo: 'steam' }, base = 'pagado' }) {
  const neto = crearNeto(comision);
  const costo = (i) => {
    const pagado = i.compra ?? undefined, hoy = i.hoy == null ? undefined : neto(i.hoy);
    return base === 'hoy' ? hoy ?? pagado : pagado ?? hoy;
  };
  return { mercado, neto, costo, posibles: (i) => salidas[`${i.col}|${i.rareza}`] || [] };
}

/** Distribución de resultados. Cada skin pesa 1/10 y reparte ese peso por igual entre las salidas de su colección.
 * @returns {{media: number, filas: {nombre, st, p, float, clave, img, color}[]}} media = float normalizado promedio */
export function distribucion(entradas, posibles) {
  const media = entradas.reduce((t, i) => t + normalizar(i), 0) / entradas.length;
  const porNombre = new Map();
  for (const i of entradas) {
    const salen = posibles(i);
    for (const s of salen) {
      const fila = porNombre.get(s.nombre);
      const p = 1 / entradas.length / salen.length;
      if (fila) { fila.p += p; continue; }
      const float = s.min + media * (s.max - s.min);
      porNombre.set(s.nombre, { nombre: s.nombre, st: i.st, p, float, clave: nombreMercado(s.nombre, i.st, desgaste(float)), min: s.min, max: s.max, img: s.img, color: s.color });
    }
  }
  return { media, filas: [...porNombre.values()] };
}

/** Cuánto puede subir el float promedio antes de que algún resultado baje de desgaste */
function margenDeFloat(media, filas) {
  let proximo = null;
  for (const f of filas) for (const corte of CORTES) {
    const donde = (corte - f.min) / (f.max - f.min);
    if (donde > media && donde <= 1 && (!proximo || donde < proximo.donde)) proximo = { donde, nombre: f.nombre, de: desgaste(f.float) };
  }
  return proximo && { margen: proximo.donde - media, nombre: proximo.nombre, de: proximo.de };
}

/** Valúa un contrato. Si `faltan` > 0 hay precios desconocidos y los totales no son confiables. */
export function evaluar(entradas, ctx) {
  const { media, filas } = distribucion(entradas, ctx.posibles);
  let costo = 0, faltan = 0;
  for (const i of entradas) {
    const c = ctx.costo(i);
    if (c === undefined) faltan++; else costo += c;
  }
  let esperado = 0, prob = 0, cuadrados = 0, peor = Infinity, mejor = -Infinity;
  for (const f of filas) {
    const v = ctx.mercado[f.clave];
    f.valor = v ?? undefined;
    if (v == null) { faltan++; continue; }
    f.neto = ctx.neto(v);
    f.ganancia = f.neto - costo;
    esperado += f.p * f.neto;
    cuadrados += f.p * f.neto * f.neto;
    if (f.ganancia > 1e-9) prob += f.p;
    peor = Math.min(peor, f.ganancia);
    mejor = Math.max(mejor, f.ganancia);
  }
  const ganancia = esperado - costo;
  return { filas, media, costo, faltan, esperado, ganancia, roi: costo > 0 ? ganancia / costo : null, prob, peor, mejor,
    desvio: Math.sqrt(Math.max(0, cuadrados - esperado * esperado)), margen: margenDeFloat(media, filas) };
}
