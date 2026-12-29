// Vocabulario de CS2: desgastes, rarezas y nombres del mercado.
// Todo lo de esta carpeta es puro (sin red, disco ni DOM) y lo usan tanto Node como el navegador.

/** Desgaste -> [float mínimo incluido, float máximo excluido] */
export const RANGOS = { FN: [0, 0.07], MW: [0.07, 0.15], FT: [0.15, 0.38], WW: [0.38, 0.45], BS: [0.45, 1] };
export const DESGASTES = Object.keys(RANGOS);
/** Floats en los que una skin pasa al desgaste siguiente */
export const CORTES = [0.07, 0.15, 0.38, 0.45];
export const LARGO = { FN: 'Factory New', MW: 'Minimal Wear', FT: 'Field-Tested', WW: 'Well-Worn', BS: 'Battle-Scarred' };

export const RAREZAS = ['', 'Consumer Grade', 'Industrial Grade', 'Mil-Spec', 'Restricted', 'Classified', 'Covert'];
export const COLOR_RAREZA = ['', '#b0c3d9', '#5e98d9', '#4b69ff', '#8847ff', '#d32ce6', '#eb4b4b'];

export const desgaste = (f) => (f < 0.07 ? 'FN' : f < 0.15 ? 'MW' : f < 0.38 ? 'FT' : f < 0.45 ? 'WW' : 'BS');

/** ('AK-47 | Redline', true, 'FT') -> 'StatTrak™ AK-47 | Redline (Field-Tested)' */
export const nombreMercado = (nombre, st, w) => `${st ? 'StatTrak™ ' : ''}${nombre} (${LARGO[w]})`;

/** Inversa de nombreMercado. Sin desgaste (cajas, stickers) devuelve w = '' */
export function leerNombreMercado(texto) {
  const w = DESGASTES.find((k) => texto.endsWith(` (${LARGO[k]})`)) || '';
  const conPrefijo = w ? texto.slice(0, -LARGO[w].length - 3) : texto;
  return { nombre: conPrefijo.replace('StatTrak™ ', '').replace('Souvenir ', ''), conPrefijo, st: conPrefijo.includes('StatTrak™ '), w };
}

/** Clave con la que se guardan precios e historial: 'AK-47 | Redline StatTrak|FT' */
export const clavePrecio = (i) => `${i.nombre}${i.st ? ' StatTrak' : ''}|${desgaste(i.float)}`;

export function leerClave(k) {
  const partes = k.split('|'), w = partes.pop(), nombre = partes.join('|');
  return { nombre: nombre.replace(' StatTrak', ''), st: nombre.endsWith(' StatTrak'), w };
}

/** Las 10 skins de un contrato tienen que compartir esta clave: misma rareza y mismo tipo */
export const claveGrupo = (i) => `${i.rareza}${i.st ? '-st' : ''}`;
export const nombreGrupo = (k) => RAREZAS[parseInt(k, 10)] + (k.endsWith('-st') ? ' StatTrak' : '');
