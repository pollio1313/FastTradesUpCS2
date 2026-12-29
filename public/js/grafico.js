// Balance acumulado: la línea llena es lo que pasó y la punteada lo esperable. La distancia entre las dos es la suerte.
import { $, color, conSigno, el, elegido, foto, svg } from './dom.js';

let puntos = [], corrido = null; // corrido: dónde lo dejaste al deslizar; null = pegado al final
const DIA = 86400000, EJE = 62, ALTO = 250;

/** @param {{h, resultado: number, esperado: number|null}[]} lista  en orden de fecha */
export function graficar(lista) { puntos = lista; dibujar(); }

/** Marcas redondas (1, 2 o 5 por 10^n) que dan a lo sumo 5 líneas */
function escala(rango) {
  const base = 10 ** Math.floor(Math.log10(rango / 4));
  return [1, 2, 5, 10].map((m) => m * base).find((m) => rango / m <= 5);
}

export function dibujar() {
  const caja = $('grafico'), ancho = caja.clientWidth - EJE - 14;
  if (ancho <= 0) return; // pestaña cerrada: se dibuja al abrirla
  const desde = Date.now() - Number(elegido('periodo')) * DIA, lista = puntos.filter((p) => p.h.fecha >= desde), n = lista.length;
  const real = [0], esperado = lista.every((p) => p.esperado !== null) ? [0] : null;
  for (const p of lista) { real.push(real.at(-1) + p.resultado); esperado?.push(esperado.at(-1) + p.esperado); }
  const total = real[n];
  $('balPer').textContent = n ? conSigno(total) : '-'; $('balPer').className = n ? color(total) : '';
  $('leyenda').replaceChildren(...(n && esperado ? [el('span', { className: 'real' }, 'Lo que pasó'), el('span', { className: 'esperado' }, 'Lo esperable sin suerte')] : []));
  if (!n) { caja.textContent = 'No hay contratos con todos los precios en este período.'; return; }

  // Con las armas a la vista cada punto necesita su lugar: si no entran, el gráfico se desliza de costado
  const armas = $('verArmas').checked, borde = armas ? 38 : 14, W = Math.max(ancho, borde * 2 + n * (armas ? 62 : 10)), paso = (W - borde * 2) / n;
  const iw = Math.min(72, paso - 4), ih = iw * 0.75, arriba = armas ? ih + 18 : 14, H = arriba + ALTO + 30;
  const todos = [...real, ...(esperado || [])], max = Math.max(...todos), min = Math.min(...todos), rango = max - min || 1, marca = escala(rango);
  const y = (v) => arriba + (max - v) / rango * ALTO, x = (i) => borde + i * paso, trazo = 'var(--txt)', fondo = total >= 0 ? 'var(--gana)' : 'var(--pierde)', camino = (l) => l.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const eje = svg('svg', { width: EJE, height: H }), s = svg('svg', { width: W, height: H, role: 'img', 'aria-label': `Balance acumulado del período: ${conSigno(total)}. El detalle está en la tabla de abajo.` });
  for (let k = Math.ceil(min / marca - 0.001); k * marca <= max + marca * 0.001; k++) {
    const v = k * marca;
    eje.append(svg('text', { x: EJE - 8, y: y(v) + 4, 'text-anchor': 'end' }, `$ ${v.toFixed(marca < 1 ? 2 : 0)}`));
    s.append(svg('line', { x1: 0, x2: W, y1: y(v), y2: y(v), stroke: k ? 'var(--linea)' : 'var(--sec)' }));
  }
  s.append(svg('polygon', { points: `${x(0)},${y(0)} ${camino(real)} ${x(n)},${y(0)}`, fill: fondo, opacity: 0.16 }));
  if (esperado) s.append(svg('polyline', { points: camino(esperado), fill: 'none', stroke: 'var(--marca)', 'stroke-width': 2.5, 'stroke-dasharray': '1 6', 'stroke-linecap': 'round' }));
  s.append(svg('polyline', { points: camino(real), fill: 'none', stroke: trazo, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const guia = svg('line', { y1: arriba - 6, y2: arriba + ALTO, stroke: 'var(--sec)', visibility: 'hidden' });
  s.append(guia);
  if (armas) lista.forEach(({ h }, i) => { if (h.salio.img) s.append(svg('image', { x: x(i + 1) - iw / 2 + 2, y: y(real[i + 1]) - ih - 7, width: iw - 4, height: ih - 4, href: h.salio.img })); });
  if (paso >= 9) real.forEach((v, i) => s.append(svg('circle', { cx: x(i), cy: y(v), r: 4, fill: trazo, stroke: 'var(--hondo)', 'stroke-width': 2 })));
  // La fecha se escribe solo cuando cambia el día y hay lugar
  let dia = '', ultimo = -99;
  lista.forEach(({ h }, i) => {
    const f = new Date(h.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
    if (f === dia || x(i + 1) - ultimo < 42) return;
    s.append(svg('text', { x: x(i + 1), y: H - 6, 'text-anchor': 'middle' }, f)); dia = f; ultimo = x(i + 1);
  });

  const desliza = el('div', { className: 'desliza' }), globo = el('div', { className: 'globo hoja', hidden: true });
  desliza.append(s);
  s.onpointermove = s.onpointerdown = (e) => {
    const i = Math.max(1, Math.min(n, Math.round((e.clientX - s.getBoundingClientRect().left - borde) / paso))), { h, resultado, esperado: medio } = lista[i - 1];
    guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); guia.setAttribute('visibility', 'visible');
    globo.replaceChildren(...[foto(h.salio.img), el('b', { className: color(resultado) }, conSigno(resultado)), el('strong', {}, h.salio.k.replace(/\|(\w\w)$/, ' · $1')),
      medio !== null && el('span', {}, `Se esperaba ${conSigno(medio)}`), el('span', {}, `Balance ${conSigno(real[i])}`), el('span', {}, new Date(h.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }))].filter(Boolean));
    globo.hidden = false;
    const px = EJE + x(i) - desliza.scrollLeft;
    globo.style.left = `${px + 206 > caja.clientWidth ? Math.max(0, px - 206) : px + 16}px`;
  };
  s.onpointerleave = () => { globo.hidden = true; guia.setAttribute('visibility', 'hidden'); };
  desliza.onscroll = () => { s.onpointerleave(); corrido = desliza.scrollLeft + desliza.clientWidth < desliza.scrollWidth - 4 ? desliza.scrollLeft : null; };
  caja.replaceChildren(eje, desliza, globo);
  desliza.scrollLeft = corrido === null ? desliza.scrollWidth : corrido;
}
