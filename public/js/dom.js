// Ayudas para armar la página. Todo el texto entra como texto, nunca como HTML.
export const $ = (id) => document.getElementById(id);

/** el('div', { className: 'x', onclick }, 'texto', otroNodo) */
export function el(etiqueta, props = {}, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('--')) n.style.setProperty(k, v);
    else if (k.includes('-') || k === 'role' || k === 'colspan') n.setAttribute(k, v);
    else if (k === 'data') Object.assign(n.dataset, v);
    else n[k] = v;
  }
  n.append(...hijos.flat(3).filter((h) => h !== null && h !== undefined && h !== false));
  return n;
}
export function svg(etiqueta, atributos = {}, ...hijos) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', etiqueta);
  for (const k in atributos) n.setAttribute(k, atributos[k]);
  n.append(...hijos);
  return n;
}
/** Imagen de una skin sobre el color de su rareza */
export const foto = (src, color) => (src ? el('img', { src, alt: '', loading: 'lazy', '--r': color || null }) : null);

// Con espacios duros, para que un monto nunca se corte de renglón
export const usd = (v) => `$\u00a0${v.toFixed(2)}`;
export const conSigno = (v) => `${v >= 0 ? '+' : '−'}\u00a0$\u00a0${Math.abs(v).toFixed(2)}`;
export const pct = (v, decimales = 1) => `${(v * 100).toFixed(decimales)}%`;
export const pctSigno = (v) => (v === null ? '-' : `${v >= 0 ? '+' : '−'}\u00a0${pct(Math.abs(v))}`);
export const color = (v) => (v >= 0 ? 'gana' : 'pierde');
export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
export const elegido = (nombre) => document.querySelector(`[name="${nombre}"]:checked`).value;

const renglon = (lista) => lista.map(([titulo, valor, clase, ayuda]) => el('div', { title: ayuda }, el('dt', {}, titulo), el('dd', { className: clase || '' }, valor)));
/** [[título, valor, clase?, ayuda?], ...] */
export const fichas = (lista) => el('dl', { className: 'fichas' }, renglon(lista));
/** Los mismos datos, uno por renglón */
export const renglones = (lista) => el('dl', { className: 'renglones' }, renglon(lista));

/** Ventana de aviso: devuelve null si se cancela, y si no lo escrito (o true) */
export function dialogo({ titulo, texto = '', contenido, entrada, accion = 'Aceptar', cancelar = false }) {
  return new Promise((ok) => {
    const campo = entrada === undefined ? null : el('input', { value: entrada, inputMode: 'decimal', 'aria-label': titulo });
    const no = el('button', { type: 'button', className: 'boton', onclick: () => d.close() }, 'Cancelar'), si = el('button', { value: 'si', className: 'boton si' }, accion);
    const d = el('dialog', { className: 'hoja', onclose: () => { d.remove(); ok(d.returnValue !== 'si' ? null : campo ? campo.value : true); } },
      el('form', { method: 'dialog' }, el('h2', {}, titulo), texto && el('p', {}, texto), contenido, campo, el('div', { className: 'acc' }, cancelar && no, si)));
    document.body.append(d);
    d.showModal();
    (campo || (cancelar ? no : si)).focus();
  });
}
/** Confirma algo irreversible: hay que mantener apretado hasta completar la firma. Soltar antes la borra */
export function firmar({ titulo, texto, contenido }) {
  return new Promise((ok) => {
    let reloj = null, avisado = false;
    const leyenda = el('span', {}, 'Mantené apretado para firmar'), trazo = svg('svg', { viewBox: '0 0 300 100', 'aria-hidden': 'true' },
      svg('path', { pathLength: 1, d: 'M8 72C30 20 52 6 56 18S30 88 44 82 74 40 82 46 70 78 84 74 100 44 108 50 98 76 112 72C126 66 140 8 154 12S126 96 142 84 172 42 182 50 170 78 186 72 204 46 212 52 206 74 222 68C240 60 262 48 290 30M60 90C120 78 200 78 270 84' }));
    const soltar = () => { clearTimeout(reloj); reloj = null; caja.classList.remove('firmando'); };
    const apretar = () => { if (reloj) return; caja.classList.add('firmando'); reloj = setTimeout(() => d.close('si'), 1250); };
    const tecla = (e) => e.key === ' ' || e.key === 'Enter';
    const caja = el('button', { type: 'button', className: 'firmar', onpointerdown: (e) => { if (e.button === 0) { caja.setPointerCapture(e.pointerId); apretar(); } }, onpointerup: soltar, onpointercancel: soltar, onblur: soltar, oncontextmenu: (e) => e.preventDefault(),
      onkeydown: (e) => { if (tecla(e)) { e.preventDefault(); if (!e.repeat) apretar(); } }, onkeyup: (e) => { if (tecla(e)) { e.preventDefault(); soltar(); } },
      // Un lector de pantalla no puede mantener apretado: activa dos veces
      onclick: (e) => { if (e.detail !== 0) return; if (avisado) d.close('si'); else { avisado = true; leyenda.textContent = 'Activá otra vez para confirmar'; } } }, trazo, leyenda);
    const no = el('button', { type: 'button', className: 'boton', onclick: () => d.close() }, 'Cancelar');
    const d = el('dialog', { className: 'hoja', onclose: () => { clearTimeout(reloj); d.remove(); ok(d.returnValue === 'si'); } }, el('h2', {}, titulo), el('p', {}, texto), contenido, caja, el('div', { className: 'acc' }, no));
    leyenda.setAttribute('aria-live', 'polite');
    document.body.append(d); d.showModal(); no.focus();
  });
}
export const avisar = (texto) => dialogo({ titulo: 'Atención', texto });

export async function leer(ruta) {
  const r = await fetch(ruta), j = await r.json();
  if (j.error && !r.ok) throw new Error(j.error);
  return j;
}
export async function enviar(ruta, datos) {
  const r = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }), j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
