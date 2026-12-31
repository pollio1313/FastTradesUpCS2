// Lo que comparten las pestañas: los datos del servidor, lo elegido y las preferencias (que se recuerdan).
import { crearContexto } from '../nucleo/contrato.js';
import { crearNeto } from '../nucleo/dinero.js';
import { $, elegido } from './dom.js';

export const estado = { items: [], salidas: {}, mercado: {}, detalle: {}, precios: {}, historial: [], conexion: {}, actualizacion: {} };
export const eleccion = { ids: new Set(), cols: new Set(), grupo: '', desgaste: '' };

export const comision = () => ({ tipo: $('tipo').value, porcentaje: Number($('com').value) });
export const neto = (v) => crearNeto(comision())(v);
/** Datos para valuar contratos, en un formato que se le puede mandar al worker */
export const datosContexto = () => ({ salidas: estado.salidas, mercado: estado.mercado, comision: comision(), base: $('base').value });
export const contexto = () => crearContexto(datosContexto());
export const elegidas = () => estado.items.filter((i) => eleccion.ids.has(i.id));

const RECORDAR = ['tipo', 'com', 'base', 'tema', 'calcRareza', 'calcTipo', 'calcMaximo', 'calcProb', 'calcFloat'], RADIOS = ['objetivo', 'periodo', 'verHist', 'calcObjetivo', 'calcModo'];
export function guardarPreferencias() {
  const p = { armas: $('verArmas').checked, sinContrato: $('sinContrato').checked };
  for (const k of RECORDAR) p[k] = $(k).value;
  for (const k of RADIOS) p[k] = elegido(k);
  try { localStorage.setItem('preferencias', JSON.stringify(p)); } catch { /* navegación privada */ }
}
export const aplicarTema = () => { document.documentElement.dataset.tema = $('tema').value; };
export function leerPreferencias() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('preferencias')) || {}; } catch { /* sin preferencias */ }
  $('verArmas').checked = p.armas !== false; $('sinContrato').checked = p.sinContrato === true;
  for (const k of RECORDAR) if (p[k] !== undefined) $(k).value = p[k];
  if (!$('tema').value) $('tema').value = 'oscuro';
  for (const k of RADIOS) { const r = document.querySelector(`[name="${k}"][value="${p[k]}"]`); if (r) r.checked = true; }
  aplicarTema();
  $('campoCom').hidden = $('tipo').value !== 'custom';
}
