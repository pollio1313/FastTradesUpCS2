import * as contratos from './contratos.js';
import * as estadisticas from './estadisticas.js';
import * as inventario from './inventario.js';
import { dibujar } from './grafico.js';
import { $, leer } from './dom.js';
import { aplicarTema, eleccion, estado, guardarPreferencias, leerPreferencias } from './estado.js';

const PESTANAS = ['contratos', 'estadisticas', 'inventario'];
let firma = '', actual = '';

async function cargar() {
  let e;
  try { e = await leer('/api/estado'); } catch { $('msg').textContent = 'El programa no está corriendo.'; return; }
  const { conexion, actualizacion: a } = e;
  $('msg').textContent = a.estado || conexion.mensaje + (e.bloqueadas ? ` ${e.bloqueadas} skins ocultas por estar a la venta o protegidas.` : '');
  $('alerta').textContent = conexion.bloqueado ? 'Tenés CS2 abierto y Steam no deja leer tus skins al mismo tiempo. Cerrá el juego y se cargan solas.'
    : e.pendiente ? 'Hay un contrato sin confirmar: estoy revisando tu inventario para saber si se hizo.' : e.catalogo ? '' : 'Bajando los nombres y las imágenes de las skins...';
  $('entrada').hidden = !conexion.qr;
  document.body.classList.toggle('entrando', Boolean(conexion.qr));
  if (conexion.qr && $('qr').src !== conexion.qr) $('qr').src = conexion.qr;
  $('demo').hidden = !e.demo;
  $('actPrecios').disabled = a.trabajando; $('estadoPrecios').textContent = a.estado || a.error || 'Precios al día';
  const nueva = JSON.stringify([e.items, e.salidas, e.historial, e.mercado, e.pendiente, conexion.conectado]);
  // No redibuja mientras estás escribiendo un precio en el historial
  if (nueva === firma || ($('hist').contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) return;
  firma = nueva; Object.assign(estado, e);
  const hay = new Set(e.items.map((i) => i.id));
  eleccion.ids = new Set([...eleccion.ids].filter((id) => hay.has(id)));
  contratos.pintarGrupos(); contratos.pintarColecciones(); contratos.pintar(); estadisticas.pintarEstadisticas();
}

function abrir(nombre) {
  if (!PESTANAS.includes(nombre)) nombre = PESTANAS[0];
  if (nombre === actual) return;
  actual = nombre; scrollTo(0, 0);
  for (const p of PESTANAS) $(p).hidden = p !== nombre;
  document.querySelectorAll('[data-pestana]').forEach((b) => { const si = b.dataset.pestana === nombre; b.classList.toggle('activa', si); b.setAttribute('aria-selected', si); });
  if (location.hash.slice(1) !== nombre) history.replaceState(null, '', `#${nombre}`);
  if (nombre === 'estadisticas') { dibujar(); estadisticas.verOrdenes(); }
  if (nombre === 'inventario') inventario.pedirInventario(false);
}

leerPreferencias();
contratos.iniciar(cargar); estadisticas.iniciar(cargar); inventario.iniciar();
document.querySelectorAll('[data-pestana]').forEach((b) => { b.onclick = () => { const ir = () => abrir(b.dataset.pestana); if (document.startViewTransition) document.startViewTransition(ir); else ir(); }; });
addEventListener('hashchange', () => abrir(location.hash.slice(1)));
for (const id of ['tipo', 'com', 'base']) $(id).addEventListener('change', () => {
  $('campoCom').hidden = $('tipo').value !== 'custom';
  contratos.pintarSeleccion(); estadisticas.pintarEstadisticas(); inventario.pintarInventario();
});
$('tema').addEventListener('change', aplicarTema);
document.addEventListener('change', guardarPreferencias);
abrir(location.hash.slice(1));
cargar();
setInterval(cargar, 3000);
setInterval(() => { if (actual === 'inventario') inventario.verInventario(); }, 3000);
