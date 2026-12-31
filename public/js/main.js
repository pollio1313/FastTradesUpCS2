import * as contratos from './contratos.js';
import * as calculadora from './calculadora.js';
import * as estadisticas from './estadisticas.js';
import * as inventario from './inventario.js';
import { dibujar } from './grafico.js';
import { medir } from './tableros.js';
import { $, leer } from './dom.js';
import { aplicarTema, eleccion, estado, guardarPreferencias, leerPreferencias } from './estado.js';

const PESTANAS = ['contratos', 'calculadora', 'estadisticas', 'inventario'];
let firma = '', actual = '', propuesto = null;

/** La web abre el programa con #contrato=id,id,... (10 números) */
function leerPropuesta() {
  const m = /^#contrato=(\d{1,20}(?:,\d{1,20}){9})$/.exec(location.hash);
  if (m) propuesto = [...new Set(m[1].split(','))];
}
leerPropuesta();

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
  calculadora.cambioInventario();
  // Espera a que CS2 mande las skins antes de elegirlas
  if (propuesto && e.items.length) { contratos.proponer(propuesto); propuesto = null; }
}

function abrir(nombre) {
  if (!PESTANAS.includes(nombre)) nombre = PESTANAS[0];
  if (nombre === actual) return;
  actual = nombre; scrollTo(0, 0);
  for (const p of PESTANAS) $(p).hidden = p !== nombre;
  document.querySelectorAll('[data-pestana]').forEach((b) => { const si = b.dataset.pestana === nombre; b.classList.toggle('activa', si); b.setAttribute('aria-selected', si); });
  if (location.hash.slice(1) !== nombre) history.replaceState(null, '', `#${nombre}`);
  medir();
  if (nombre === 'estadisticas') { dibujar(); estadisticas.verOrdenes(); }
  if (nombre === 'calculadora') calculadora.abrir();
  if (nombre === 'inventario') inventario.pedirInventario(false);
}

leerPreferencias();
contratos.iniciar(cargar); calculadora.iniciar(); estadisticas.iniciar(cargar); inventario.iniciar();
document.querySelectorAll('[data-pestana]').forEach((b) => { b.onclick = () => { const ir = () => abrir(b.dataset.pestana); if (document.startViewTransition) document.startViewTransition(ir); else ir(); }; });
addEventListener('hashchange', () => { leerPropuesta(); abrir(location.hash.slice(1)); if (propuesto && estado.items.length) { contratos.proponer(propuesto); propuesto = null; } });
for (const id of ['tipo', 'com', 'base']) $(id).addEventListener('change', () => {
  $('campoCom').hidden = $('tipo').value !== 'custom';
  calculadora.buscar(); calculadora.pintar();
  contratos.pintarSeleccion(); estadisticas.pintarEstadisticas(); inventario.pintarInventario();
});
$('tema').addEventListener('change', aplicarTema);
document.addEventListener('change', guardarPreferencias);
abrir(location.hash.slice(1));
cargar();
setInterval(cargar, 3000);
setInterval(() => { if (actual === 'inventario') inventario.verInventario(); }, 3000);
