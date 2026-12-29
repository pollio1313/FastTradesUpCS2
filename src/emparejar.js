// Averigua qué compra del mercado corresponde a cada item del inventario.
//
// El historial de Steam trae el ID que la skin tenía con el vendedor, no el tuyo. Pero los ID suben con el tiempo:
// con los contratos (ID y hora exactos) se estima cuándo recibiste cada item y se busca la compra de ese nombre más cercana.
import { leerClave, nombreMercado } from '../public/nucleo/skins.js';
import { HORA } from './config.js';

const enOrden = (a, b) => (a.id - b.id) * (a.t - b.t) > 0;

/** Junta por nombre los items que tuvieron que salir de una compra y las compras de ese nombre */
function agrupar(items, historial, mercado) {
  const deContrato = new Set(historial.map((h) => h.salio.id)), grupos = new Map();
  const grupo = (n) => { if (!grupos.has(n)) grupos.set(n, { items: [], compras: [] }); return grupos.get(n); };
  for (const i of items) if (!deContrato.has(i.id)) grupo(i.nombre).items.push({ id: Number(i.id), clave: i.id, tope: Infinity });
  // Las ya vendidas o usadas en contratos también ocupan su compra
  for (const h of historial) for (const u of h.usados) {
    if (!u.id || deContrato.has(u.id)) continue;
    const { nombre, st, w } = leerClave(u.k);
    grupo(nombreMercado(nombre, st, w)).items.push({ id: Number(u.id), tope: h.fecha });
  }
  for (const v of Object.values(mercado.ventas)) if (!deContrato.has(v.id)) grupo(v.nombre).items.push({ id: Number(v.id), tope: v.fecha });
  for (const [clave, c] of Object.entries(mercado.compras)) grupo(c.nombre).compras.push({ ...c, clave });
  return grupos;
}

/** Puntos de referencia ID -> hora: los contratos, y los nombres con un solo item y una sola compra */
function referencias(grupos, historial) {
  const fijos = historial.filter((h) => h.salio.id).map((h) => ({ id: Number(h.salio.id), t: h.fecha })).sort((a, b) => a.id - b.id);
  const unicos = [...grupos.values()].filter((g) => g.items.length === 1 && g.compras.length === 1 && g.compras[0].fecha <= g.items[0].tope)
    .map((g) => ({ id: g.items[0].id, t: g.compras[0].fecha })).filter((u) => fijos.every((f) => enOrden(u, f))).sort((a, b) => a.id - b.id);
  // De los únicos queda la cadena más larga que respeta el orden, para descartar casualidades
  let mejor = null;
  unicos.forEach((u, n) => {
    u.largo = 1;
    for (const p of unicos.slice(0, n)) if (enOrden(p, u) && p.largo >= u.largo) { u.largo = p.largo + 1; u.previo = p; }
    if (!mejor || u.largo > mejor.largo) mejor = u;
  });
  const ref = [...fijos];
  for (let u = mejor; u; u = u.previo) ref.push(u);
  return ref.sort((a, b) => a.id - b.id);
}

/** Devuelve id -> hora estimada y margen de error, que crece al alejarse de las referencias */
function crearEstimador(ref) {
  const a0 = ref[0], z = ref[ref.length - 1], ritmo = (z.t - a0.t) / (z.id - a0.id);
  return (id) => {
    const n = ref.findIndex((r) => r.id >= id), a = ref[n - 1], b = ref[n];
    const t = a && b ? a.t + (id - a.id) * (b.t - a.t) / (b.id - a.id) : a0.id >= id ? a0.t + (id - a0.id) * ritmo : z.t + (id - z.id) * ritmo;
    return { t, margen: 12 * HORA + 0.25 * Math.min(...[a, b, n < 0 ? z : null].filter(Boolean).map((r) => Math.abs(t - r.t))) };
  };
}

/** @returns {Map<string, {nombre, fecha, precio, clave, origen}>} id del item -> su compra.
 * Lo que ya está en mercado.enlaces queda como está: solo se reparten los items y las compras que sobran. */
export function emparejarCompras(inventario, historial, mercado) {
  const grupos = agrupar(inventario, historial, mercado), ref = referencias(grupos, historial), res = new Map();
  if (ref.length < 2) return res;
  const estimar = crearEstimador(ref), tomadas = new Set(Object.values(mercado.enlaces));
  for (const g of grupos.values()) {
    const items = g.items.filter((i) => !mercado.enlaces[i.id]), compras = g.compras.filter((c) => !tomadas.has(c.clave));
    if (!compras.length || !items.some((i) => i.clave)) continue;
    items.sort((a, b) => a.id - b.id); compras.sort((a, b) => a.fecha - b.fecha);
    // Empareja en orden con la menor diferencia de hora total; dejar un item sin compra cuesta su margen
    const M = compras.length + 1, costo = [new Float64Array(M)], paso = [null];
    items.forEach((i, n) => {
      const e = estimar(i.id), ant = costo[n], fila = new Float64Array(M), p = new Uint8Array(M);
      fila[0] = ant[0] + e.margen;
      for (let m = 1; m < M; m++) {
        const c = compras[m - 1], dif = Math.abs(c.fecha - e.t);
        fila[m] = ant[m] + e.margen;
        if (fila[m - 1] <= fila[m]) { fila[m] = fila[m - 1]; p[m] = 1; }
        if (dif <= e.margen && c.fecha <= i.tope && ant[m - 1] + dif < fila[m]) { fila[m] = ant[m - 1] + dif; p[m] = 2; }
      }
      costo.push(fila); paso.push(p);
    });
    for (let n = items.length, m = compras.length; n > 0;) {
      if (paso[n][m] === 1) { m--; continue; }
      if (paso[n][m] === 2) { m--; if (items[n - 1].clave) res.set(items[n - 1].clave, { ...compras[m], origen: 'mercado' }); }
      n--;
    }
  }
  return res;
}
