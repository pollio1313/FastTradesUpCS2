// Pedidos a la web de Steam. Es lo único que conoce sus direcciones y el formato de sus respuestas.
const COMUNIDAD = 'https://steamcommunity.com';
export const imagenSteam = (icono) => (icono ? `https://community.fastly.steamstatic.com/economy/image/${icono}` : '');

export class LimiteDeSteam extends Error {}

export class SteamWeb {
  #cookies = null;
  #steamId = null;
  /** @param {() => void} renovar  pide una sesión web nueva */
  constructor(renovar) { this.renovar = renovar; }

  get lista() { return this.#cookies !== null; }
  abrir(steamId, cookies) { this.#steamId = steamId; this.#cookies = cookies.map((c) => c.split(';')[0]).join('; '); }
  cerrar() { this.#cookies = null; }

  #pedir(ruta, cabeceras = {}) {
    if (!this.lista) throw new Error('Todavía no hay sesión web. Probá en unos segundos.');
    return fetch(COMUNIDAD + ruta, { headers: { Cookie: this.#cookies, ...cabeceras }, signal: AbortSignal.timeout(15000) });
  }

  async #accion(consulta, parametros) {
    const r = await this.#pedir(`/market/actions?q=${consulta}&qp=${encodeURIComponent(JSON.stringify(parametros))}`, { 'x-valve-request-type': 'queryAction' });
    const texto = await r.text();
    try { return { codigo: r.status, json: JSON.parse(texto) }; } catch { return { codigo: r.status, json: null }; }
  }

  /** Contexto 2 = inventario normal, 16 = publicadas en el mercado o protegidas por intercambio */
  async inventario(contexto) {
    const items = [];
    let desde = '';
    do {
      const r = await this.#pedir(`/inventory/${this.#steamId}/730/${contexto}?l=english&count=1000${desde}`);
      if (!r.ok) throw new Error(`Steam no devolvió el inventario (código ${r.status}).`);
      const j = await r.json(), descripciones = new Map((j?.descriptions || []).map((d) => [`${d.classid}_${d.instanceid}`, d]));
      for (const a of j?.assets || []) {
        const d = descripciones.get(`${a.classid}_${a.instanceid}`);
        items.push({ id: a.assetid, cantidad: Number(a.amount) || 1, contexto, nombre: d?.market_hash_name, tradable: d?.tradable, marketable: d?.marketable,
          img: imagenSteam(d?.icon_url), avisos: (d?.owner_descriptions || []).map((x) => x.value).filter((x) => x?.trim()) });
      }
      desde = j?.more_items ? `&start_assetid=${j.last_assetid}` : '';
    } while (desde);
    return items;
  }

  async ordenes() {
    const buscar = (o) => {
      if (!o || typeof o !== 'object') return null;
      if (Array.isArray(o.rgItems)) return o.rgItems;
      if (Array.isArray(o.rgBuyOrders)) return o.rgBuyOrders;
      for (const v of Object.values(o)) { const x = buscar(v); if (x) return x; }
      return null;
    };
    const { codigo, json } = await this.#accion('QueryMyBuyOrders', [0, 50, true]), lista = buscar(json);
    if (!lista) { this.renovar(); throw new Error(`Steam no devolvió tus órdenes (código ${codigo}). Probá de nuevo en unos segundos.`); }
    return lista.map((x) => ({ ...(x.order || x), icono: x.description?.icon_url })).filter((o) => Number(o.appid) === 730)
      .map((o) => ({ nombre: String(o.hash_name), cantidad: Number(o.quantity), resta: Number(o.quantity_remaining),
        precio: Number(o.price) / 100, dolares: Number(o.wallet_currency) === 1, img: imagenSteam(o.icono) }));
  }

  /** `desde` tiene que ser múltiplo de `cantidad`, como lo pide la web de Steam: si no, no devuelve nada */
  async historial(desde, cantidad) {
    const { codigo, json } = await this.#accion('QueryMyHistory', [desde, cantidad]);
    if (!json) throw new Error(`respuesta inesperada de Steam (código ${codigo})`);
    const { rgItems: lista, eResult, cTotal } = json.data || json;
    if (eResult !== 1) throw new Error(`Steam rechazó el pedido del historial (resultado ${eResult}, posición ${desde})`);
    if (!Array.isArray(lista)) throw new Error(`Steam no devolvió el historial (código ${codigo})`);
    return { lista, total: Number(cTotal) || 0 };
  }

  /** @returns {Promise<{v: number|null, mediana: number|null, vol: number}|undefined>} undefined = no se pudo saber */
  async precio(nombre) {
    const r = await fetch(`${COMUNIDAD}/market/priceoverview/?appid=730&currency=1&market_hash_name=${encodeURIComponent(nombre)}`, { signal: AbortSignal.timeout(15000) });
    if (r.status === 429) throw new LimiteDeSteam('Steam limitó las consultas de precios. Esperá unos minutos y volvé a actualizar: sigue desde donde quedó.');
    if (!r.ok && r.status !== 500) return undefined; // queda el precio anterior, si había
    const j = r.ok ? await r.json() : null; // 500 = Steam no tiene precio para ese nombre
    const numero = (t) => (t ? Number(t.replace(/[^0-9.]/g, '')) : null);
    return { v: numero(j?.lowest_price || j?.median_price), mediana: numero(j?.median_price), vol: numero(j?.volume) ?? 0 };
  }
}
