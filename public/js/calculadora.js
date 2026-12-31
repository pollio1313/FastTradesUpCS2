// Pestaña Calculadora: buscar contratos nuevos en todo el mercado y armar cualquiera a mano, sin tener las skins
import { COLOR_RAREZA, DESGASTES, RANGOS, RAREZAS, desgaste, nombreMercado } from '../nucleo/skins.js';
import { TAMANO, crearContexto, evaluar } from '../nucleo/contrato.js';
import { DROP } from '../nucleo/drop.js';
import { floatSupuesto, rangoDe, salidasDe } from '../nucleo/buscador.js';
import { $, color, conSigno, el, elegido, enviar, foto, leer, pct, pctSigno, plural, usd } from './dom.js';
import { antiguedad, corta, deContratos, etiqueta, previsto, sello, usar } from './contratos.js';
import { comision, contexto, estado } from './estado.js';

const DIA = 86400000, RENOVAR = 3600000;
let skins = [], porNombre = new Map(), salidas = {}, precios = {}, pedido = 0, pidiendo = false;
let hallados = [], contrato = { st: false, lineas: [] }, revision = 0, revisando = false;
const decir = (t) => { $('estadoCalc').textContent = t; };

// ---- Precios ----

/** El que consultaste hoy en Steam si lo hay; si no, el promedio general. lado: 0 = comprar, 1 = vender */
const consultado = (n) => Date.now() - (estado.detalle[n]?.[0] ?? 0) < DIA && estado.mercado[n] != null;
const precioDe = (n, lado) => (consultado(n) ? estado.mercado[n] : precios[n]?.[lado]);
function tabla(lado) {
  const t = {};
  for (const n in precios) t[n] = precios[n][lado];
  for (const n in estado.mercado) if (consultado(n)) t[n] = estado.mercado[n];
  return t;
}

export async function abrir() {
  if (pidiendo || (skins.length && Date.now() - pedido < RENOVAR)) return;
  pidiendo = true;
  if (!skins.length) decir('Cargando las skins y los precios del mercado...');
  try {
    const r = await leer('/api/calculadora');
    ({ skins, precios } = r); pedido = Date.now();
    porNombre = new Map(skins.map((s) => [s.nombre, s])); salidas = salidasDe(skins);
    contrato.lineas = contrato.lineas.filter((l) => porNombre.has(l.nombre));
    $('fechaCalc').textContent = `${r.aviso ? `${r.aviso} ` : ''}Precios: promedio de ventas en Steam al ${new Date(r.fecha).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}. Antes de comprar, tocá "Revisar precios en Steam".`;
    buscar(); pintar();
  } catch (e) {
    if (!skins.length) decir(e instanceof TypeError ? 'El programa no está corriendo.' : e.message);
    setTimeout(() => { if (!$('calculadora').hidden) abrir(); }, 15000);
  } finally { pidiendo = false; }
}

// ---- Buscar ----

const modo = () => elegido('calcModo');
let dropElegidas = new Set(DROP.grupos.filter((g) => g.activo).flatMap((g) => g.cols)), firmaMias = '';

/** Las del inventario con lo que cuestan, según lo elegido en Ajustes */
function misArmas() {
  const ctx = contexto(), salieron = deContratos();
  return estado.items.map((i) => ({ id: i.id, nombre: i.nombre, col: i.col, rareza: i.rareza, st: i.st, float: i.float, min: i.min, max: i.max, costo: ctx.costo(i), origen: salieron.has(i.id) ? 'contrato' : '' }));
}
export function cambioInventario() {
  if (modo() !== 'mias') return;
  const nueva = JSON.stringify(misArmas().map((i) => [i.id, i.costo]));
  if (nueva !== firmaMias) { buscar(); pintar(); }
}

/** Lo propio de cada modo: el texto, las colecciones del drop y la lista de armas para usar */
function pintarModo() {
  const m = modo(), fecha = DROP.fecha.split('-').reverse().join('/');
  $('bajadaCalc').textContent = m === 'drop' ? `Solo compra armas de las colecciones marcadas. Valve no publica la lista: esta es del ${fecha}.`
    : m === 'mias' ? `Gasta armas de tu inventario y, si hace falta, completa comprando. Cuentan por ${$('base').value === 'hoy' ? 'lo que te darían hoy' : 'lo que pagaste'}; se cambia en Ajustes.` : 'Busca en todo el mercado, aunque no tengas las armas.';
  $('dropCalc').hidden = m !== 'drop'; $('campoUsar').hidden = $('campoSolo').hidden = m !== 'mias';
  $('calcMaximo').disabled = m === 'mias' && $('calcSolo').checked;
  $('etMaximo').textContent = m === 'mias' ? 'Comprar hasta, en $' : 'Gastar hasta, en $';
  if (m === 'mias') {
    const r = Number($('calcRareza').value), st = $('calcTipo').value === 'st', antes = $('calcUsar').value, cuenta = {};
    for (const i of estado.items) if (i.st === st && (!r || i.rareza === r) && salidas[`${i.col}|${i.rareza}`]) cuenta[i.nombre] = (cuenta[i.nombre] || 0) + 1;
    $('calcUsar').replaceChildren(el('option', { value: '' }, 'Cualquiera'), ...Object.keys(cuenta).sort().map((n) => el('option', { value: n }, `${n} (${cuenta[n]})`)));
    $('calcUsar').value = cuenta[antes] ? antes : '';
  }
}
function pintarDrop() {
  $('dropCalc').replaceChildren(...DROP.grupos.map((g) => el('div', { className: 'grupoDrop' }, el('b', {}, g.nombre), g.cols.map((c) => el('label', { className: 'tilde' }, el('input', { type: 'checkbox', checked: dropElegidas.has(c), onchange: (e) => {
    if (e.target.checked) dropElegidas.add(c); else dropElegidas.delete(c);
    try { localStorage.setItem('drop', JSON.stringify({ fecha: DROP.fecha, cols: [...dropElegidas] })); } catch { /* navegación privada */ }
    buscar();
  } }), corta(c))))));
}

let trabajador = null, turno = 0;
export function buscar() {
  if (!skins.length) return;
  pintarModo();
  const m = modo(), mias = m === 'mias' ? misArmas() : null;
  if (mias) firmaMias = JSON.stringify(mias.map((i) => [i.id, i.costo]));
  if (mias && !mias.length) { turno++; hallados = []; $('hallados').replaceChildren(); decir('Tus armas aparecen acá cuando termine de conectarse con CS2.'); return; }
  if (!trabajador) {
    trabajador = new Worker('js/trabajador.js', { type: 'module' });
    trabajador.onmessage = ({ data }) => { if (data.id !== turno) return; if (data.error) decir(`No pude terminar la búsqueda: ${data.error}`); else { hallados = data.res; pintarHallados(); } };
    trabajador.onerror = () => { trabajador = null; decir('Falló el cálculo. Cambiá un filtro para reintentar.'); };
  }
  decir('Buscando...');
  const maximo = mias && $('calcSolo').checked ? 0 : Number($('calcMaximo').value) || Infinity;
  trabajador.postMessage({ id: ++turno, tarea: 'explorar', datos: { skins, comprar: tabla(0), vender: tabla(1), comision: comision(), rareza: Number($('calcRareza').value), st: $('calcTipo').value === 'st',
    maximo, minProb: Number($('calcProb').value), posicion: Number($('calcFloat').value), objetivo: elegido('calcObjetivo'),
    ...(m === 'drop' && { cols: [...dropElegidas] }), ...(mias && { mias, usar: $('calcUsar').value }) } });
}

const ids = (l) => (l.propias || []).map((i) => i.id).sort().join();
const mismas = (c) => c.st === contrato.st && c.partes.length === contrato.lineas.length && c.partes.every((p) => contrato.lineas.some((l) => l.nombre === p.nombre && l.w === p.w && l.n === p.n && ids(l) === ids(p)));
const dato = (titulo, valor, clase = '') => el('span', { className: 'dato' }, el('small', {}, titulo), el('b', { className: clase }, valor));

/** En la lista, muchas propias distintas van en un solo renglón */
function juntar(partes) {
  const propias = partes.filter((p) => p.propias);
  if (propias.length < 3) return partes;
  const n = propias.reduce((t, p) => t + p.n, 0);
  return [{ ...propias[0], n, titulo: `${n} tuyas`, deContrato: propias.filter((p) => p.propias[0].origen).reduce((t, p) => t + p.n, 0), detalle: propias.map((p) => `${p.n} ${p.nombre} ${p.w}`).join(', ') }, ...partes.filter((p) => !p.propias)];
}
function pintarHallados() {
  decir(hallados.length ? `${plural(hallados.length, 'contrato rentable', 'contratos rentables')}${hallados.length === 40 ? ', los mejores' : ''}. Tocá uno para ver el detalle.` : modo() === 'drop' && !dropElegidas.size ? 'Marcá alguna colección.' : modo() === 'mias' && $('calcUsar').value ? `Con esos filtros ningún contrato con ${$('calcUsar').value} deja ganancia. Probá con menos probabilidad o más plata para comprar; si sigue igual, conviene venderla.` : 'Con esos filtros no hay ningún contrato rentable. Probá con más plata, menos probabilidad u otra rareza.');
  $('hallados').replaceChildren(...hallados.map((c) => {
    const b = el('button', { className: 'hallado', '--r': COLOR_RAREZA[c.rareza], onclick: () => { cargar(c); } },
      el('span', { className: 'partes' }, juntar(c.partes).map((p) => el('span', { className: 'parte' }, foto(porNombre.get(p.nombre).img) || el('span'), el('span', {}, el('b', {}, p.titulo || `${p.n} × ${p.nombre}`), p.titulo ? [el('small', { className: 'corta', title: p.detalle }, p.detalle), p.deContrato > 0 && el('small', {}, `${p.deContrato} `, etiqueta('contrato'))] : el('small', {}, sello(p.w), `  ${corta(porNombre.get(p.nombre).col)}, ${usd(p.precio)} c/u `, modo() === 'mias' && (p.propias ? [el('span', { className: 'tengo' }, p.n === 1 ? 'la tenés' : 'las tenés'), p.propias[0].origen && etiqueta('contrato')] : 'para comprar')))))),
      dato('Ganancia', conSigno(c.ganancia), 'gana'), dato('Rendimiento', pctSigno(c.roi), 'gana'), dato('De ganar', pct(c.prob, 0)), modo() === 'mias' ? dato('Comprás', c.compras ? usd(c.compras) : 'nada') : dato('Costo', usd(c.costo)));
    b.contrato = c;
    return b;
  }));
  marcar();
}
const marcar = () => { for (const b of $('hallados').children) { const si = mismas(b.contrato); b.classList.toggle('sel', si); b.setAttribute('aria-pressed', si); } };

// ---- El contrato ----

function cargar(c) {
  contrato = { st: c.st, lineas: c.partes.map((p) => ({ ...p })) };
  $('sumar').value = '';
  cambio();
  if (matchMedia('(max-width: 940px)').matches) $('hojaCalc').scrollIntoView();
}
/** Todo cambio de skins corta la revisión de precios en curso */
function cambio() { revision++; revisando = false; $('estadoRevision').textContent = ''; pintar(); }

const total = () => contrato.lineas.reduce((t, l) => t + l.n, 0);
const rareza = () => porNombre.get(contrato.lineas[0]?.nombre)?.rareza ?? 0;
const mercado = (l) => nombreMercado(l.nombre, contrato.st, l.w);
const item = (l) => { const s = porNombre.get(l.nombre); return { ...s, st: contrato.st, float: l.float, compra: l.precio, hoy: null }; };
/** De las propias, el costo del momento: cambia si se cambia en Ajustes o se carga la compra */
const costoDe = (i) => { const x = estado.items.find((y) => y.id === i.id); return (x && contexto().costo(x)) ?? i.costo; };
const items = () => contrato.lineas.flatMap((l) => (l.propias ? l.propias.map((i) => ({ ...item(l), id: i.id, float: i.float, compra: costoDe(i) })) : Array.from({ length: l.n }, () => item(l))));

function sumar(s, w) {
  if (total() >= TAMANO) return;
  if (!contrato.lineas.length) contrato.st = $('calcTipo').value === 'st';
  const igual = contrato.lineas.find((l) => !l.propias && l.nombre === s.nombre && l.w === w);
  if (igual) igual.n++;
  else contrato.lineas.push({ nombre: s.nombre, w, float: floatSupuesto(s, w, Number($('calcFloat').value)), precio: precioDe(nombreMercado(s.nombre, contrato.st, w), 0) ?? null, n: 1 });
  cambio();
}

/** Hasta qué float promedio se puede comprar esta skin sin que ningún resultado baje de desgaste */
function floatHasta(l, r) {
  if (!r?.margen || l.propias) return null;
  const s = porNombre.get(l.nombre);
  return Math.min(rangoDe(s, l.w)[1], l.float + r.margen.margen * TAMANO / l.n * (s.max - s.min));
}

function linea(l, r) {
  const s = porNombre.get(l.nombre), hasta = floatHasta(l, r), lleno = total() >= TAMANO, nombre = mercado(l);
  const campo = (titulo, valor, paso, guardar) => { const c = el('input', { type: 'number', min: 0, step: paso, value: valor ?? '', placeholder: 'Sin precio', 'aria-label': `${titulo} de ${nombre}`, onchange: () => { guardar(c.value === '' ? null : Number(c.value)); pintar(); } }); return el('label', {}, el('small', {}, titulo), c); };
  return el('div', { className: 'linea', '--r': COLOR_RAREZA[s.rareza] }, foto(s.img) || el('span'),
    el('div', {}, el('a', { href: `https://steamcommunity.com/market/listings/730/${encodeURIComponent(nombre)}`, target: '_blank', rel: 'noopener noreferrer', title: 'Abrir en el mercado de Steam' }, `${s.nombre}${contrato.st ? ' StatTrak' : ''}`), el('small', {}, sello(l.w), ` ${corta(s.col)}`)),
    el('div', { className: 'cuantas' }, el('button', { 'aria-label': `Una menos de ${nombre}`, onclick: () => { l.propias?.pop(); if (!--l.n) contrato.lineas.splice(contrato.lineas.indexOf(l), 1); cambio(); } }, '−'), el('b', {}, String(l.n)),
      el('button', { 'aria-label': `Una más de ${nombre}`, disabled: lleno || Boolean(l.propias), onclick: () => { l.n++; cambio(); } }, '+')),
    l.propias ? el('div', { className: 'ajuste' }, el('small', { className: 'hasta' }, el('span', { className: 'tengo' }, l.n === 1 ? 'La tenés' : 'Las tenés'), l.propias[0].origen && etiqueta('contrato'), ` Float ${l.propias.map((i) => i.float.toFixed(3)).join(', ')}. Costo ${usd(l.propias.reduce((t, i) => t + costoDe(i), 0))}`)) : el('div', { className: 'ajuste' },
      campo('Float promedio', Number(l.float.toFixed(4)), 0.001, (v) => { if (v !== null && v >= s.min && v < s.max) { l.float = v; l.w = desgaste(v); } }),
      campo('Precio c/u', l.precio, 0.01, (v) => { l.precio = v !== null && v >= 0 ? v : null; l.manual = v !== null; }),
      hasta !== null && el('small', { className: 'hasta', title: 'Si las otras skins quedan como están y ningún resultado baja de desgaste' }, `Comprala con float promedio de hasta ${(Math.floor(hasta * 1e4) / 1e4).toFixed(4)}`)));
}

const nota = (clave) => (consultado(clave) ? antiguedad(clave) : ', promedio del mercado');

export function pintar() {
  if (!skins.length) return;
  const n = total(), r = rareza(), ctx = crearContexto({ salidas, mercado: tabla(1), comision: comision() }), lista = items(), res = n === TAMANO ? evaluar(lista, ctx) : null;
  $('cuentaCalc').textContent = r ? `${n} de 10 ${RAREZAS[r]}${contrato.st ? ' StatTrak' : ''} por 1 ${RAREZAS[r + 1]}` : 'Elegí un contrato de la lista o buscá una skin para empezar.';
  $('vaciarCalc').hidden = !n;
  $('lineas').replaceChildren(...contrato.lineas.map((l) => linea(l, res)));
  $('prevCalc').replaceChildren(...(res ? previsto(lista, ctx, nota) : []));
  $('sumar').disabled = n >= TAMANO;
  $('sumar').placeholder = n >= TAMANO ? 'Ya están las 10' : r ? `Agregar otra ${RAREZAS[r]}` : 'Buscar una skin para agregar';
  $('revisar').disabled = !res || revisando;
  $('revisar').textContent = revisando ? 'Revisando...' : res ? 'Revisar precios en Steam' : n ? `${n === 9 ? 'Falta 1 skin' : `Faltan ${TAMANO - n} skins`}` : 'Elegí 10 skins';
  $('llevar').hidden = !res || !contrato.lineas.every((l) => l.propias);
  pintarSugeridas(); marcar(); guardar();
}

function pintarSugeridas() {
  const texto = $('sumar').value.trim().toLowerCase().split(/\s+/).filter(Boolean), r = rareza(), st = contrato.lineas.length ? contrato.st : $('calcTipo').value === 'st';
  const lista = total() < TAMANO && texto.join('').length > 1 ? skins.filter((s) => salidas[`${s.col}|${s.rareza}`] && (!r || s.rareza === r) && texto.every((t) => `${s.nombre} ${s.col}`.toLowerCase().includes(t))).slice(0, 8) : [];
  $('sugeridas').replaceChildren(...lista.map((s) => el('div', { className: 'sugerida', '--r': COLOR_RAREZA[s.rareza] }, foto(s.img) || el('span'), el('div', {}, el('b', {}, s.nombre), el('small', {}, `${RAREZAS[s.rareza]}, ${corta(s.col)}`),
    el('div', { className: 'desgastes' }, DESGASTES.filter((w) => rangoDe(s, w)).map((w) => { const p = precioDe(nombreMercado(s.nombre, st, w), 0); return el('button', { title: `${RANGOS[w][0]} a ${RANGOS[w][1]}`, 'aria-label': `Agregar ${s.nombre} ${w}`, onclick: () => sumar(s, w) }, sello(w), el('small', {}, p == null ? 'sin precio' : usd(p))); }))))));
  if (!lista.length && texto.join('').length > 1 && total() < TAMANO) $('sugeridas').append(el('p', { className: 'margen' }, r ? `Ninguna ${RAREZAS[r]} con ese nombre. Las 10 tienen que ser de la misma rareza.` : 'Ninguna skin con ese nombre sirve para contratos.'));
}

// ---- Precios del momento ----

/** Steam deja consultar de a una cada 3 segundos: se piden solo las de este contrato */
async function revisar() {
  const mia = ++revision, ctx = crearContexto({ salidas, mercado: tabla(1), comision: comision() });
  const nombres = [...new Set([...contrato.lineas.filter((l) => !l.propias).map(mercado), ...evaluar(items(), ctx).filas.map((f) => f.clave)])];
  revisando = true; pintar();
  let error = '';
  for (const [n, nombre] of nombres.entries()) {
    $('estadoRevision').textContent = `Consultando ${n + 1} de ${nombres.length} en Steam, faltan unos ${Math.ceil((nombres.length - n) * 3.2)} s...`;
    try {
      const p = await enviar('/api/consultar', { nombre });
      estado.mercado[nombre] = p.v; estado.detalle[nombre] = [p.fecha, p.vol];
    } catch (e) { error = e instanceof TypeError ? 'El programa no está corriendo.' : e.message; }
    if (mia !== revision) return;
    if (error) break;
    for (const l of contrato.lineas) if (!l.manual && !l.propias && mercado(l) === nombre && estado.mercado[nombre] != null) l.precio = estado.mercado[nombre];
    if (!$('hojaCalc').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') pintar();
  }
  revisando = false;
  const sin = nombres.filter((n) => estado.mercado[n] == null && estado.detalle[n]), pocas = contrato.lineas.filter((l) => !l.propias && (estado.detalle[mercado(l)]?.[1] ?? Infinity) < l.n);
  $('estadoRevision').textContent = error || ['Precios de Steam al día.', sin.length && `Sin publicaciones ahora: ${sin.join(', ')}; uso el promedio.`, pocas.length && `Ojo, se venden pocas por día: ${pocas.map((l) => `${l.nombre} ${l.w}`).join(', ')}.`].filter(Boolean).join(' ');
  pintar();
}

// ---- Arranque ----

const guardar = () => { try { localStorage.setItem('calculadora', JSON.stringify(contrato)); } catch { /* navegación privada */ } };
function recordar() {
  try {
    const c = JSON.parse(localStorage.getItem('calculadora')), lineas = c.lineas.filter((l) => typeof l.nombre === 'string' && DESGASTES.includes(l.w) && Number.isFinite(l.float) && l.n >= 1 && l.n <= TAMANO && (!l.propias || l.propias.length === l.n));
    if (lineas.reduce((t, l) => t + l.n, 0) <= TAMANO) contrato = { st: c.st === true, lineas };
  } catch { /* nada guardado */ }
}

/** Un contrato solo con armas propias ya se puede firmar */
function llevar() {
  const lista = contrato.lineas.flatMap((l) => l.propias.map((p) => estado.items.find((i) => i.id === p.id)));
  if (lista.includes(undefined)) { $('estadoRevision').textContent = 'Alguna de esas armas ya no está disponible. Elegí otro contrato de la lista.'; return; }
  usar(lista, 'Contrato que armaste en la Calculadora.');
  location.hash = 'contratos';
}

export function iniciar() {
  recordar();
  try { const d = JSON.parse(localStorage.getItem('drop')); if (d.fecha === DROP.fecha) dropElegidas = new Set(d.cols); } catch { /* las de siempre */ }
  pintarDrop(); pintarModo();
  for (const id of ['calcUsar', 'calcSolo', 'calcRareza', 'calcTipo', 'calcMaximo', 'calcProb', 'calcFloat']) $(id).addEventListener('change', buscar);
  document.querySelectorAll('[name="calcObjetivo"], [name="calcModo"]').forEach((r) => r.addEventListener('change', buscar));
  $('sumar').oninput = pintarSugeridas;
  $('vaciarCalc').onclick = () => { contrato = { st: contrato.st, lineas: [] }; cambio(); };
  $('revisar').onclick = revisar; $('llevar').onclick = llevar;
}
