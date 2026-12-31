// Steam simulado: mismo comportamiento que ConexionSteam, con un inventario inventado pero reproducible.
// Sirve para mostrar el programa sin cuenta y para probar de punta a punta sin gastar nada.
import { EventEmitter } from 'node:events';
import { DESGASTES, clavePrecio, desgaste, nombreMercado } from '../public/nucleo/skins.js';
import { conComision, netoSteam } from '../public/nucleo/dinero.js';
import { distribucion } from '../public/nucleo/contrato.js';
import { DIA, HORA } from './config.js';

const BASE = { 1: 0.05, 2: 0.12, 3: 0.55, 4: 2.6, 5: 13, 6: 70 }, POR_DESGASTE = { FN: 2.1, MW: 1.35, FT: 1, WW: 0.86, BS: 0.78 };
const PRIMER_ID = 50_000_000_000;

function azar(semilla) { // mulberry32
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const semillaDe = (t) => { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; };

export class ConexionDemo extends EventEmitter {
  mensaje = 'Conectado (demo).'; qr = null; bloqueado = false; conectado = true;
  inventario = [];
  /** Para probar fallos: 'rechazado' | 'sin-respuesta' | 'se-pierde' (se hace, pero la respuesta no llega) */
  falla = null;
  #r = azar(2026);
  #inicio = Date.now() - 45 * DIA;
  #eventos = [];

  /** @param {import('./catalogo.js').Catalogo} catalogo */
  constructor(catalogo, cantidad = 130) {
    super();
    this.catalogo = catalogo;
    this.web = {
      lista: true, renovar() {}, inventario: async (c) => (c === 2 ? this.#comoWeb() : []), ordenes: async () => this.#ordenes(),
      historial: async (desde, n) => ({ lista: this.#eventos.slice(desde, desde + n), total: this.#eventos.length }), precio: async (n) => this.precio(n),
    };
    const utiles = Object.values(Object.groupBy(catalogo.todas().filter((s) => s.col && s.rareza >= 2 && s.rareza <= 4 && catalogo.salidas(s.col, s.rareza).length), (s) => s.col))
      .filter((l) => new Set(l.map((s) => s.rareza)).size >= 2).slice(-6).flat();
    if (!utiles.length) throw new Error('El catálogo no tiene colecciones para la demo.');
    for (let n = 0; n < cantidad; n++) this.#comprar(utiles, this.#inicio + n / cantidad * 44 * DIA);
    this.utiles = utiles;
  }

  async iniciar() { this.emit('web'); }
  cerrar() {}

  #crear(skin, float, t, st = false) {
    const id = String(PRIMER_ID + Math.floor((t - this.#inicio) / 1000) * 100 + Math.floor(this.#r() * 100));
    const i = { id, def_index: skin.arma, paint_index: skin.pintura, paint_wear: Math.fround(float), rarity: skin.rareza, quality: 4, ...(st && { kill_eater_value: 0 }) };
    if (t > Date.now() - 7 * DIA) i.tradable_after = new Date(t + 7 * DIA);
    return i;
  }

  #comprar(skins, t) {
    const s = skins[Math.floor(this.#r() * skins.length)], w = this.#r() < 0.45 ? [0.15, 0.3] : [0.05, 0.6], float = Math.min(s.max - 0.001, Math.max(s.min, w[0] + this.#r() * (w[1] - w[0])));
    const i = this.#crear(s, float, t), nombre = nombreMercado(s.nombre, false, desgaste(float)), centavos = Math.max(3, Math.round(this.precio(nombre).v * (78 + this.#r() * 27)));
    this.inventario.push(i);
    this.#eventos.unshift({ event_type: 4, time_event: Math.round(t - HORA * this.#r()), description: { market_hash_name: nombre }, listing: { listingid: `L${i.id}`, asset: { appid: 730, id: `1${i.id}` } },
      purchase: { paid_amount: centavos, paid_fee: 0, currencyid: 2001 } });
  }

  precio(nombre) {
    const s = this.catalogo.delMercado(nombre), w = DESGASTES.find((d) => nombre === nombreMercado(s?.nombre, nombre.includes('StatTrak'), d));
    if (!s || !w) return { v: null, mediana: null, vol: 0 };
    const r = azar(semillaDe(s.nombre)), v = Math.max(0.03, Math.round(BASE[s.rareza] * (0.5 + r() * 1.7) * POR_DESGASTE[w] * 100) / 100);
    return { v, mediana: v, vol: Math.floor(3 + r() * 400) };
  }

  #comoWeb() {
    return this.inventario.map((i) => { const d = this.catalogo.describir(i); return { id: i.id, cantidad: 1, contexto: 2, nombre: nombreMercado(d.nombre, d.st, desgaste(d.float)), tradable: 1, marketable: 1, img: d.img, avisos: [] }; });
  }

  #ordenes() {
    return this.utiles.slice(0, 8).flatMap((s, n) => ['FT', 'WW'].map((w) => { const nombre = nombreMercado(s.nombre, false, w); return { nombre, cantidad: 20, resta: 20 - (n * 3) % 17, precio: Math.max(0.03, Math.floor(this.precio(nombre).v * 85) / 100), dolares: true, img: s.img }; }));
  }

  /** Sortea el resultado con las mismas reglas que usa el programa para predecirlo */
  sortear(items, t = Date.now()) {
    const { filas } = distribucion(items, (i) => this.catalogo.salidas(i.col, i.rareza));
    let x = this.#r(), fila = filas[filas.length - 1];
    for (const f of filas) { if (x < f.p) { fila = f; break; } x -= f.p; }
    return this.#crear(this.catalogo.porNombre(fila.nombre), fila.float, t, items[0].st);
  }

  async hacerContrato(receta, ids, anotar) {
    const error = (codigo, m) => Object.assign(new Error(m), { codigo });
    if (this.falla === 'rechazado') { anotar({ tipo: 1003, hex: 'ffff050000000000' }); throw error('rechazado', 'Steam rechazó el contrato. El detalle queda en fallos.json.'); }
    if (this.falla === 'sin-respuesta') throw error('sin-respuesta', 'Steam no respondió.');
    const nueva = this.sortear(this.inventario.filter((i) => ids.includes(i.id)).map((i) => this.catalogo.describir(i)));
    this.inventario = this.inventario.filter((i) => !ids.includes(i.id)).concat(nueva);
    if (this.falla === 'se-pierde') throw error('sin-respuesta', 'Steam no respondió.');
    return nueva.id;
  }

  /** Una skin comprada en el pasado que ya no está (para armar el historial) */
  usada(skin, float, t) { return { ...this.catalogo.describir(this.#crear(skin, float, t)) }; }
}

/** Los precios inventados de todo el catálogo, con la forma de PreciosGenerales */
export class PreciosDemo {
  constructor(steam) { this.steam = steam; }
  async ver() {
    const precios = {};
    for (const s of this.steam.catalogo.deColecciones()) for (const w of DESGASTES) { const n = nombreMercado(s.nombre, false, w), { v } = this.steam.precio(n); precios[n] = [v, v]; }
    return { fecha: Date.now(), precios, aviso: '' };
  }
}

/** 38 contratos ya hechos, algunos vendidos, para que Estadísticas tenga qué mostrar */
export function sembrarHistorial(app, steam, catalogo) {
  const r = azar(7), db = app.db.datos, porGrupo = Object.values(Object.groupBy(steam.utiles, (s) => `${s.col}|${s.rareza}`)), v = (n) => { const p = steam.precio(n); db.mercado[n] = { ...p, fecha: Date.now() - HORA }; return p.v; };
  for (let n = 0; n < 38; n++) {
    const t = Math.round(Date.now() - (40 - n * 1.04) * DIA + r() * 8 * HORA), grupo = porGrupo[Math.floor(r() * porGrupo.length)];
    const usados = Array.from({ length: 10 }, () => { const s = grupo[Math.floor(r() * grupo.length)]; return steam.usada(s, Math.max(s.min, Math.min(s.max - 0.01, 0.15 + r() * 0.2)), t - DIA); });
    const { filas } = distribucion(usados, (i) => catalogo.salidas(i.col, i.rareza)), cruda = steam.sortear(usados, t), salio = catalogo.describir(cruda);
    const posibles = filas.map((f) => ({ clave: f.clave, p: f.p, float: f.float, v: v(f.clave) })), precio = v(nombreMercado(salio.nombre, salio.st, desgaste(salio.float)));
    const costo = Math.max(0.3, posibles.reduce((s, x) => s + x.p * netoSteam(x.v), 0) * (0.72 + r() * 0.4)), h = { fecha: t, posibles,
      usados: usados.map((u) => ({ k: clavePrecio(u), id: u.id, float: u.float, precio: Math.round(costo * (8 + r() * 4)) / 100 })), salio: { k: clavePrecio(salio), precio, id: salio.id, float: salio.float } };
    if (t < Date.now() - 9 * DIA && r() < 0.8) {
      const neto = netoSteam(precio);
      h.salio.vendido = { neto, fecha: t + 8 * DIA }; h.salio.precio = conComision(Math.round(neto * 100)) / 100;
    } else steam.inventario.push(cruda);
    db.historial.push(h);
  }
  app.db.guardar();
}
