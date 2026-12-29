import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO = process.argv.includes('--demo');
export const PUERTO = Number(process.env.PUERTO) || (DEMO ? 3001 : 3000);
/** Donde viven datos.json, mercado.json y sesion.json */
export const DIR_DATOS = path.resolve(process.env.DIR_DATOS || RAIZ);

export const SEGUNDO = 1000, MINUTO = 60 * SEGUNDO, HORA = 60 * MINUTO, DIA = 24 * HORA;
export const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
