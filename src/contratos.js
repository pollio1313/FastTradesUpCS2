// Hacer contratos y llevar su historial.
//
// Un contrato es irreversible, así que antes de mandarlo se anota en `db.pendiente` qué skins se usan y qué puede
// salir. Si Steam no contesta, o el programa se cierra en el medio, al volver a ver el inventario se sabe si se hizo:
// el float del resultado es exacto, así que la skin que salió se reconoce sin ambigüedad.
import { clavePrecio, desgaste, leerClave, nombreMercado } from '../public/nucleo/skins.js';
import { netoSteam } from '../public/nucleo/dinero.js';
import { TAMANO, distribucion } from '../public/nucleo/contrato.js';
import { MINUTO, esperar } from './config.js';

const TOLERANCIA_FLOAT = 1e-4;
const ESPERA_PENDIENTE = 2 * MINUTO; // cuánto se le da a Steam para reflejar un contrato que no contestó

export class Contratos {
  #enviando = false;
  /** @param {{steam, catalogo, db, inventario, fallos, demora?: number}} o */
  constructor({ steam, catalogo, db, inventario, fallos, demora = 1500 }) { Object.assign(this, { steam, catalogo, db, inventario, fallos, demora }); }

  // ---- Hacer un contrato ----

  /** @param {string[]} ids  @returns la skin que salió */
  async hacer(ids) {
    if (!Array.isArray(ids) || ids.length !== TAMANO || new Set(ids).size !== TAMANO || !ids.every((id) => /^\d+$/.test(id))) throw new Error('Se necesitan 10 skins distintas.');
    if (this.#enviando) throw new Error('Ya hay un contrato en curso.');
    if (this.db.datos.pendiente) throw new Error('Estoy confirmando si el contrato anterior se hizo. Probá de nuevo en un par de minutos.');
    this.#enviando = true;
    const mensajes = [];
    try { return await this.#hacer(ids, mensajes); } catch (e) {
      console.error(new Date().toLocaleString('es-AR'), 'Contrato:', e.message);
      this.#anotarFallo(e.message, ids, mensajes);
      throw e;
    } finally { this.#enviando = false; }
  }

  async #hacer(ids, mensajes) {
    const { steam, inventario, db } = this;
    if (steam.bloqueado) throw new Error('Tenés CS2 abierto. Cerralo y esperá a que diga "Conectado.". No se gastó nada.');
    if (!steam.conectado) throw new Error('No hay conexión con CS2. Esperá a que diga "Conectado." y probá de nuevo. No se gastó nada.');
    await inventario.actualizarBloqueadas(); // por si publicaste alguna recién
    const trabadas = steam.inventario.filter((i) => ids.includes(i.id) && inventario.bloqueadas.has(i.id)).map((i) => this.catalogo.describir(i).nombre);
    if (trabadas.length) throw new Error(`No se pueden usar porque están a la venta o protegidas: ${trabadas.join(', ')}. No se gastó nada; armá el contrato de nuevo.`);
    const items = inventario.disponibles().filter((i) => ids.includes(i.id));
    if (items.length !== TAMANO || items.some((i) => i.rareza !== items[0].rareza || i.st !== items[0].st)) throw new Error('Se necesitan 10 skins de la misma rareza y tipo.');

    // Si esto no se puede guardar, falla acá: antes de gastar nada
    db.datos.pendiente = { fecha: Date.now(), usados: items.map((i) => this.#fotoUsada(i)), posibles: this.#posibles(items) };
    db.guardar();
    let ganada;
    try { ganada = await steam.hacerContrato(items[0].rareza - 1 + (items[0].st ? 10 : 0), ids, (m) => { if (mensajes.length < 50) mensajes.push(m); }); } catch (e) {
      if (e.codigo === 'rechazado') { delete db.datos.pendiente; db.guardar(); throw e; }
      await esperar(this.demora);
      const salio = this.revisarPendiente();
      if (salio) return salio;
      throw new Error(`${e.message} Estoy revisando tu inventario para saber si se hizo: el resultado va a aparecer solo en Estadísticas.`);
    }
    await esperar(this.demora); // la skin nueva llega un instante después de la respuesta
    return this.#registrar(steam.inventario.find((i) => i.id === ganada));
  }

  #posibles(items) {
    const { filas } = distribucion(items, (i) => this.catalogo.salidas(i.col, i.rareza));
    return filas.map((f) => ({ clave: f.clave, p: f.p, float: f.float, v: this.db.datos.mercado[f.clave]?.v ?? null }));
  }

  /** Lo usado: lo que se pagó o, si no hay compra registrada, lo que darían hoy por venderlo */
  #fotoUsada(i) {
    const pagado = this.inventario.compraDe(i.id)?.precio ?? null, hoy = this.inventario.valorHoy(i);
    return { k: clavePrecio(i), id: i.id, float: i.float, precio: pagado ?? (hoy === null ? null : netoSteam(hoy)), ...(pagado === null && { estimado: true }) };
  }

  /** Pasa el contrato pendiente al historial */
  #registrar(nueva) {
    const { usados, posibles, fecha } = this.db.datos.pendiente;
    const salio = nueva ? this.catalogo.describir(nueva) : { nombre: 'Item nuevo, revisá tu inventario', img: '' };
    const k = clavePrecio(salio), precio = nueva ? this.inventario.valorHoy(salio) ?? this.db.datos.precios[k] ?? null : null;
    this.db.datos.historial.push({ fecha, usados, salio: { k, precio, id: salio.id, float: salio.float }, posibles });
    delete this.db.datos.pendiente;
    // El contrato ya se hizo: si el disco falla se avisa, pero igual se muestra lo que salió
    try { this.db.guardar(); } catch (e) { console.error('No pude guardar el historial:', e.message); }
    return salio;
  }

  /** Resuelve un contrato que quedó sin confirmar. Devuelve la skin que salió, si se pudo saber */
  revisarPendiente() {
    const p = this.db.datos.pendiente, inv = this.steam.inventario;
    if (!p || !this.steam.conectado || !inv.length) return null;
    const usadas = new Set(p.usados.map((u) => u.id)), vencido = Date.now() - p.fecha > ESPERA_PENDIENTE;
    if (inv.some((i) => usadas.has(i.id))) {
      // Un contrato gasta las 10 o ninguna: si queda alguna, no se hizo
      if (vencido) { delete this.db.datos.pendiente; this.db.guardar(); console.log('El contrato sin respuesta no se hizo: las skins siguen en tu inventario.'); }
      return null;
    }
    const ultima = p.usados.reduce((m, u) => (BigInt(u.id) > m ? BigInt(u.id) : m), 0n); // las nuevas tienen un ID mayor
    const nueva = inv.find((i) => {
      if (i.paint_wear === undefined || BigInt(i.id) <= ultima) return false;
      const d = this.catalogo.describir(i), clave = nombreMercado(d.nombre, d.st, desgaste(d.float));
      return p.posibles.some((x) => x.clave === clave && Math.abs(x.float - d.float) < TOLERANCIA_FLOAT);
    });
    return nueva || vencido ? this.#registrar(nueva) : null;
  }

  // ---- Historial ----

  /** Desde cuándo se puede vender lo que salió. La fecha se guarda para seguir viéndola con CS2 abierto o sin conexión */
  guardarEsperas(porId) {
    let cambio = false;
    for (const { salio } of this.db.datos.historial) {
      const t = porId.get(salio.id)?.tradable_after?.getTime();
      if (t && salio.libera !== t) { salio.libera = t; cambio = true; }
    }
    if (cambio) this.db.guardar();
  }

  #estadoVenta(salio, porId) {
    if (salio.vendido || !salio.id) return {};
    const i = porId.get(salio.id);
    if (!i) return porId.size || !salio.libera ? {} : { libera: salio.libera }; // con el inventario cargado, si no está es que ya no la tenés
    if (this.inventario.bloqueadas.has(i.id)) return { enVenta: true };
    return { libera: i.tradable_after ? i.tradable_after.getTime() : 1 }; // 1 = sin espera
  }

  /** Los contratos viejos no guardaron qué podía salir, pero se deduce: del float del resultado sale el promedio exacto
   * de las 10, y con eso el float de cada alternativa. Los precios son los de hoy para todas, así la comparación es pareja */
  #reconstruir(h) {
    const salio = this.catalogo.porNombre(leerClave(h.salio.k).nombre), usados = h.usados.map((u) => ({ ...leerClave(u.k) })), porClave = new Map();
    if (!salio || h.salio.float === undefined || !usados.length) return null;
    const media = (h.salio.float - salio.min) / (salio.max - salio.min);
    for (const u of usados) {
      const skin = this.catalogo.porNombre(u.nombre), salen = skin ? this.catalogo.salidas(skin.col, skin.rareza) : [];
      if (!salen.length) return null;
      for (const s of salen) {
        const float = s.min + media * (s.max - s.min), clave = nombreMercado(s.nombre, u.st, desgaste(float));
        const fila = porClave.get(clave) || { clave, p: 0, float, v: this.db.datos.mercado[clave]?.v ?? null };
        fila.p += 1 / usados.length / salen.length;
        porClave.set(clave, fila);
      }
    }
    return [...porClave.values()];
  }

  /** El historial como lo muestra la página */
  ver(porId) {
    return this.db.datos.historial.map((h) => {
      const { nombre, st, w } = leerClave(h.salio.k), skin = this.catalogo.porNombre(nombre), posibles = h.posibles || this.#reconstruir(h);
      return { fecha: h.fecha, usados: h.usados, reconstruido: !h.posibles, clave: h.salio.float === undefined ? null : nombreMercado(nombre, st, w),
        posibles: posibles?.map((x) => ({ ...x, img: this.catalogo.delMercado(x.clave)?.img || '' })),
        salio: { ...h.salio, img: skin?.img || '', color: skin?.color || '', col: skin?.col || '', libera: undefined, ...this.#estadoVenta(h.salio, porId) } };
    });
  }

  /** Precio estimado de venta de un solo contrato */
  ponerVenta({ fecha, v }) {
    const h = this.db.datos.historial.find((x) => x.fecha === fecha);
    if (!h || !(Number.isFinite(v) && v >= 0)) throw new Error('Precio inválido.');
    if (h.salio.vendido) throw new Error('Ya tiene el precio real de venta.');
    h.salio.precio = v;
    this.db.guardar();
  }

  /** Precio a mano de una skin. Completa lo que faltaba en el historial, sin cambiar lo ya anotado */
  ponerPrecio({ k, v }) {
    if (typeof k !== 'string' || k.length > 200 || k === '__proto__' || !(Number.isFinite(v) && v >= 0)) throw new Error('Precio inválido.');
    this.db.datos.precios[k] = v;
    for (const h of this.db.datos.historial) for (const x of [...h.usados, h.salio]) if (x.k === k && x.precio === null) x.precio = v;
    this.db.guardar();
  }

  /** Para abrir en Excel en español: separado por punto y coma, con coma decimal */
  csv() {
    const n = (v) => (v == null ? '' : v.toFixed(2).replace('.', ',')), t = (s) => `"${String(s).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`; // Excel ejecuta como fórmula lo que empieza con esos signos
    const filas = this.db.datos.historial.map((h) => {
      const { nombre, st, w } = leerClave(h.salio.k), costo = h.usados.some((u) => u.precio === null) ? null : h.usados.reduce((s, u) => s + u.precio, 0);
      const recibido = h.salio.vendido?.neto ?? (h.salio.precio === null ? null : netoSteam(h.salio.precio));
      return [t(new Date(h.fecha).toLocaleString('es-AR')), t((st ? 'StatTrak ' : '') + nombre), w, h.salio.float?.toFixed(6).replace('.', ',') ?? '', t(this.catalogo.porNombre(nombre)?.col || ''),
        n(costo), n(h.salio.precio), n(recibido), n(costo === null || recibido === null ? null : recibido - costo), h.salio.vendido ? 'sí' : 'no'].join(';');
    });
    return `\uFEFF${['Fecha;Salió;Desgaste;Float;Colección;Costo;Precio;Recibido;Resultado;Vendida', ...filas].join('\r\n')}`;
  }

  // ---- Diagnóstico ----

  /** Cada contrato fallido queda en fallos.json con todo lo necesario para saber por qué */
  async #anotarFallo(error, ids, mensajesDeSteam) {
    try {
      const lista = Array.isArray(ids) ? ids.slice(0, TAMANO).map(String) : [];
      const skins = lista.map((id) => {
        const i = this.steam.inventario.find((x) => x.id === id);
        if (!i) return { id, problema: 'no está en el inventario de CS2' };
        const { attribute, account_id, ...resto } = i, { nombre, col } = this.catalogo.describir(i);
        return { nombre, coleccion: col, ...resto, atributos: Object.fromEntries((attribute || []).map((a) => [a.def_index, a.value_bytes ? Buffer.from(a.value_bytes).toString('hex') : a.value])) };
      });
      this.fallos.datos.push({ fecha: new Date().toLocaleString('es-AR'), error, conectado: this.steam.conectado, itemsEnInventario: this.steam.inventario.length,
        mensajesDeSteam, skins, segunSteam: await this.#segunSteam(lista) });
      this.fallos.guardar();
      console.log('Detalle guardado en fallos.json');
    } catch (e) { console.error('No pude guardar el fallo:', e.message); }
  }

  async #segunSteam(ids) {
    if (!this.steam.web.lista) return 'sin sesión web';
    const res = {};
    for (const contexto of [2, 16]) {
      try {
        const items = await this.steam.web.inventario(contexto);
        res[`contexto ${contexto}`] = { leidos: items.length };
        for (const { id, tradable, marketable, avisos } of items) if (ids.includes(id)) res[id] = { contexto, tradable, marketable, avisos };
      } catch (e) { res[`contexto ${contexto}`] = `error: ${e.message}`; }
    }
    return res;
  }
}
