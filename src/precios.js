// Precios de todas las skins en un solo pedido, para buscar contratos nuevos. De a una, Steam tardaría horas.
// Son promedios de ventas en Steam que publica CSGO Trader. El pedido no lleva ningún dato tuyo.
import fs from 'node:fs';
import path from 'node:path';
import { HORA } from './config.js';

const URL_PRECIOS = 'https://prices.csgotrader.app/latest/steam.json';
const DESGASTADA = / \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/, MINIMO = 5000;

/** nombre -> [para comprar, para vender]. Si el promedio del día y el de la semana difieren, toma el que menos conviene */
export function resumirPrecios(crudo) {
  const res = {};
  for (const [nombre, p] of Object.entries(crudo || {})) {
    if (!DESGASTADA.test(nombre) || /^(★|Souvenir)/.test(nombre)) continue;
    const v = [p?.last_24h, p?.last_7d].filter((x) => Number.isFinite(x) && x > 0);
    if (v.length) res[nombre] = [Math.max(...v), Math.min(...v)]; // sin ventas en la semana, no hay precio confiable
  }
  return res;
}

export class PreciosGenerales {
  #datos = null;
  #pedido = null;
  /** @param {string} dir  @param {number} minimo  con menos precios que esto se da por rota la respuesta */
  constructor(dir, { minimo = MINIMO, pedir = fetch } = {}) {
    Object.assign(this, { copia: path.join(dir, 'cache', 'precios.json'), minimo, pedir });
    try { this.#datos = JSON.parse(fs.readFileSync(this.copia, 'utf8')); } catch { /* todavía no hay */ }
  }

  /** @returns {Promise<{fecha: number, precios: Record<string, [number, number]>, aviso: string}>} */
  async ver() {
    let aviso = '';
    if (!this.#datos || Date.now() - this.#datos.bajado > 6 * HORA) {
      this.#pedido ??= this.#bajar().finally(() => { this.#pedido = null; });
      try { await this.#pedido; } catch (e) {
        if (!this.#datos) throw new Error(`No pude bajar los precios del mercado (${e.message}). Revisá la conexión y probá de nuevo.`);
        aviso = 'No pude renovar los precios: uso los últimos guardados.';
      }
    }
    return { fecha: this.#datos.fecha, precios: this.#datos.precios, aviso };
  }

  async #bajar() {
    const r = await this.pedir(URL_PRECIOS, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`código ${r.status}`);
    const precios = resumirPrecios(await r.json());
    if (Object.keys(precios).length < this.minimo) throw new Error('la respuesta vino incompleta');
    this.#datos = { bajado: Date.now(), fecha: Date.parse(r.headers.get('last-modified')) || Date.now(), precios };
    try { fs.mkdirSync(path.dirname(this.copia), { recursive: true }); fs.writeFileSync(this.copia, JSON.stringify(this.#datos)); } catch (e) { console.error('No pude guardar los precios:', e.message); }
  }
}
