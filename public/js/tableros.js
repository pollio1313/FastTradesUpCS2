// Gráficos de Estadísticas (qué rinde y qué no) y de Inventario (dónde está la plata)
import { DESGASTES, leerClave } from '../nucleo/skins.js';
import { $, color, conSigno, el, foto, pct, pctSigno, plural, svg, usd } from './dom.js';

const suma = (l, f) => l.reduce((t, x) => t + f(x), 0);
const corta = (col) => col.replace(/^The | Collection$/g, '') || 'Sin colección';
const recortar = (t, letras) => (t.length > letras ? `${t.slice(0, Math.max(1, letras - 1))}…` : t);
const plata = (v) => `${v < 0 ? '−' : ''}$ ${Number.isInteger(v) || Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(2)}`;

// ---- Piezas ----

/** Un gráfico con su título. dibujar(ancho) se llama con el ancho real, y otra vez si cambia */
function marco(titulo, nota, dibujar) {
  const caja = el('div', { className: 'lienzo' });
  caja.dibujar = dibujar;
  return el('figure', { className: 'marco' }, el('figcaption', {}, el('h2', {}, titulo), el('p', {}, nota)), caja);
}
/** Dibuja los que se ven: los de una pestaña o una sección cerrada esperan a que se abra */
export function medir() {
  cartel.hidden = true;
  for (const l of document.querySelectorAll('.lienzo')) if (l.clientWidth) l.replaceChildren(l.dibujar(l.clientWidth - 2 * AIRE));
}
const AIRE = 18; // el relleno de .lienzo
const lienzo = (w, h, dice, ...hijos) => svg('svg', { width: w, height: h, role: 'img', 'aria-label': dice }, ...hijos.flat(9).filter(Boolean));
const txt = (x, y, t, ancla = 'middle', c = '') => svg('text', { x, y, 'text-anchor': ancla, class: c }, t);
const linea = (x1, y1, x2, y2, c = 'eje') => svg('line', { x1, y1, x2, y2, class: c });
/** Cortes redondos (1, 2 o 5 por 10^n) entre dos valores */
function cortes(min, max, n = 5) {
  const r = max - min || 1, b = 10 ** Math.floor(Math.log10(r / n)), p = [1, 2, 5, 10].map((m) => m * b).find((m) => r / m <= n), res = [];
  for (let k = Math.ceil(min / p - 1e-9); k * p <= max + 1e-9; k++) res.push(Number((k * p).toFixed(6)));
  return res;
}
/** Las pérdidas van rayadas, para no depender del color */
let serie = 0;
function rayado() {
  const id = `raya${++serie}`;
  return { fill: `url(#${id})`, def: svg('defs', {}, svg('pattern', { id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('rect', { width: 2.5, height: 6, class: 'mp' }))) };
}
/** Columna con la punta redondeada y la base recta, para arriba o para abajo */
function columna(x, base, ancho, punta, raya) {
  const r = Math.min(4, Math.abs(base - punta), ancho / 2), s = punta < base ? 1 : -1;
  return svg('path', { ...(raya ? { class: 'hueca', fill: raya.fill } : { class: 'mg' }), d: `M${x} ${base}V${punta + s * r}q0 ${-s * r} ${r} ${-s * r}h${ancho - 2 * r}q${r} 0 ${r} ${s * r}V${base}Z` });
}

const cartel = el('div', { id: 'cartel', className: 'hoja', hidden: true });
document.body.append(cartel);
/** Muestra `lineas()` al pasar el mouse, tocar o llegar con el teclado */
function con(n, lineas) {
  const poner = (x, y) => {
    cartel.replaceChildren(...lineas().filter(Boolean).map((l) => (typeof l === 'string' ? el('span', {}, l) : l)));
    cartel.hidden = false;
    cartel.style.left = `${Math.max(8, Math.min(innerWidth - cartel.offsetWidth - 8, x + 14))}px`;
    cartel.style.top = `${y + 18 + cartel.offsetHeight > innerHeight ? Math.max(8, y - cartel.offsetHeight - 12) : y + 18}px`;
  };
  const esconder = () => { cartel.hidden = true; };
  n.setAttribute('tabindex', '0'); n.classList.add('toca');
  n.setAttribute('aria-label', lineas().filter(Boolean).map((l) => (typeof l === 'string' ? l : l.textContent)).filter(Boolean).join(', '));
  n.addEventListener('pointermove', (e) => poner(e.clientX, e.clientY));
  n.addEventListener('pointerleave', esconder); n.addEventListener('blur', esconder);
  n.addEventListener('focus', () => { if (!n.matches(':focus-visible')) return; const r = n.getBoundingClientRect(); poner(r.left + r.width / 2, r.top + r.height / 2); });
  return n;
}

// ---- Estadísticas ----

/** Colección por desgaste: dónde se gana y dónde no */
function matriz(lista) {
  const filas = Object.entries(Object.groupBy(lista, (a) => a.col)).map(([k, l]) => ({ nombre: corta(k), l })).sort((a, b) => b.l.length - a.l.length).slice(0, 9), ws = DESGASTES.filter((w) => lista.some((a) => a.w === w));
  return marco('Qué colección y qué desgaste rinden', 'Ganancia sobre lo gastado en cada cruce, en tus colecciones más usadas. Lleno es ganancia; rayado, pérdida.', (w) => {
    const izq = Math.min(170, w * 0.34), alto = 36, cw = (w - izq) / ws.length, raya = rayado();
    return lienzo(w, 24 + filas.length * alto, 'Rendimiento por colección y desgaste', raya.def, ws.map((d, n) => txt(izq + (n + 0.5) * cw, 14, d, 'middle', 'fuerte')), filas.map((g, f) => {
      const y = 24 + f * alto;
      return [txt(0, y + 22, recortar(g.nombre, Math.floor(izq / 7.5)), 'start'), ws.map((d, n) => {
        const l = g.l.filter((a) => a.w === d), x = izq + n * cw + 1, caja = { x, y: y + 1, width: cw - 2, height: alto - 2 };
        if (!l.length) return svg('rect', { ...caja, class: 'vacia' });
        const t = suma(l, (a) => a.resultado), v = t / (suma(l, (a) => a.costo) || 1);
        return con(svg('g', {}, svg('rect', { ...caja, ...(v < 0 ? { class: 'hueca', fill: raya.fill } : { class: 'mg' }), opacity: 0.2 + 0.7 * Math.min(1, Math.abs(v)) }),
          ...(cw > 50 ? [svg('rect', { x: x + cw / 2 - 26, y: y + 9, width: 50, height: 19, rx: 2, class: 'placa' }), txt(x + cw / 2 - 1, y + 23, `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(0)}%`, 'middle', 'fuerte')] : [])),
        () => [el('b', { className: color(v) }, pctSigno(v)), `${g.nombre} ${d}`, `${plural(l.length, 'contrato', 'contratos')}, ${conSigno(t)}`]);
      })];
    }));
  });
}

/** Cuatro grupos del mismo tamaño, del contrato más barato al más caro */
function porCosto(lista) {
  const o = [...lista].sort((a, b) => a.costo - b.costo), n = Math.min(4, o.length);
  const datos = Array.from({ length: n }, (_, i) => o.slice(Math.floor(i * o.length / n), Math.floor((i + 1) * o.length / n))).map((l) => ({ n: l.length, de: l[0].costo, a: l.at(-1).costo, v: suma(l, (a) => a.resultado) / (suma(l, (a) => a.costo) || 1) }));
  return marco('¿Conviene gastar más?', 'Tus contratos en cuatro grupos iguales, del más barato al más caro: cuánto rindió cada uno. Abajo, hasta cuánto costaban.', (w) => {
    const H = 250, izq = 50, max = Math.max(0, ...datos.map((d) => d.v)), min = Math.min(0, ...datos.map((d) => d.v)), y = (v) => 22 + (max - v) / (max - min || 1) * (H - 66), paso = (w - izq) / datos.length, raya = rayado();
    return lienzo(w, H, 'Rendimiento según el costo', raya.def, cortes(min, max).map((v) => [linea(izq, y(v), w, y(v), v ? 'grilla' : 'eje'), txt(izq - 8, y(v) + 4, pct(v, 0), 'end')]),
      datos.map((d, i) => { const x = izq + i * paso, medio = x + paso / 2; return [d.v && columna(medio - 12, y(0), 24, y(d.v), d.v < 0 && raya), txt(medio, d.v >= 0 ? y(d.v) - 7 : y(d.v) + 16, pct(d.v, 0), 'middle', 'fuerte'), txt(medio, H - 4, `a $${d.a.toFixed(2)}`),
        con(svg('rect', { x, y: 0, width: paso, height: H - 20, class: 'golpe' }), () => [el('b', { className: color(d.v) }, pctSigno(d.v)), `De ${usd(d.de)} a ${usd(d.a)}`, plural(d.n, 'contrato', 'contratos')])]; }));
  });
}

/** Cada arma ubicada por lo que costó y lo que devolvió. Escala logarítmica, porque hay armas de centavos y de decenas de
 * dólares, y propia de cada eje, para que no se amontonen */
function mapa(lista) {
  return marco('Lo que pusiste y lo que volvió', 'Sobre la línea recuperaste justo lo que pusiste. Más arriba, más ganaste; más abajo, más perdiste.', (w) => {
    const H = Math.min(560, Math.max(340, w * 0.44)), izq = 58, der = w - 4, piso = H - 44;
    const escala = (l, desde, hasta) => {
      const a = Math.log10(Math.min(...l) / 1.12), b = Math.log10(Math.max(...l) * 1.12), min = 10 ** a, max = 10 ** b, marcas = [];
      for (let e = -2; e < 5; e++) for (const m of [1, 2, 5]) if (m * 10 ** e > min && m * 10 ** e < max) marcas.push(m * 10 ** e);
      return { min, max, marcas: marcas.length > 2 ? marcas : cortes(min, max, 4), en: (n) => desde + (Math.log10(Math.min(max, Math.max(min, n))) - a) / (b - a) * (hasta - desde) };
    };
    const ex = escala(lista.map((a) => Math.max(0.01, a.costo)), izq, der), ey = escala(lista.map((a) => Math.max(0.01, a.recibido)), piso, 12), x = ex.en, y = ey.en, iw = Math.max(34, Math.min(66, w / 20)) * (lista.length > 70 ? 0.8 : 1);
    // La línea de empate pasa por donde costo = recibido, que con dos escalas ya no es la diagonal del cuadro
    const d0 = Math.max(ex.min, ey.min), d1 = Math.min(ex.max, ey.max), hay = d1 > d0;
    const zona = [[x(ex.min), y(ex.min)], ...(hay ? [[x(d0), y(d0)], [x(d1), y(d1)]] : []), [x(ex.max), y(ex.max)], [der, 12], [izq, 12]].map((p) => p.join()).join(' ');
    return lienzo(w, H, 'Costo de cada contrato contra lo recibido', svg('polygon', { class: 'zona', points: zona }),
      ey.marcas.map((n) => [linea(izq, y(n), der, y(n), 'grilla'), txt(izq - 10, y(n) + 4, plata(n), 'end')]), ex.marcas.map((n) => txt(x(n), piso + 20, plata(n))), linea(izq, piso, der, piso),
      hay && linea(x(d0), y(d0), x(d1), y(d1), 'ref'), txt(izq + 14, 32, 'Acá ganaste', 'start', 'fuerte'), txt(der - 12, piso - 14, 'Acá perdiste', 'end', 'fuerte'), txt((w + izq) / 2, H - 4, 'Lo que costó armarla'),
      [...lista].sort((a, b) => b.recibido - a.recibido).map((a) => {
        const cx = x(a.costo), cy = y(a.recibido), dibujo = a.img ? svg('image', { href: a.img, x: cx - iw / 2, y: cy - iw * 0.375, width: iw, height: iw * 0.75 }) : svg('circle', { cx, cy, r: 5, class: 'punto' });
        const g = con(svg('g', { class: 'pieza' }, svg('circle', { cx, cy, r: iw * 0.42, class: 'halo' }), dibujo), () => [foto(a.img), el('b', { className: color(a.resultado) }, `${conSigno(a.resultado)} (${pctSigno(a.costo ? a.resultado / a.costo : null)})`), el('strong', {}, a.nombre),
          `Costó ${usd(a.costo)}, ${a.vendida ? 'cobraste' : 'recibirías'} ${usd(a.recibido)}`, new Date(a.fecha).toLocaleDateString('es-AR')]);
        g.addEventListener('pointerenter', () => { if (g.parentNode.lastChild !== g) g.parentNode.append(g); }); // la que mirás queda adelante
        return g;
      }));
  });
}

/** @param {{h, costo: number, recibido: number, resultado: number}[]} con  contratos con todos los precios */
export function pintarAnalisis(contratos) {
  const lista = contratos.map(({ h, costo, recibido, resultado }) => {
    const { nombre, w } = leerClave(h.salio.k);
    return { costo, recibido, resultado, nombre: `${nombre} ${w}`, w, img: h.salio.img, col: h.salio.col || '', vendida: Boolean(h.salio.vendido), fecha: h.fecha };
  });
  $('verMapa').hidden = !lista.length;
  $('analisis').replaceChildren(...(lista.length ? [matriz(lista), porCosto(lista)] : []));
  $('mapa').replaceChildren(...(lista.length ? [mapa(lista)] : []));
  medir();
}

// ---- Inventario ----

/** Reparte un rectángulo en partes proporcionales, partiendo siempre por el lado más largo */
function repartir(l, x, y, w, h, res = []) {
  if (l.length < 2) { if (l.length) res.push({ ...l[0], x, y, w, h }); return res; }
  const total = suma(l, (i) => i.v);
  let n = 0, s = 0;
  while (n < l.length - 1 && (n === 0 || s + l[n].v / 2 < total / 2)) s += l[n++].v;
  const p = s / total, a = l.slice(0, n), b = l.slice(n);
  if (w > h) { repartir(a, x, y, w * p, h, res); repartir(b, x + w * p, y, w * (1 - p), h, res); } else { repartir(a, x, y, w, h * p, res); repartir(b, x, y + h * p, w, h * (1 - p), res); }
  return res;
}

function cuadros(items) {
  const juntos = Object.entries(Object.groupBy(items.filter((i) => i.valor), (i) => i.nombre)).map(([k, l]) => ({ k, n: suma(l, (i) => i.cantidad), v: suma(l, (i) => i.valor * i.cantidad), img: l[0].img, color: l[0].color })).sort((a, b) => b.v - a.v);
  if (juntos.length < 2) return null;
  const total = suma(juntos, (i) => i.v);
  return marco('Dónde está tu plata', 'Cuanto más grande el cuadro, más plata tenés en ese item. Los repetidos van juntos.', (w) => {
    const H = Math.min(500, Math.max(340, w * 0.4)), cuantos = w < 600 ? 12 : 32, resto = juntos.slice(cuantos), top = juntos.slice(0, cuantos);
    if (resto.length) top.push({ k: `Otros ${resto.length} distintos`, n: 1, v: suma(resto, (i) => i.v) });
    return lienzo(w, H, 'Valor del inventario repartido por item', repartir(top, 0, 0, w, H).map((r) => {
      const cabe = r.w > 92 && r.h > 66, pie = cabe ? 46 : 8, iw = Math.min(r.w - 16, (r.h - pie - 12) * 1.33, 260), cuadro = svg('rect', { x: r.x + 1, y: r.y + 1, width: Math.max(0, r.w - 2), height: Math.max(0, r.h - 2), rx: 2, class: 'lote' });
      if (r.color) cuadro.style.setProperty('--r', r.color);
      return con(svg('g', {}, cuadro, ...(r.img && iw > 24 ? [svg('image', { href: r.img, x: r.x + (r.w - iw) / 2, y: r.y + 6 + (r.h - pie - 12 - iw * 0.75) / 2, width: iw, height: iw * 0.75 })] : []),
        ...(cabe ? [txt(r.x + 11, r.y + r.h - 27, recortar(r.k.replace(/ \([^)]*\)$/, ''), Math.floor((r.w - 18) / 6.8) - (r.n > 1 ? 4 : 0)) + (r.n > 1 ? ` x${r.n}` : ''), 'start'), txt(r.x + 11, r.y + r.h - 11, usd(r.v), 'start', 'fuerte')] : [])),
      () => [el('b', {}, usd(r.v)), el('strong', {}, r.k + (r.n > 1 ? ` x${r.n}` : '')), `${(r.v / total * 100).toFixed(1)}% de tu inventario`]);
    }));
  });
}

function pagadoContraHoy(items) {
  const l = items.filter((i) => i.dif !== null).sort((a, b) => Math.abs(b.dif * b.cantidad) - Math.abs(a.dif * a.cantidad)).slice(0, 14);
  if (!l.length) return null;
  return marco('De lo que pagaste a lo que recibirías', `${l.length > 1 ? `Los ${l.length} items` : 'El item'} con más diferencia. El aro es lo que pagaste; el punto lleno, lo que te quedaría hoy.`, (w) => {
    const izq = Math.min(270, w * 0.42), alto = 30, max = Math.max(...l.flatMap((i) => [i.neto, i.compra.precio])) || 1, x = (v) => izq + 8 + v / max * (w - izq - 84);
    return lienzo(w, l.length * alto + 26, 'Compra contra valor actual', cortes(0, max, w < 600 ? 3 : 6).map((v) => [linea(x(v), 0, x(v), l.length * alto, v ? 'grilla' : 'eje'), txt(x(v), l.length * alto + 18, plata(v))]),
      l.map((i, n) => {
        const y = n * alto + 15, a = x(i.compra.precio), b = x(i.neto);
        return con(svg('g', {}, svg('rect', { x: 0, y: y - 15, width: w, height: alto, class: 'golpe' }), txt(0, y + 4, recortar(i.nombre, Math.floor(izq / 7)), 'start'), linea(a, y, b, y, i.dif >= 0 ? 'trazo' : 'trazo cae'),
          svg('circle', { cx: a, cy: y, r: 5, class: 'aro' }), svg('circle', { cx: b, cy: y, r: 6, class: i.dif >= 0 ? 'mg' : 'mp' }), txt(Math.max(a, b) + 14, y + 4, conSigno(i.dif), 'start', 'fuerte')),
        () => [el('b', { className: color(i.dif) }, conSigno(i.dif)), el('strong', {}, i.nombre), `Pagaste ${usd(i.compra.precio)}`, `Recibirías ${usd(i.neto)}`]);
      }));
  });
}

export function pintarValor(items) {
  $('graficosInv').replaceChildren(...[cuadros(items), pagadoContraHoy(items)].filter(Boolean));
  medir();
}

let ancho = innerWidth;
addEventListener('resize', () => { if (innerWidth !== ancho) { ancho = innerWidth; medir(); } });
$('verMapa').addEventListener('toggle', medir);
