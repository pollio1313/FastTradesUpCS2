// Historial del mercado de Steam: a cuánto se vendió lo que salió de los contratos y a cuánto se compró todo lo demás.
import { conComision } from '../public/nucleo/dinero.js';
import { DIA, MINUTO, esperar } from './config.js';

const POR_PAGINA = 50, DOLAR = '2001'; // 2001 = dólares en la numeración del mercado
const VENTA = 3, COMPRA = 4;

export class HistorialDeMercado {
  #leyendo = false;
  #ultimaVenta = 0;

  /** @param {{steam, db: import('./almacen.js').ArchivoJSON, archivo: import('./almacen.js').ArchivoJSON, pausa?: number}} o */
  constructor({ steam, db, archivo, pausa = 1000 }) { Object.assign(this, { steam, db, archivo, pausa }); }

  /** Recorre del más nuevo al más viejo hasta `limite`; devuelve si llegó */
  async #recorrer(limite, paginas, ver, avance = () => {}) {
    const pedir = async (n) => {
      for (let intento = 1; ; intento++) {
        try { return await this.steam.web.historial(n, POR_PAGINA); } catch (e) {
          if (intento === 4) throw e;
          await esperar(intento * 10 * this.pausa); // Steam a veces frena: espera y repite
        }
      }
    };
    let ultima = Infinity;
    for (let n = 0; n < paginas; n++) {
      const { lista, total } = await pedir(n * POR_PAGINA);
      if (!lista.length) {
        if (n * POR_PAGINA < total) throw new Error(`Steam devolvió vacía la posición ${n * POR_PAGINA} de ${total}`);
        return true;
      }
      if (Number(lista[0].time_event) > ultima) throw new Error('las páginas del historial vienen desordenadas');
      lista.forEach(ver);
      avance(n + 1, Math.ceil(total / POR_PAGINA));
      ultima = Number(lista[lista.length - 1].time_event);
      if ((n + 1) * POR_PAGINA >= total || ultima < limite) return true;
      await esperar(this.pausa);
    }
    return false;
  }

  /** Carga el precio real de venta de lo que salió de los contratos */
  async buscarVentas({ renovarSesion = false } = {}) {
    if (!this.steam.web.lista || this.#leyendo || Date.now() - this.#ultimaVenta < MINUTO) return;
    const db = this.db.datos;
    const pendientes = new Map(db.historial.filter((h) => h.salio.id && !h.salio.vendido).map((h) => [h.salio.id, h]));
    if (!pendientes.size) return;
    this.#leyendo = true; this.#ultimaVenta = Date.now();
    let nuevas = 0;
    try {
      // Alcanza con mirar desde el contrato pendiente más viejo, o desde la última búsqueda completa (con un día de margen)
      const limite = Math.max(Math.min(...[...pendientes.values()].map((h) => h.fecha)), (db.ventasHasta || 0) - DIA), inicio = Date.now();
      const completa = await this.#recorrer(limite, 60, (e) => {
        const h = e.event_type === VENTA && Number(e.listing?.asset?.appid) === 730 && pendientes.get(String(e.listing.asset.id));
        const c = Number(e.purchase?.received_amount);
        if (!h || h.salio.vendido || !(c > 0)) return;
        if (String(e.purchase.received_currencyid) !== DOLAR) { console.error('Venta en otra moneda, no la cargo:', h.salio.k); return; }
        h.salio.vendido = { neto: c / 100, fecha: Number(e.time_event) };
        h.salio.precio = conComision(c) / 100;
        nuevas++;
      });
      if (completa) db.ventasHasta = inicio;
    } catch (e) {
      console.error('No pude actualizar las ventas:', e.message);
      if (renovarSesion) this.steam.web.renovar();
    } finally {
      this.#leyendo = false;
      this.db.guardar(); // aunque se corte a mitad, lo hallado sirve
      if (nuevas) console.log('Ventas encontradas:', nuevas);
    }
  }

  /** Lee todas las compras y ventas nuevas; devuelve si llegó hasta la última lectura completa */
  async buscarCompras(avance) {
    while (this.#leyendo) await esperar(500); // las dos búsquedas leen el mismo historial: de a una
    this.#leyendo = true;
    const m = this.archivo.datos;
    try {
      const inicio = Date.now();
      const completa = await this.#recorrer(m.hasta - DIA, 1000, (e) => {
        const p = e.purchase, asset = e.listing?.asset, nombre = e.description?.market_hash_name;
        if (Number(asset?.appid) !== 730 || !nombre || !p) return;
        const clave = `${e.listing.listingid}|${e.time_event}`, fecha = Number(e.time_event);
        if (e.event_type === VENTA) m.ventas[clave] = { nombre, fecha, id: String(asset.id) };
        const total = Number(p.paid_amount) + Number(p.paid_fee || 0);
        // precio null = se compró en otra moneda
        if (e.event_type === COMPRA && total > 0) m.compras[clave] = { nombre, fecha, precio: String(p.currencyid) === DOLAR ? total / 100 : null };
      }, avance);
      if (completa) m.hasta = inicio;
      return completa;
    } finally { this.#leyendo = false; this.archivo.guardar(0); }
  }
}

export const mercadoVacio = () => ({ v: 2, compras: {}, ventas: {}, hasta: 0, enlaces: {} });

/** Completa archivos de versiones anteriores. La primera daba por terminada la lectura en la página 1: se relee todo */
export function migrarMercado(m, db) {
  m.enlaces ??= {};
  if (m.v !== 2) { m.v = 2; m.hasta = 0; db.ventasHasta = 0; }
}
