// Pestaña Estadísticas: balance, suerte, historial y órdenes de compra
import { DESGASTES, leerNombreMercado } from '../nucleo/skins.js';
import { medirSuerte } from '../nucleo/suerte.js';
import { $, avisar, color, conSigno, dialogo, el, elegido, enviar, fichas, foto, leer, pct, pctSigno, plural, svg, usd } from './dom.js';
import { estado, neto } from './estado.js';
import { dibujar, graficar } from './grafico.js';
import { pintarAnalisis } from './tableros.js';

let recargar = async () => {};
const abiertas = new Set(), detalles = new Set(); // colecciones y contratos desplegados

/** Si ya se vendió, lo que Steam pagó de verdad; si no, el precio estimado menos la comisión */
const recibido = (x) => (x.vendido ? x.vendido.neto : x.precio === null ? null : neto(x.precio));

function analizar(h) {
  const costo = h.usados.some((u) => u.precio === null) ? null : h.usados.reduce((t, u) => t + u.precio, 0), r = recibido(h.salio), resultado = costo === null || r === null ? null : r - costo;
  const s = h.clave && h.posibles ? medirSuerte([h], neto) : null;
  // Suerte = lo que salió contra el promedio de lo que podía salir, todo a los mismos precios
  return { h, costo, recibido: r, resultado, esperado: resultado !== null && s?.n ? resultado - s.diferencia : null };
}

// ---- Cuánto falta para poder vender ----

function falta(ms) {
  const m = Math.ceil(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `${d} d${h ? ` ${h} h` : ''}` : h ? `${h} h` : `${m} min`;
}
function ponerEspera(e) {
  const t = Number(e.dataset.libera), listo = t <= Date.now();
  e.textContent = listo ? 'Lista para vender' : `Se puede vender en ${falta(t - Date.now())}`;
  e.title = listo ? '' : new Date(t).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
}
function espera(x) {
  if (x.vendido) return el('small', { className: 'espera gana' }, `Vendida el ${new Date(x.vendido.fecha).toLocaleDateString('es-AR')}`);
  if (x.enVenta) return el('small', { className: 'espera' }, 'Publicada en el mercado');
  if (!x.libera) return null;
  const e = el('small', { className: 'espera', data: { libera: x.libera } });
  ponerEspera(e);
  return e;
}

// ---- Historial ----

function filaContrato({ h, costo, recibido: r, resultado }) {
  const { salio } = h, v = salio.vendido, faltan = [...h.usados, salio].find((x) => x.precio === null && x.k.includes('|')), abierto = detalles.has(h.fecha);
  const precio = el('input', { type: 'number', min: 0, step: 0.01, value: salio.precio ?? '', disabled: Boolean(v), 'aria-label': `Precio de venta de ${salio.k}`,
    onchange: () => { if (precio.value !== '') guardar('/api/venta', { fecha: h.fecha, v: Number(precio.value) }); } });
  const fila = el('tr', { className: abierto ? 'abierta' : '' }, el('td', {}, new Date(h.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })),
    el('td', {}, el('div', { className: 'item', '--r': salio.color || null }, foto(salio.img), el('div', {}, el('b', {}, salio.k.replace(/\|(\w\w)$/, ' $1')), espera(salio)))),
    el('td', { className: 'num' }, costo === null ? 'faltan precios' : usd(costo)), el('td', { className: 'num' }, v ? usd(salio.precio) : precio),
    el('td', { className: 'num' }, r === null ? '' : usd(r)), el('td', { className: `num fuerte ${resultado === null ? '' : color(resultado)}` }, resultado === null ? '' : conSigno(resultado),
      // Solo en lo vendido: es lo que rindió de verdad, no una estimación
      v && costo > 0 && resultado !== null && el('small', { className: 'retorno', title: 'Lo que ganaste con esta venta sobre lo que costó el contrato, ya descontada la comisión' }, pctSigno(resultado / costo))),
    el('td', {}, h.posibles && el('button', { className: 'enlace', 'aria-expanded': String(abierto), onclick: () => { if (abierto) detalles.delete(h.fecha); else detalles.add(h.fecha); pintarEstadisticas(); } }, abierto ? 'Cerrar' : 'Qué podía salir'),
      faltan && el('button', { className: 'enlace', onclick: () => completar(faltan.k) }, 'Completar')));
  if (!abierto || !h.posibles) return [fila];
  const medio = h.posibles.every((x) => x.v !== null) ? h.posibles.reduce((t, x) => t + x.p * neto(x.v), 0) : null;
  return [fila, el('tr', { className: 'detalle' }, el('td', { colspan: 7 },
    el('div', { className: 'posibles' }, [...h.posibles].sort((a, b) => (b.v ?? 0) - (a.v ?? 0)).map((x) => el('div', { className: `posible${x.clave === h.clave ? ' salio' : ''}` }, foto(x.img),
      el('div', {}, el('div', {}, x.clave), el('small', {}, `${x.clave === h.clave ? 'Te salió. ' : ''}${pct(x.p)}, ${x.v === null ? 'sin precio' : `recibís ${usd(neto(x.v))}`}`))))),
    el('small', {}, `${medio === null ? '' : `Promedio de lo que podía salir: ${usd(medio)}. `}${h.reconstruido ? 'Reconstruido a partir del float, con precios de hoy.' : 'Con los precios del momento del contrato.'}`)))];
}

/** Una fila por colección (la del arma que salió) con sus totales; al tocarla se ven sus contratos */
function porColeccion(lista) {
  const grupos = Object.entries(Object.groupBy(lista, (a) => a.h.salio.col || '')).map(([k, l]) => {
    const con = l.filter((a) => a.resultado !== null);
    return { k, l, costo: con.reduce((t, a) => t + a.costo, 0), recibe: con.reduce((t, a) => t + a.recibido, 0), n: con.length, vendidas: l.filter((a) => a.h.salio.vendido).length };
  }).sort((a, b) => (b.recibe - b.costo) - (a.recibe - a.costo));
  return grupos.flatMap((g) => {
    const ver = abiertas.has(g.k), d = g.recibe - g.costo;
    return [el('tr', { className: 'coleccion' }, el('td', {}, el('button', { className: 'enlace', 'aria-expanded': String(ver), onclick: () => { if (ver) abiertas.delete(g.k); else abiertas.add(g.k); pintarEstadisticas(); } }, `${ver ? '▾' : '▸'} ${g.k || 'Sin colección'}`)),
      el('td', {}, plural(g.l.length, 'contrato', 'contratos')), el('td', { className: 'num' }, usd(g.costo)), el('td', { className: 'num' }, plural(g.vendidas, 'vendida', 'vendidas')), el('td', { className: 'num' }, usd(g.recibe)),
      el('td', { className: `num ${g.n ? color(d) : ''}` }, g.n ? `${conSigno(d)} (${pctSigno(g.costo ? d / g.costo : null)})` : 'faltan precios'), el('td', {})), ...(ver ? g.l.toReversed().flatMap(filaContrato) : [])];
  });
}

function pintarSuerte(lista) {
  const s = medirSuerte(lista.filter((a) => a.h.clave && a.h.posibles).map((a) => a.h), neto);
  $('suerte').hidden = s.n < 5 || s.percentil === null;
  if ($('suerte').hidden) return;
  const z = s.diferencia / s.desvio, frase = Math.abs(z) < 1 ? 'Tus resultados están dentro de lo normal: el balance refleja tus decisiones, no la suerte.'
    : z > 0 ? 'Te fue mejor de lo esperable. Parte del balance es buena suerte: no cuentes con que se repita.' : 'Te fue peor de lo esperable. Con las mismas decisiones, lo normal es que te vaya mejor.';
  // La campana: todos los resultados que podían darse con estos mismos contratos, y dónde cayó el tuyo
  const x = (v) => (Math.max(-3.2, Math.min(3.2, v)) + 3.2) / 6.4 * 600, alto = (v) => 165 - 150 * Math.exp(-v * v / 2), pasos = Array.from({ length: 129 }, (_, n) => -3.2 + n * 0.05), zz = Math.max(-3.2, Math.min(3.2, z));
  const curva = (l) => l.map((v) => `${x(v)},${alto(v)}`).join(' '), peores = [...pasos.filter((v) => v < zz), zz];
  $('suerte').replaceChildren(el('div', {}, el('h2', {}, Math.abs(z) < 1 ? 'No fue suerte' : z > 0 ? 'Tuviste suerte' : 'Tuviste mala suerte'), el('p', {}, frase),
    el('p', {}, `Saliste ${conSigno(s.diferencia)} contra el promedio de lo que podía tocarte en ${plural(s.n, 'contrato', 'contratos')}. De cada 100 personas con estos mismos contratos, a unas ${Math.round(s.percentil * 100)} les habría ido peor. Es una aproximación: con pocos contratos, orientativa.`)),
  el('div', { className: 'campana' }, svg('svg', { viewBox: '0 0 600 168', role: 'img', 'aria-label': `Más suerte que el ${pct(s.percentil, 0)}` },
    svg('polygon', { points: `0,165 ${curva(pasos)} 600,165`, fill: 'var(--campo)' }), svg('polygon', { points: `0,165 ${curva(peores)} ${x(zz)},165`, fill: 'var(--marca)', opacity: 0.85 }),
    svg('polyline', { points: curva(pasos), fill: 'none', stroke: 'var(--sec)', 'stroke-width': 1.5 }), svg('line', { x1: x(zz), x2: x(zz), y1: 0, y2: 165, stroke: 'var(--txt)', 'stroke-width': 3 }), svg('line', { x1: 0, x2: 600, y1: 165, y2: 165, stroke: 'var(--sec)' })),
  el('div', { className: 'eje' }, [[-2, conSigno(-2 * s.desvio)], [0, 'lo esperable'], [2, conSigno(2 * s.desvio)]].map(([v, t]) => el('span', { '--x': `${x(v) / 6}%` }, t)))));
}

export function pintarEstadisticas() {
  const lista = estado.historial.map(analizar), con = lista.filter((a) => a.resultado !== null), suma = (k) => con.reduce((t, a) => t + a[k], 0);
  const g = suma('costo'), r = suma('recibido'), vendidos = lista.filter((a) => a.h.salio.vendido), porCol = elegido('verHist') === 'coleccion';
  $('hist').replaceChildren(el('tr', {}, (porCol ? ['Colección', 'Contratos', 'Costo', 'Vendidas', 'Recibís', 'Resultado', ''] : ['Fecha', 'Salió', 'Costo', 'Precio de venta', 'Recibís', 'Resultado', '']).map((t, n) => el('th', { scope: 'col', className: n > 1 && n < 6 ? 'num' : '' }, t))),
    ...(porCol ? porColeccion(lista) : lista.toReversed().flatMap(filaContrato)));
  $('stats').replaceChildren(fichas([['Balance total', conSigno(r - g), color(r - g)], ['Gastado', usd(g)], ['Recibido', usd(r), '', 'Lo vendido más lo que recibirías por lo que falta vender'], ['Rendimiento', pctSigno(g ? (r - g) / g : null), color(r - g)],
    ['Con ganancia', `${con.filter((a) => a.resultado > 0).length} de ${con.length}`], ['Vendidas', `${vendidos.length} de ${lista.length}`], ['Cobrado en ventas', usd(vendidos.reduce((t, a) => t + a.recibido, 0))]]));
  pintarSuerte(lista); graficar(con); pintarAnalisis(con);
}

async function guardar(ruta, datos) { try { await enviar(ruta, datos); } catch (e) { avisar(e.message); } recargar(); }
async function completar(k) {
  const t = await dialogo({ titulo: 'Precio', texto: k.replace(/\|(\w\w)$/, ' $1'), entrada: '', cancelar: true, accion: 'Guardar' });
  if (!t?.trim()) return;
  const v = Number(t.replace(',', '.'));
  if (!(v >= 0)) { avisar('Escribí solo un número, sin separador de miles.'); return; }
  guardar('/api/precio', { k, v });
}

// ---- Órdenes ----

export async function verOrdenes() {
  $('ordenes').textContent = 'Cargando...';
  let ordenes;
  try { ordenes = await leer('/api/ordenes'); } catch (e) { $('ordenes').textContent = e.message; return; }
  if (!ordenes.length) { $('ordenes').textContent = 'No tenés órdenes de CS2 activas.'; return; }
  const orden = [...DESGASTES, ''], total = ordenes.reduce((t, o) => t + o.precio * o.resta, 0);
  for (const o of ordenes) { const { conPrefijo, w } = leerNombreMercado(o.nombre); Object.assign(o, { skin: conPrefijo, w }); }
  ordenes.sort((a, b) => orden.indexOf(a.w) - orden.indexOf(b.w));
  // Una sección por colección; en cada skin, una barra por desgaste con lo que ya se compró
  $('ordenes').replaceChildren(fichas([['Falta comprar por', `${ordenes[0].dolares ? 'US' : ''}${usd(total)}`]]),
    ...Object.entries(Object.groupBy(ordenes, (o) => o.col)).sort(([a], [b]) => !a - !b || a.localeCompare(b)).map(([col, l]) => el('section', {}, el('h3', {}, col || 'Sin colección'),
      Object.entries(Object.groupBy(l, (o) => o.skin)).sort(([a], [b]) => a.localeCompare(b)).map(([skin, x]) => el('div', { className: 'orden', '--r': x[0].color || null }, foto(x[0].img) || el('span'),
        el('div', {}, el('b', {}, skin), x.map((o) => el('div', { className: 'pedido', title: `Compradas ${o.cantidad - o.resta} de ${o.cantidad}` }, el('span', {}, o.w), el('i', { '--hecho': `${(o.cantidad - o.resta) / o.cantidad * 100}%` }), el('span', {}, `${o.cantidad - o.resta}/${o.cantidad}`), el('span', {}, usd(o.precio))))))))));
}

export function iniciar(alRecargar) {
  recargar = alRecargar;
  $('recargar').onclick = verOrdenes;
  $('verHist').addEventListener('change', pintarEstadisticas);
  for (const id of ['periodo', 'verArmas']) $(id).addEventListener('change', dibujar);
  addEventListener('resize', dibujar);
  setInterval(() => document.querySelectorAll('.espera[data-libera]').forEach(ponerEspera), 30000);
}
