// Datos sintéticos y reproducibles para las pruebas
import { DESGASTES, nombreMercado } from '../public/nucleo/skins.js';

/** Generador pseudoaleatorio con semilla (mulberry32) */
export function azar(semilla) {
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Un grupo de skins con colecciones, rangos de float y precios al azar */
export function escenario(semilla, cantidad, colecciones = 3) {
  const r = azar(semilla), salidas = {}, mercado = {}, items = [];
  for (let c = 0; c < colecciones; c++) {
    const lista = [];
    for (let s = 0; s < 1 + Math.floor(r() * 3); s++) {
      const min = r() < 0.5 ? 0 : r() * 0.1, max = 0.5 + r() * 0.5, nombre = `Salida ${c}-${s}`;
      lista.push({ nombre, min, max, img: '', color: '' });
      let precio = 2 + r() * 15;
      for (const w of DESGASTES) { mercado[nombreMercado(nombre, false, w)] = Math.round(precio * 100) / 100; precio *= 0.4 + r() * 0.5; }
    }
    salidas[`Col ${c}|3`] = lista;
  }
  for (let n = 0; n < cantidad; n++) {
    const compra = Math.round((0.2 + r()) * 100) / 100;
    items.push({ id: String(n), nombre: `Skin ${n}`, rareza: 3, st: false, float: r() * 0.7, min: 0, max: 0.7 + r() * 0.3, col: `Col ${Math.floor(r() * colecciones)}`, compra, hoy: compra });
  }
  return { items, salidas, mercado };
}

/** Catálogo chico con el formato del real: tres colecciones de Mil-Spec, Restricted y Classified */
export function catalogoDePrueba() {
  const NIVELES = ['rare', 'mythical', 'legendary'], lista = [];
  ['Alfa', 'Beta', 'Gama'].forEach((c, a) => NIVELES.forEach((n, b) => {
    for (let k = 0; k < 4 - b; k++) lista.push({ name: `Arma ${c} | Diseño ${b}${k}`, weapon: { weapon_id: a + 1 }, paint_index: String(b * 10 + k), min_float: 0, max_float: k % 2 ? 0.8 : 1,
      image: '', rarity: { id: `rarity_${n}_weapon`, color: '#888' }, collections: [{ name: `The ${c} Collection` }] });
  }));
  return lista;
}
