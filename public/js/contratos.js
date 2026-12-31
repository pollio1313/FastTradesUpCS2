// Pestaña Contratos: elegir 10 skins, a mano o con el optimizador, y hacer el contrato
import { COLOR_RAREZA, DESGASTES, LARGO, RANGOS, RAREZAS, claveGrupo, desgaste, nombreGrupo } from '../nucleo/skins.js';
import { TAMANO, evaluar } from '../nucleo/contrato.js';
import { armarMezcla } from '../nucleo/recetas.js';
import { $, avisar, color, conSigno, el, elegido, enviar, fichas, firmar, foto, leer, pct, pctSigno, plural, renglones, usd } from './dom.js';
import { contexto, datosContexto, eleccion, elegidas, estado, neto } from './estado.js';

let haciendo = false, recargar = async () => {};

/** IDs de lo que salió de tus contratos */
export const deContratos = () => new Set((estado.historial || []).map((h) => h.salio.id));
/** Las skins que se pueden usar: todas, o sin las que salieron de contratos */
function disponibles() {
  if (!$('sinContrato')?.checked) return estado.items;
  const salieron = deContratos();
  return estado.items.filter((i) => !salieron.has(i.id));
}
const delGrupo = () => disponibles().filter((i) => claveGrupo(i) === eleccion.grupo);

// ---- Optimizador, en un worker ----

let trabajador = null, turno = 0;
const pendientes = new Map();
function calcular(tarea, items, objetivo, avance = () => {}) {
  if (!trabajador) {
    trabajador = new Worker('js/trabajador.js', { type: 'module' });
    trabajador.onmessage = ({ data }) => {
      const p = pendientes.get(data.id);
      if (!p) return;
      if (data.avance) { p.avance(data.avance); return; }
      pendientes.delete(data.id);
      if (data.error) p.reject(new Error(data.error)); else p.resolve(data.res);
    };
    trabajador.onerror = () => { pendientes.forEach((p) => p.reject(new Error('falló el cálculo'))); pendientes.clear(); trabajador = null; };
  }
  return new Promise((resolve, reject) => { const id = ++turno; pendientes.set(id, { resolve, reject, avance }); trabajador.postMessage({ id, tarea, items, datos: datosContexto(), objetivo }); });
}

// ---- Textos ----

const cifras = (r) => [['Ganancia promedio', conSigno(r.ganancia), color(r.ganancia), 'Lo que ganarías en promedio si repitieras este contrato muchas veces, ya descontada la comisión'],
  ['Rendimiento', pctSigno(r.roi), color(r.ganancia)], ['Prob. de ganar', pct(r.prob, 0)], ['Costo', usd(r.costo)],
  ['Mejor caso', conSigno(r.mejor), color(r.mejor)], ['Peor caso', conSigno(r.peor), color(r.peor)]];
const resumen = (r) => (r.faltan ? `Faltan ${r.faltan} precios del mercado.` : `${cifras(r).map(([t, v]) => `${t} ${v}`).join(' · ')}.`);
const decir = (t) => { $('aviso').textContent = t; };

export function usar(items, texto) {
  const hay = new Set(disponibles().map((i) => i.id));
  if (!items.every((i) => hay.has(i.id))) { $('sinContrato').checked = false; $('sinContrato').dispatchEvent(new Event('change', { bubbles: true })); } // si no, quedarían elegidas sin verse
  eleccion.grupo = claveGrupo(items[0]); eleccion.desgaste = '';
  eleccion.cols = new Set(items.map((i) => i.col)); eleccion.ids = new Set(items.map((i) => i.id));
  decir(texto); pintarGrupos(); pintarColecciones(); pintar();
}
/** Contrato armado en la web: solo lo deja elegido. Firmarlo sigue siendo a mano, acá */
export function proponer(ids) {
  const items = ids.map((id) => estado.items.find((i) => i.id === id)).filter(Boolean);
  if (items.length === TAMANO && new Set(items.map(claveGrupo)).size === 1) usar(items, 'Contrato que armaste en la web. Revisalo y firmalo si te sirve.');
  else decir(`No puedo armar el contrato de la web: ${items.length} de las 10 skins están disponibles en esta cuenta. Si las compraste hace poco o están a la venta, todavía no se pueden usar.`);
}
function fallo(texto) { eleccion.ids.clear(); decir(texto); pintar(); }

function notaFaltantes(faltan) {
  if (!faltan.length) return '';
  return ` Sin precio en el mercado: ${faltan.slice(0, 5).join(', ')}${faltan.length > 5 ? ` y ${faltan.length - 5} más` : ''}; no conté los contratos que podían dar eso.`;
}

// ---- Buscar ----

const FRASE = { ganancia: 'de mayor ganancia', roi: 'de mayor rendimiento', seguro: 'más seguro' };

/** Muestra enseguida el mejor con los precios que hay; si había precios viejos, los renueva y vuelve a buscar */
async function buscar() {
  const { grupo } = eleccion;
  if (!grupo) return fallo('Todavía no se cargaron tus skins.');
  const objetivo = elegido('objetivo'), nombre = nombreGrupo(grupo);
  $('mejor').disabled = true;
  const calcularYMostrar = async (nota) => {
    const ctx = contexto(), lista = disponibles().filter((i) => claveGrupo(i) === grupo && ctx.posibles(i).length), conCosto = lista.filter((i) => ctx.costo(i) !== undefined);
    if (conCosto.length < TAMANO) { fallo(`Necesitás 10 skins ${nombre} que sirvan para contrato y tengan precio; hay ${conCosto.length}.${nota}`); return; }
    const { mejor, faltan } = await calcular('mejor', lista, objetivo);
    const resto = notaFaltantes(faltan) + (lista.length > conCosto.length ? ` Dejé afuera ${lista.length - conCosto.length} skins sin compra ni precio.` : '') + nota;
    if (!mejor) { fallo(`No encontré ningún contrato ${nombre} con todos los precios.${resto}`); return; }
    const estimadas = $('base').value === 'pagado' ? mejor.items.filter((i) => i.compra === null).length : 0;
    usar(mejor.items, (mejor.r.ganancia > 0 ? `Contrato ${nombre} ${FRASE[objetivo]}.` : `Ningún contrato ${nombre} es rentable; este es el que menos pierde.`) +
      (estimadas ? ` ${estimadas} de las 10 no tienen compra registrada: cuento lo que te darían hoy por ellas.` : '') + resto);
  };
  try {
    decir('Probando combinaciones...');
    await calcularYMostrar(' Verificando que los precios estén al día...');
    const propuesta = [...eleccion.ids].join();
    await enviar('/api/actualizar', {});
    let a;
    while ((a = (await leer('/api/estado')).actualizacion).trabajando) {
      $('estadoPrecios').textContent = a.estado;
      await new Promise((ok) => { setTimeout(ok, 1500); });
    }
    await recargar();
    // Si mientras tanto elegiste otra cosa, no se pisa
    if ([...eleccion.ids].join() === propuesta && eleccion.grupo === grupo) await calcularYMostrar(a.error ? ` ${a.error}` : '');
  } catch (e) { decir(`No pude terminar la búsqueda: ${e.message}`); } finally { $('mejor').disabled = false; }
}

async function planear() {
  const boton = $('planificar');
  boton.disabled = true; decir('Repartiendo todas tus skins en contratos...');
  try {
    const { plan, faltan } = await calcular('plan', disponibles(), elegido('objetivo'), (n) => decir(`Repartiendo todas tus skins... ${plural(n, 'contrato', 'contratos')}.`));
    if (!plan.length) { $('plan').hidden = true; decir(`Con tus skins y los precios de hoy no hay ningún contrato rentable.${notaFaltantes(faltan)}`); return; }
    const total = plan.reduce((t, c) => ({ costo: t.costo + c.r.costo, ganancia: t.ganancia + c.r.ganancia, var: t.var + c.r.desvio ** 2 }), { costo: 0, ganancia: 0, var: 0 });
    decir(notaFaltantes(faltan).trim());
    $('plan').hidden = false;
    $('plan').replaceChildren(
      el('div', { className: 'titulo' }, el('h2', {}, `${plural(plan.length, 'contrato rentable', 'contratos rentables')} con lo que tenés`), el('button', { className: 'enlace', onclick: () => { $('plan').hidden = true; } }, 'Cerrar el plan')),
      el('div', { className: 'talones' }, plan.map((c, n) => el('button', { className: 'talon hoja', '--r': COLOR_RAREZA[parseInt(c.grupo, 10)], onclick: () => cargarDelPlan(c, n) },
        el('small', {}, `${n + 1}. ${nombreGrupo(c.grupo)}`), el('b', { className: color(c.r.ganancia) }, conSigno(c.r.ganancia)),
        el('small', {}, `${pct(c.r.prob, 0)} de ganar, costo ${usd(c.r.costo)}`), el('small', {}, [...new Set(c.items.map((i) => corta(i.col)))].join(' + ') || 'Sin colección')))),
      fichas([['Ganancia promedio', conSigno(total.ganancia), color(total.ganancia)], ['Costo total', usd(total.costo)], ['Rendimiento', pctSigno(total.costo ? total.ganancia / total.costo : null), color(total.ganancia)],
        ['Variación típica', `± ${usd(Math.sqrt(total.var))}`, '', 'Un desvío estándar: cuánto puede alejarse el resultado real del promedio, solo por suerte']]));
  } catch (e) { decir(`No pude armar el plan: ${e.message}`); } finally { boton.disabled = false; }
}
function cargarDelPlan(c, n) {
  const hay = new Set(estado.items.map((i) => i.id));
  if (!c.items.every((i) => hay.has(i.id))) { decir('Alguna de esas skins ya no está disponible. Volvé a planificar.'); return; }
  usar(c.items, `Contrato ${n + 1} del plan.`);
}

// ---- Recetas ----

function receta(opciones, mensaje, sinResultado) {
  const m = armarMezcla(delGrupo(), contexto(), { ...opciones, cols: eleccion.cols });
  if (!m) { fallo(sinResultado); return; }
  usar(m.items, `${mensaje(m.n)}${m.r.faltan ? ' Faltan precios para saber si conviene.' : ''}`);
}
const ftww = () => receta({ cantidades: [2, 3], tope: 0.3799, bueno: 'FT', relleno: 'WW' }, (n) => `Armado con ${n} FT y ${TAMANO - n} WW: todo sale FT o mejor.`, 'No pude armar un FT seguro con 2 ni con 3 FT.');
const mwft = () => receta({ cantidades: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], tope: 0.1499, bueno: 'MW', relleno: 'FT' }, (n) => `Armado con ${n} MW y ${TAMANO - n} FT: todo sale MW o mejor.`, 'No hay una mezcla de MW y FT que dé MW seguro.');

async function todasFT() {
  const ctx = contexto(), lista = delGrupo().filter((i) => desgaste(i.float) === 'FT' && ctx.posibles(i).length && (!eleccion.cols.size || eleccion.cols.has(i.col)));
  if (lista.length < TAMANO) { fallo(`Necesitás 10 skins FT que sirvan para contrato; hay ${lista.length}${eleccion.cols.size ? ' en las colecciones marcadas' : ''}.`); return; }
  try {
    const { mejor, faltan } = await calcular('mejor', lista, elegido('objetivo'));
    if (!mejor) { fallo(`Faltan precios para armar uno con 10 FT.${notaFaltantes(faltan)}`); return; }
    usar(mejor.items, `Armado con 10 FT. ${mejor.r.ganancia > 0 ? '' : 'Ninguna combinación es rentable; esta es la que menos pierde.'}`);
  } catch (e) { decir(e.message); }
}

// ---- Dibujar ----

export const corta = (col) => col.replace(/^The | Collection$/g, '');
/** 'MAC-10 | Amber Fade' -> ['MAC-10', 'Amber Fade'] */
const partir = (nombre) => { const [tipo, ...resto] = nombre.split(' | '); return resto.length ? [tipo, resto.join(' | ')] : ['', nombre]; };

/** Sello con el color de su desgaste: frío = más nuevo, cálido = más gastado */
export const sello = (w) => el('span', { className: 'sello', data: { w }, title: LARGO[w] }, w);

/** De dónde sale el precio de una skin: [etiqueta, explicación] */
const ORIGEN = { compra: ['Compra', 'lo que pagaste'], contrato: ['Contrato', 'lo que costó el contrato del que salió'], mercado: ['Mercado', 'lo que vale hoy; no se sabe cuánto pagaste'] };
export const etiqueta = (o) => el('span', { className: `origen de-${o}`, title: ORIGEN[o][1] }, ORIGEN[o][0]);

function arma(i) {
  const [tipo, nombre] = partir(i.nombre), w = desgaste(i.float), sin = i.buscando ? 'Buscando compra' : 'Sin compra';
  const origen = i.compra !== null ? (i.deContrato ? 'contrato' : 'compra') : i.hoy !== null ? 'mercado' : null;
  const costo = i.compra !== null ? usd(i.compra) : i.hoy === null ? 'sin precio' : usd(i.hoy);
  const mirar = (si) => () => $('regla').querySelector(`[data-id="${i.id}"]`)?.classList.toggle('mira', si);
  return el('button', { className: 'arma', '--r': COLOR_RAREZA[i.rareza], '--f': `${i.float * 100}%`, data: { id: i.id }, 'aria-pressed': 'false', onclick: () => alternar(i.id), onmouseenter: mirar(true), onmouseleave: mirar(false), onfocus: mirar(true), onblur: mirar(false) },
    el('span', { className: 'foto' }, foto(i.img), sello(w)), el('span', { className: 'tipo' }, `${tipo}${i.st ? ' StatTrak' : ''}`), el('span', { className: 'nombre', title: `${i.nombre}${i.col ? `, ${i.col}` : ''}` }, nombre),
    el('span', { className: 'reglita' }), el('span', { className: 'datos' }, el('span', {}, i.float.toFixed(4)), el('span', { title: i.compra !== null ? (i.deContrato ? 'Lo que costó el contrato del que salió' : 'Lo que pagaste') : sin }, costo, origen && etiqueta(origen))));
}

export function pintarGrupos() {
  const cuenta = {};
  for (const i of disponibles()) cuenta[claveGrupo(i)] = (cuenta[claveGrupo(i)] || 0) + 1;
  const claves = Object.keys(cuenta).sort();
  if (!cuenta[eleccion.grupo]) eleccion.grupo = claves[0] || '';
  $('grupos').replaceChildren(...claves.map((k) => el('button', { '--r': COLOR_RAREZA[parseInt(k, 10)], 'aria-pressed': String(k === eleccion.grupo), onclick: () => { eleccion.grupo = k; vaciar(); } }, nombreGrupo(k), el('span', {}, String(cuenta[k])))));
}

function vaciar() { eleccion.ids.clear(); eleccion.cols.clear(); eleccion.desgaste = ''; decir(''); pintarGrupos(); pintarColecciones(); pintar(); }

export function pintarColecciones() {
  const cuenta = {};
  for (const i of delGrupo()) cuenta[i.col] = (cuenta[i.col] || 0) + 1;
  $('cols').replaceChildren(...Object.keys(cuenta).sort().map((c) => el('label', {},
    el('input', { type: 'checkbox', checked: eleccion.cols.has(c), onchange: (e) => { if (e.target.checked) eleccion.cols.add(c); else eleccion.cols.delete(c); pintar(); } }), `${corta(c) || 'Sin colección'} ${cuenta[c]}`)));
}

/** La regla de 0 a 1, a escala: cada marca es una skin y cada zona filtra su desgaste */
function pintarRegla(lista) {
  const cuenta = Object.fromEntries(DESGASTES.map((w) => [w, lista.filter((i) => desgaste(i.float) === w).length])), raya = { FN: 60, MW: 16, FT: 10, WW: 6, BS: 4 };
  $('regla').replaceChildren(el('div', { className: 'marcas', 'aria-hidden': 'true' }, lista.map((i) => el('i', { data: { id: i.id, w: desgaste(i.float) }, '--x': `${i.float * 100}%` }))),
    el('div', { className: 'zonas' }, DESGASTES.map((w) => el('button', { '--raya': `${raya[w]}px`, '--n': String(RANGOS[w][1] - RANGOS[w][0]), data: { w }, 'aria-pressed': String(eleccion.desgaste === w), title: `${RANGOS[w][0]} a ${RANGOS[w][1]}`,
      onclick: () => { eleccion.desgaste = eleccion.desgaste === w ? '' : w; pintar(); } }, w, el('small', {}, String(cuenta[w]))))));
}

export function pintar() {
  const lista = delGrupo().filter((i) => !eleccion.cols.size || eleccion.cols.has(i.col)), visibles = lista.filter((i) => !eleccion.desgaste || desgaste(i.float) === eleccion.desgaste).sort((a, b) => a.float - b.float);
  $('regla').hidden = !estado.items.length;
  pintarRegla(lista);
  $('grilla').replaceChildren(...visibles.map(arma));
  if (!visibles.length) $('grilla').append(el('p', { className: 'vacio' }, estado.items.length ? 'Ninguna skin con esos filtros. Tocá de nuevo la zona o la colección para sacarlos.' : 'Tus skins aparecen acá cuando termine de conectarse con CS2.'));
  pintarSeleccion();
}
function alternar(id) {
  if (eleccion.ids.has(id)) eleccion.ids.delete(id); else if (eleccion.ids.size < TAMANO) eleccion.ids.add(id);
  pintarSeleccion();
}

/** Solo cambia las marcas y el contrato: la mesa no se vuelve a armar en cada clic */
export function pintarSeleccion() {
  for (const c of $('contratos').querySelectorAll('.mesa [data-id]')) { const si = eleccion.ids.has(c.dataset.id); c.classList.toggle('sel', si); if (c.tagName === 'BUTTON') c.setAttribute('aria-pressed', si); }
  const e = elegidas(), r = parseInt(eleccion.grupo, 10), falta = TAMANO - e.length;
  $('numero').textContent = `Contrato Nº ${estado.historial.length + 1}`;
  $('cuenta').textContent = r ? `10 ${nombreGrupo(eleccion.grupo)} por 1 ${RAREZAS[r + 1]}` : '';
  $('mezcla').replaceChildren(...DESGASTES.map((w) => [w, e.filter((i) => desgaste(i.float) === w).length]).filter(([, n]) => n).map(([w, n]) => el('span', {}, sello(w), ` ${n}`)));
  $('limpiar').hidden = !e.length;
  // Las casillas que no cambiaron se conservan, así solo se anima la que entra
  const hay = new Map([...$('lista').children].filter((c) => c.dataset.id).map((c) => [c.dataset.id, c]));
  $('lista').replaceChildren(...[...e].sort((a, b) => a.float - b.float).map((i) => hay.get(i.id) || el('button', { className: 'casilla llena', '--r': COLOR_RAREZA[i.rareza], data: { id: i.id }, title: `${i.nombre}, ${i.float.toFixed(4)}`, 'aria-label': `Quitar ${i.nombre}, ${desgaste(i.float)}, float ${i.float.toFixed(4)}`, onclick: () => alternar(i.id) },
    foto(i.img), el('span', { className: 'pie', data: { w: desgaste(i.float) } }, el('b', {}, desgaste(i.float)), ` ${i.float.toFixed(3).slice(1)}`))), ...Array.from({ length: Math.max(0, falta) }, (_, n) => el('div', { className: 'casilla vacia' }, String(e.length + n + 1))));
  $('hacer').textContent = haciendo ? 'Haciendo el contrato...' : falta > 0 ? (falta === TAMANO ? 'Elegí 10 skins' : falta === 1 ? 'Falta 1 skin' : `Faltan ${falta} skins`) : estado.pendiente ? 'Confirmando el contrato anterior' : !estado.conexion.conectado ? 'Esperando a CS2' : 'Firmar el contrato';
  $('hacer').disabled = haciendo || falta !== 0 || estado.pendiente || !estado.conexion.conectado;
  $('irContrato').hidden = !e.length; $('irContrato').textContent = falta ? `Ver el contrato, ${e.length} de 10` : 'Ver el contrato completo';
  $('prev').replaceChildren(...(falta === 0 ? previsto(e) : []));
}

export function antiguedad(clave) {
  const [fecha, vol] = estado.detalle[clave] || [];
  if (!fecha) return '';
  const h = Math.floor((Date.now() - fecha) / 3600000);
  return `, precio de ${h < 1 ? 'recién' : h < 48 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} días`}${vol === null ? '' : `, ${plural(vol, 'venta', 'ventas')} por día`}`;
}

/** Lo que puede dar un contrato. `nota` aclara de cuándo es cada precio */
export function previsto(items, ctx = contexto(), nota = antiguedad) {
  const r = evaluar(items, ctx), sabe = !items.some((i) => ctx.costo(i) === undefined), filas = [...r.filas].sort((a, b) => (b.neto ?? 0) - (a.neto ?? 0));
  const cabeza = r.faltan ? [el('p', {}, resumen(r))] : [
    el('div', { className: 'promedio' }, el('b', { className: color(r.ganancia) }, conSigno(r.ganancia)), el('span', { title: 'Lo que ganarías en promedio si repitieras este contrato muchas veces, ya descontada la comisión' }, 'de ganancia', el('br'), 'en promedio')),
    el('div', { className: 'chances', role: 'img', 'aria-label': `${pct(r.prob, 0)} de probabilidad de ganar` }, filas.map((f) => el('i', { className: f.ganancia > 0 ? '' : 'p', title: `${f.nombre}: ${pct(f.p)}, ${conSigno(f.ganancia)}`, '--p': String(f.p) }))),
    el('small', {}, `${pct(r.prob, 0)} de probabilidad de ganar`),
    renglones([['Costo', usd(r.costo)], ['Rendimiento', pctSigno(r.roi), color(r.ganancia)], ['Mejor caso', conSigno(r.mejor), color(r.mejor)], ['Peor caso', conSigno(r.peor), color(r.peor)]])];
  return [...cabeza, el('h3', {}, 'Qué puede salir'), ...filas.map((f) => el('div', { className: 'salida', '--r': f.color }, foto(f.img) || el('span'),
    el('div', {}, el('b', {}, f.nombre), el('small', {}, sello(desgaste(f.float)), ` ${f.float.toFixed(4)}`), el('small', {}, f.valor === undefined ? 'Sin precio en el mercado' : `Recibís ${usd(f.neto)}${nota(f.clave)}`)),
    el('div', { className: 'der' }, el('b', {}, pct(f.p)), sabe && f.ganancia !== undefined && el('div', { className: color(f.ganancia) }, conSigno(f.ganancia))))),
  r.margen && el('p', { className: `margen${r.margen.margen < 0.002 ? ' justo' : ''}`, title: 'Float ajustado al rango de cada skin, promedio de las 10' },
    `Float promedio ${r.media.toFixed(4)}. Puede subir ${r.margen.margen.toFixed(4)} antes de que ${r.margen.nombre} deje de salir ${r.margen.de}.`)].filter(Boolean);
}

// ---- Hacer el contrato ----

async function hacer() {
  // Se manda exactamente lo que se confirmó, aunque la página se actualice mientras tanto
  const items = elegidas(), ids = items.map((i) => i.id), r = evaluar(items, contexto());
  if (!await firmar({ titulo: 'Firmá para hacer el contrato', texto: `Vas a gastar 10 skins ${nombreGrupo(claveGrupo(items[0]))}. No se puede deshacer.`, contenido: r.faltan ? el('p', {}, resumen(r)) : renglones(cifras(r)) })) return;
  haciendo = true; pintarSeleccion();
  try {
    const salio = await enviar('/api/contrato', ids);
    await recargar();
    mostrarResultado(salio);
  } catch (e) { avisar(e instanceof TypeError ? 'Se cortó la conexión con el programa. Revisá Estadísticas antes de reintentar.' : e.message); }
  eleccion.ids.clear(); haciendo = false; $('plan').hidden = true;
  await recargar(); pintar();
}

function mostrarResultado(salio) {
  const ultimos = estado.historial.slice(-11, -1), h = estado.historial.at(-1), balance = (x) => (x.salio.precio === null || x.usados.some((u) => u.precio === null) ? null : (x.salio.vendido?.neto ?? neto(x.salio.precio)) - x.usados.reduce((t, u) => t + u.precio, 0));
  const d = h ? balance(h) : null, p = h?.posibles?.find((x) => x.clave === h.clave)?.p;
  const cerrar = el('button', { className: 'boton principal', onclick: () => $('resultado').replaceChildren() }, 'Seguir');
  $('resultado').replaceChildren(
    el('div', { className: 'premio', '--r': COLOR_RAREZA[salio.rareza] || '#52606a' }, foto(salio.img), el('h2', {}, salio.nombre + (salio.st ? ' StatTrak' : '')),
      el('p', {}, d !== null && el('b', { className: color(d) }, conSigno(d)), [salio.float === undefined ? '' : `${desgaste(salio.float)} ${salio.float.toFixed(4)}`, p ? `tenía ${pct(p)} de probabilidad` : ''].filter(Boolean).join(', ')), cerrar),
    el('div', { className: 'anteriores', 'aria-label': 'Los 10 anteriores' }, ultimos.map((x) => { const b = balance(x), m = foto(x.salio.img); if (m) { m.title = `${x.salio.k.replace(/\|(\w\w)$/, ' $1')}${b === null ? '' : `, ${conSigno(b)}`}`; if (b !== null) m.classList.add(b >= 0 ? 'g' : 'p'); } return m; })));
  cerrar.focus();
}

export function iniciar(alRecargar) {
  recargar = alRecargar;
  $('limpiar').onclick = vaciar;
  $('origenes')?.replaceChildren(...Object.keys(ORIGEN).map((o) => el('span', {}, etiqueta(o), ` ${ORIGEN[o][1]}`)));
  $('sinContrato')?.addEventListener('change', () => {
    const hay = new Set(disponibles().map((i) => i.id));
    eleccion.ids = new Set([...eleccion.ids].filter((id) => hay.has(id)));
    $('plan').hidden = true; decir(''); pintarGrupos(); pintarColecciones(); pintar();
  });
  const hoja = document.querySelector('.contrato');
  $('irContrato').onclick = () => hoja.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  new IntersectionObserver(([x]) => $('irContrato').classList.toggle('lejos', !x.isIntersecting)).observe(hoja);
  $('mejor').onclick = buscar; $('planificar').onclick = planear; $('todasft').onclick = todasFT; $('ftww').onclick = ftww; $('mwft').onclick = mwft; $('hacer').onclick = hacer;
  $('actPrecios').onclick = async () => { $('actPrecios').disabled = true; $('estadoPrecios').textContent = 'Actualizando...'; try { await enviar('/api/actualizar', { forzar: true, contratos: true }); } catch (e) { avisar(e.message); } recargar(); };
}
