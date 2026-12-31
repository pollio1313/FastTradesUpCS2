// Catálogo de skins: nombres, imágenes, rangos de float y qué puede salir de cada colección.
import fs from 'node:fs';
import path from 'node:path';
import { leerNombreMercado } from '../public/nucleo/skins.js';
import { DIA, esperar } from './config.js';

const URL_SKINS = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/skins.json';
/** Las ediciones limitadas del Arsenal figuran como una colección, pero CS2 no las acepta en contratos ni salen de uno */
const SIN_CONTRATO = 'Limited Edition Item';
const NIVEL = { common: 1, uncommon: 2, rare: 3, mythical: 4, legendary: 5, ancient: 6 };

export class Catalogo {
  #porPintura = new Map(); // 'arma:pintura' -> skin
  #porNombre = new Map();
  #salidas = new Map(); // 'colección|rareza' -> skins de esa rareza

  get listo() { return this.#porNombre.size > 0; }

  cargar(lista) {
    if (!Array.isArray(lista) || !lista.length) throw new Error('el catálogo vino vacío');
    const porPintura = new Map(), porNombre = new Map(), salidas = new Map();
    for (const s of lista) {
      const skin = { nombre: s.name, img: s.image || '', color: s.rarity?.color || '', rareza: NIVEL[String(s.rarity?.id).split('_')[1]],
        min: s.min_float ?? 0, max: s.max_float ?? 1, col: s.collections?.[0]?.name || '', arma: s.weapon?.weapon_id, pintura: s.paint_index };
      porPintura.set(`${skin.arma}:${skin.pintura}`, skin);
      porNombre.set(skin.nombre, skin);
      for (const c of s.collections || []) {
        if (c.name === SIN_CONTRATO) continue;
        const k = `${c.name}|${skin.rareza}`;
        if (!salidas.has(k)) salidas.set(k, []);
        salidas.get(k).push({ nombre: skin.nombre, min: skin.min, max: skin.max, img: skin.img, color: skin.color });
      }
    }
    this.#porPintura = porPintura; this.#porNombre = porNombre; this.#salidas = salidas;
  }

  /** Usa la copia en disco al instante y la renueva una vez por día; sin internet sigue con la que haya */
  async iniciar(dir) {
    const copia = path.join(dir, 'cache', 'skins.json');
    let edad = Infinity;
    try { this.cargar(JSON.parse(fs.readFileSync(copia, 'utf8'))); edad = Date.now() - fs.statSync(copia).mtimeMs; } catch { /* todavía no hay */ }
    while (edad > DIA) {
      try {
        const r = await fetch(URL_SKINS, { signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const texto = await r.text();
        this.cargar(JSON.parse(texto));
        fs.mkdirSync(path.dirname(copia), { recursive: true });
        fs.writeFileSync(copia, texto);
        return;
      } catch (e) {
        console.error(`No pude bajar el catálogo de skins (${e.message}).${this.listo ? ' Sigo con la copia guardada.' : ' Reintento en 30 segundos.'}`);
        if (this.listo) return;
        await esperar(30000);
      }
    }
  }

  porNombre(nombre) { return this.#porNombre.get(nombre); }
  /** Acepta el nombre del mercado, con StatTrak, Souvenir y desgaste */
  delMercado(texto) { return this.#porNombre.get(leerNombreMercado(String(texto)).nombre); }
  /** Lo que puede salir al gastar una skin de esa colección y rareza */
  salidas(col, rareza) { return this.#salidas.get(`${col}|${rareza + 1}`) || []; }
  todas() { return [...this.#porNombre.values()]; }
  /** Las que participan en contratos: se gastan o pueden salir */
  deColecciones() {
    return this.todas().filter((s) => s.col && s.col !== SIN_CONTRATO && s.rareza && s.max > s.min).map(({ nombre, img, color, rareza, min, max, col }) => ({ nombre, img, color, rareza, min, max, col }));
  }

  /** Item como lo manda CS2 -> item como lo usa el resto del programa */
  describir(i) {
    const s = this.#porPintura.get(`${i.def_index}:${i.paint_index}`);
    return { id: i.id, rareza: i.rarity, st: i.kill_eater_value !== undefined, float: i.paint_wear,
      nombre: s?.nombre || `arma ${i.def_index} / skin ${i.paint_index}`, img: s?.img || '', min: s?.min ?? 0, max: s?.max ?? 1, col: s?.col || '' };
  }
}
