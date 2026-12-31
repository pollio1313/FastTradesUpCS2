// Inventario: a cuánto se compró cada item, cuánto vale hoy y qué skins sirven para contratos.
import { RANGOS, claveGrupo, desgaste, leerNombreMercado, nombreMercado } from '../public/nucleo/skins.js';
import { TAMANO, normalizar } from '../public/nucleo/contrato.js';
import { emparejarCompras } from './emparejar.js';
import { HORA, MINUTO, esperar } from './config.js';

const SOUVENIR = 12, INUSUAL = 3; // calidades: 3 = cuchillos y guantes

export class Inventario {
  items = [];
  estado = '';
  error = '';
  trabajando = false;
  bloqueadas = new Set(); // publicadas o protegidas: CS2 las muestra, pero rechaza cualquier contrato que las use
  #compras = new Map();
  #vistos = new Set();
  #revisados = new Set();
  #ultima = 0;
  #turno = 0;

  /** @param {{steam, catalogo, db, mercado, archivoMercado, pausaPrecios?: number}} o  pausaPrecios: Steam deja consultar unos 20 por minuto */
  constructor({ steam, catalogo, db, mercado, archivoMercado, pausaPrecios = 3200 }) {
    Object.assign(this, { steam, catalogo, db, mercado, archivoMercado, pausaPrecios });
  }

  // ---- Consultas ----

  /** Skins que se pueden gastar en un contrato: sin las de cajas de almacenamiento, souvenirs, cuchillos ni bloqueadas */
  disponibles() {
    return this.steam.inventario.filter((i) => i.paint_wear !== undefined && !i.casket_id && !this.bloqueadas.has(i.id) &&
      i.rarity >= 1 && i.rarity <= 5 && i.quality !== SOUVENIR && i.quality !== INUSUAL).map((i) => this.catalogo.describir(i));
  }

  valorHoy(i) { return i.float === undefined ? null : this.db.datos.mercado[nombreMercado(i.nombre, i.st, desgaste(i.float))]?.v ?? null; }

  /** Lo que salió de un contrato costó lo que costaron las 10 skins usadas */
  compraDe(id) {
    const db = this.db.datos, m = this.archivoMercado.datos;
    if (db.compras[id]) return db.compras[id];
    const h = db.historial.find((x) => x.salio.id === id);
    if (h) return h.usados.some((x) => x.precio === null) ? null : { precio: h.usados.reduce((t, x) => t + x.precio, 0), fecha: h.fecha, origen: 'contrato' };
    const guardada = m.compras[m.enlaces[id]];
    return guardada ? { ...guardada, origen: 'mercado' } : this.#compras.get(id) || null;
  }

  /** Las disponibles con su costo y su valor, y todo lo que puede salir de ellas */
  paraContratos() {
    const deContrato = new Set(this.db.datos.historial.map((h) => h.salio.id)), salidas = {};
    const items = this.disponibles().map((i) => {
      const c = this.compraDe(i.id);
      salidas[`${i.col}|${i.rareza}`] ??= this.catalogo.salidas(i.col, i.rareza);
      return { ...i, compra: c?.precio ?? null, hoy: this.valorHoy(i), deContrato: deContrato.has(i.id) && c?.origen !== 'manual', buscando: !c && !this.#revisados.has(i.id) };
    });
    return { items, salidas };
  }

  ver() {
    const db = this.db.datos, ocultas = new Set(db.ocultas);
    return { error: this.error, estado: this.estado, trabajando: this.trabajando, items: this.items.map((i) => ({ ...i, color: this.catalogo.delMercado(i.nombre)?.color || '',
      oculta: ocultas.has(i.id), compra: this.compraDe(i.id), valor: db.mercado[i.nombre]?.v ?? null })) };
  }

  // ---- Cambios a mano ----

  /** Precio de compra de lo que vino por intercambio o fuera del mercado; null lo borra */
  ponerCompra({ id, v }) {
    if (!/^\d+$/.test(id) || !(v === null || (Number.isFinite(v) && v >= 0))) throw new Error('Precio inválido.');
    if (v === null) delete this.db.datos.compras[id]; else this.db.datos.compras[id] = { precio: v, fecha: Date.now(), origen: 'manual' };
    this.db.guardar();
  }

  /** Oculta o vuelve a mostrar un item, o todos los que tienen ese nombre */
  ocultar({ id, nombre, oculta }) {
    const db = this.db.datos, ids = this.items.filter((i) => (nombre ? i.nombre === nombre : i.id === id)).map((i) => i.id);
    db.ocultas = db.ocultas.filter((x) => !ids.includes(x)).concat(oculta ? ids : []);
    this.db.guardar();
  }

  // ---- Actualización desde Steam ----

  async actualizarBloqueadas() {
    if (!this.steam.web.lista) return;
    try { this.bloqueadas = new Set((await this.steam.web.inventario(16)).map((i) => i.id)); } catch (e) { console.error('No pude consultar las skins bloqueadas:', e.message); } // sigue con la lista anterior
  }

  async #leer() {
    const floats = new Map(this.steam.inventario.map((i) => [i.id, i.paint_wear])), items = [];
    for (const contexto of [2, 16]) for (const i of await this.steam.web.inventario(contexto)) {
      const float = floats.get(i.id), trabada = contexto === 16;
      // Medallas, música de fábrica y demás cosas que nunca se pueden vender quedan afuera
      const seVendera = i.avisos.some((x) => /(tradable|marketable).* after/i.test(x));
      if (i.nombre && (i.marketable || trabada || float !== undefined || seVendera)) items.push({ id: i.id, nombre: i.nombre, float, cantidad: i.cantidad, trabada, img: i.img });
    }
    return items;
  }

  /** Todo lo que puede salir de un contrato con las skins que hay, en cada desgaste alcanzable */
  posiblesResultados() {
    const grupos = Object.groupBy(this.disponibles().filter((i) => this.catalogo.salidas(i.col, i.rareza).length), claveGrupo), res = new Set();
    for (const g of Object.values(grupos)) {
      if (g.length < TAMANO) continue;
      const f = g.map(normalizar).sort((a, b) => a - b), media = (l) => l.reduce((t, x) => t + x, 0) / TAMANO;
      const bajo = media(f.slice(0, TAMANO)), alto = media(f.slice(-TAMANO));
      for (const i of g) for (const s of this.catalogo.salidas(i.col, i.rareza)) for (const w in RANGOS) {
        if (s.min + bajo * (s.max - s.min) <= RANGOS[w][1] && s.min + alto * (s.max - s.min) >= RANGOS[w][0]) res.add(nombreMercado(s.nombre, i.st, w));
      }
    }
    return [...res];
  }

  /** Un precio de Steam, respetando la pausa entre consultas aunque las pidan de dos lados a la vez */
  async #precio(nombre) {
    const hora = Math.max(Date.now(), this.#turno);
    this.#turno = hora + this.pausaPrecios;
    if (hora > Date.now()) await esperar(hora - Date.now());
    const p = await this.steam.web.precio(nombre);
    if (p) { this.db.datos.mercado[nombre] = { ...p, fecha: Date.now() }; this.db.guardar(); }
    return p;
  }

  /** Precio actual de una skin cualquiera, para la calculadora */
  async consultarPrecio({ nombre }) {
    const { conPrefijo, st, w } = leerNombreMercado(String(nombre)), skin = this.catalogo.delMercado(nombre);
    if (!skin || !w || nombre !== nombreMercado(skin.nombre, st, w)) throw new Error(`No conozco esa skin: ${conPrefijo.slice(0, 80)}`);
    let x = this.db.datos.mercado[nombre];
    if (!(Date.now() - x?.fecha < 10 * MINUTO)) {
      if (!await this.#precio(nombre)) throw new Error('Steam no contestó el precio. Probá de nuevo en un rato.');
      x = this.db.datos.mercado[nombre];
    }
    return { v: x.v, vol: x.vol ?? null, fecha: x.fecha };
  }

  /** Solo pide los precios vencidos. `contratos`: empieza por lo que puede salir de un contrato */
  async #buscarPrecios({ vence, cortar, contratos }) {
    const precios = this.db.datos.mercado, vencido = (n, ms) => !(Date.now() - precios[n]?.fecha < ms);
    const tengo = this.items.map((i) => i.nombre).filter((n) => vencido(n, vence));
    const salen = this.posiblesResultados().filter((n) => vencido(n, contratos ? vence : 6 * HORA));
    const nombres = [...new Set(contratos ? [...salen, ...tengo] : [...tengo, ...salen])];
    for (const [n, nombre] of nombres.entries()) {
      const resta = Math.ceil((nombres.length - n) * this.pausaPrecios / MINUTO);
      this.estado = `Buscando precios actuales: ${n + 1} de ${nombres.length}${resta > 1 ? `, faltan unos ${resta} min` : ''}...`;
      if (cortar && this.hayNuevas()) return; // primero la compra de las skins nuevas; los precios siguen después
      await this.#precio(nombre);
    }
  }

  async actualizar({ forzar = false, contratos = false } = {}) {
    if (this.trabajando) return;
    this.trabajando = true; this.error = ''; this.#ultima = Date.now();
    this.#vistos = new Set(this.disponibles().map((i) => i.id));
    const errores = [], emparejar = () => { this.#compras = emparejarCompras(this.items, this.db.datos.historial, this.archivoMercado.datos); };
    try {
      this.estado = 'Leyendo el inventario...';
      this.items = await this.#leer();
      emparejar();
      let completa = false;
      try {
        completa = await this.mercado.buscarCompras((n, total) => { this.estado = `Leyendo tu historial del mercado: página ${n}${total ? ` de ${total}` : ''}...`; });
      } catch (e) { errores.push(`No pude leer todas las compras: ${e.message}. Tocá ↻ para reintentar.`); }
      emparejar();
      // Con el historial a medias la compra correcta puede faltar: solo se guarda si se leyó entero
      if (completa && this.#compras.size) {
        this.#compras.forEach((c, id) => { this.archivoMercado.datos.enlaces[id] = c.clave; });
        this.archivoMercado.guardar(0);
      }
      this.#revisados = new Set(this.items.map((i) => i.id));
      await this.#buscarPrecios({ vence: forzar ? 10 * MINUTO : 6 * HORA, cortar: !forzar, contratos });
    } catch (e) { errores.push(e.message); }
    this.error = errores.join(' '); this.estado = ''; this.trabajando = false;
    if (errores.length) console.error('Inventario:', this.error);
  }

  hayNuevas() {
    return this.steam.web.lista && this.steam.conectado && Date.now() - this.#ultima > 2 * MINUTO && this.disponibles().some((i) => !this.#vistos.has(i.id));
  }
}
