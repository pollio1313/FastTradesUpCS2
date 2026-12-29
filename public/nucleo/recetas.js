// Recetas clásicas: N skins "buenas" y el resto de relleno, sin pasarse del float que asegura el desgaste buscado.
import { desgaste } from './skins.js';
import { TAMANO, evaluar, normalizar } from './contrato.js';

const porFloat = (l) => l.sort((a, b) => normalizar(a) - normalizar(b));

/** Usa los floats más altos (los más baratos) que todavía respetan el tope */
function mezclar(n, pool, ctx, { tope, bueno, relleno }) {
  let limite = 1;
  for (const i of pool) for (const s of ctx.posibles(i)) limite = Math.min(limite, (tope - s.min) / (s.max - s.min));
  const A = pool.filter((i) => desgaste(i.float) === bueno), B = pool.filter((i) => desgaste(i.float) === relleno);
  if (A.length < n || B.length < TAMANO - n) return null;
  const elegidas = [...A.slice(0, n), ...B.slice(0, TAMANO - n)];
  let suma = elegidas.reduce((t, i) => t + normalizar(i), 0);
  if (suma > limite * TAMANO) return null;
  for (;;) {
    let mejor = null;
    elegidas.forEach((v, k) => (desgaste(v.float) === bueno ? A : B).forEach((c) => {
      const sube = normalizar(c) - normalizar(v);
      if (sube > 1e-6 && !elegidas.includes(c) && suma + sube <= limite * TAMANO && (!mejor || sube > mejor.sube)) mejor = { k, c, sube };
    }));
    if (!mejor) return elegidas;
    elegidas[mejor.k] = mejor.c; suma += mejor.sube;
  }
}

/** Prueba con cada cantidad de `cantidades`, en una o dos colecciones (o en las marcadas), y se queda con la más rentable */
export function armarMezcla(items, ctx, { cantidades, cols, ...receta }) {
  const porCol = new Map();
  for (const i of items) if (ctx.posibles(i).length) { if (!porCol.has(i.col)) porCol.set(i.col, []); porCol.get(i.col).push(i); }
  const nombres = [...porCol.keys()];
  const juegos = cols?.size ? [[...cols]] : nombres.flatMap((a, x) => [[a], ...nombres.slice(x + 1).map((b) => [a, b])]);
  for (const n of cantidades) {
    let mejor = null;
    for (const juego of juegos) {
      const e = mezclar(n, porFloat(juego.flatMap((c) => porCol.get(c) || [])), ctx, receta);
      if (!e) continue;
      const r = evaluar(e, ctx), puntos = r.faltan ? -Infinity : r.ganancia;
      if (!mejor || puntos > mejor.puntos) mejor = { items: e, r, n, puntos };
    }
    if (mejor) return mejor;
  }
  return null;
}
