// Pestaña Inventario: cuánto se pagó cada item y cuánto vale hoy
import { $, avisar, color, conSigno, el, enviar, fichas, foto, leer, usd } from './dom.js';
import { neto } from './estado.js';
import { pintarValor } from './tableros.js';

let items = [], firma = '';

export async function verInventario() {
  try {
    const e = await leer('/api/inventario'), nueva = JSON.stringify(e.items);
    $('estadoInv').textContent = [e.estado, e.error].filter(Boolean).join(' ');
    // No redibuja mientras estás escribiendo un precio
    if (nueva !== firma && !$('tablaInv').contains(document.activeElement)) { firma = nueva; items = e.items; pintarInventario(); }
  } catch { $('estadoInv').textContent = 'El programa no está corriendo.'; }
}

export async function pedirInventario(forzar) {
  try { await enviar('/api/actualizar', { forzar }); } catch { /* lo avisa verInventario */ }
  verInventario();
}

async function cambiar(ruta, datos) {
  try { await enviar(ruta, datos); } catch (e) { avisar(e.message); }
  document.activeElement?.blur(); firma = '';
  verInventario();
}

const ORDEN = { valor: (i) => i.valor, compra: (i) => i.compra?.precio ?? null, gana: (i) => i.dif, pierde: (i) => i.dif };

function celdaCompra(i) {
  const c = i.compra;
  if (c && c.origen !== 'manual' && c.precio !== null) return el('td', { className: 'num' }, usd(c.precio), el('small', {}, `${c.origen === 'contrato' ? 'Costo del contrato' : 'Mercado'}, ${new Date(c.fecha).toLocaleDateString('es-AR')}`));
  const p = el('input', { type: 'number', min: 0, step: 0.01, placeholder: 'Sin dato', value: c?.precio ?? '', 'aria-label': `Precio de compra de ${i.nombre}`, onchange: () => cambiar('/api/compra', { id: i.id, v: p.value === '' ? null : Number(p.value) }) });
  return el('td', { className: 'num' }, p, c && el('small', {}, c.precio === null ? 'Comprada en otra moneda' : 'Puesto a mano'));
}

export function pintarInventario() {
  const iguales = {}, ocultas = items.filter((i) => i.oculta).length;
  $('etOcultas').hidden = !ocultas; $('cuantasOcultas').textContent = `Ver ocultas (${ocultas})`;
  if (!ocultas) $('verOcultas').checked = false;
  for (const i of items) {
    i.neto = i.valor === null ? null : neto(i.valor);
    i.dif = i.compra?.precio == null || i.neto === null ? null : i.neto - i.compra.precio;
    iguales[i.nombre + i.oculta] = (iguales[i.nombre + i.oculta] || 0) + 1;
  }
  const lista = items.filter((i) => !i.oculta || $('verOcultas').checked), suma = (l, f) => l.reduce((t, i) => t + f(i) * i.cantidad, 0), conValor = lista.filter((i) => i.valor !== null), comp = lista.filter((i) => i.dif !== null), res = suma(comp, (i) => i.dif);
  $('valorInv').textContent = usd(suma(conValor, (i) => i.valor));
  $('statsInv').replaceChildren(fichas([['Items', String(lista.length)], ['Recibirías si vendés todo', usd(suma(conValor, (i) => i.neto))],
    [`Pagaste (${comp.length} con ambos precios)`, usd(suma(comp, (i) => i.compra.precio))], [`Resultado de esos ${comp.length}`, comp.length ? conSigno(res) : '-', comp.length ? color(res) : '']]));
  pintarValor(lista);
  const busca = $('buscaInv').value.toLowerCase(), orden = $('ordenInv').value, dato = ORDEN[orden];
  const filas = lista.filter((i) => i.nombre.toLowerCase().includes(busca)).sort((a, b) => {
    if (!dato) return a.nombre.localeCompare(b.nombre);
    const x = dato(a), y = dato(b);
    if (x === null || y === null) return (x === null) - (y === null);
    return orden === 'pierde' ? x - y : y - x;
  });
  $('tablaInv').replaceChildren(el('tr', {}, ['Item', 'Compra', 'Valor actual', 'Recibís', 'Resultado', ''].map((t, n) => el('th', { scope: 'col', className: n && n < 5 ? 'num' : '' }, t))), ...filas.map((i) => {
    const verbo = i.oculta ? 'Mostrar' : 'Ocultar', n = iguales[i.nombre + i.oculta];
    return el('tr', { className: i.oculta ? 'oculta' : '' }, el('td', {}, el('div', { className: 'item', '--r': i.color || null }, foto(i.img), el('div', {}, el('b', {}, i.nombre + (i.cantidad > 1 ? ` x${i.cantidad}` : '')),
      el('small', {}, [i.float === undefined ? '' : `Float ${i.float.toFixed(4)}`, i.trabada ? 'A la venta o protegida' : ''].filter(Boolean).join(', '))))), celdaCompra(i),
    el('td', { className: 'num' }, i.valor === null ? '-' : usd(i.valor)), el('td', { className: 'num' }, i.neto === null ? '-' : usd(i.neto)), el('td', { className: `num fuerte ${i.dif === null ? '' : color(i.dif)}` }, i.dif === null ? '' : conSigno(i.dif)),
    el('td', {}, el('button', { className: 'enlace', onclick: () => cambiar('/api/ocultar', { id: i.id, oculta: !i.oculta }) }, verbo), n > 1 && el('button', { className: 'enlace', onclick: () => cambiar('/api/ocultar', { nombre: i.nombre, oculta: !i.oculta }) }, `${verbo} las ${n} iguales`)));
  }));
}

export function iniciar() {
  $('recargarInv').onclick = () => pedirInventario(true);
  $('verOcultas').onchange = $('buscaInv').oninput = $('ordenInv').onchange = pintarInventario;
}
