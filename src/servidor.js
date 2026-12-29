// Servidor local. Solo escucha en esta máquina y solo le contesta a su propia página: una web cualquiera
// abierta en el mismo navegador no puede leer tus datos ni gastar tus skins.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RAIZ } from './config.js';

const PUBLICO = path.join(RAIZ, 'public'), MAXIMO = 4096;
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const CABECERAS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://*.steamstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache', 'Cross-Origin-Resource-Policy': 'same-origin',
};

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let cuerpo = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { cuerpo += d; if (cuerpo.length > MAXIMO) { reject(new Error('Pedido demasiado grande.')); req.pause(); } });
    req.on('end', () => { try { resolve(JSON.parse(cuerpo)); } catch { reject(new Error('Pedido inválido.')); } });
    req.on('error', reject);
  });
}

/** Contesta con ETag: si nada cambió desde el último pedido, el navegador recibe un 304 sin datos */
function contestar(req, res, cuerpo, tipo, extra = {}) {
  const etag = `"${createHash('sha1').update(cuerpo).digest('base64url')}"`;
  const cabeceras = { ...CABECERAS, ...extra, ETag: etag };
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, cabeceras).end();
  res.writeHead(200, { ...cabeceras, 'Content-Type': `${tipo}; charset=utf-8` }).end(cuerpo);
}

function archivo(req, res, ruta) {
  const completa = path.join(PUBLICO, path.normalize(ruta === '/' ? 'index.html' : ruta)), tipo = TIPOS[path.extname(completa)];
  if (!completa.startsWith(PUBLICO + path.sep) || !tipo || !fs.existsSync(completa)) return res.writeHead(404, CABECERAS).end('No existe.');
  contestar(req, res, fs.readFileSync(completa), tipo);
}

/** @param {{leer: Record<string, () => any>, cambiar: Record<string, (datos: any) => any>, descargas: Record<string, () => string>}} rutas
 * Un error en una ruta vuelve como { error } con código 400, para mostrarlo en la página */
export function crearServidor(rutas) {
  const servidor = http.createServer(async (req, res) => {
    const puerto = servidor.address()?.port, json = (codigo, o) => res.writeHead(codigo, { ...CABECERAS, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(o));
    if (![`127.0.0.1:${puerto}`, `localhost:${puerto}`].includes(req.headers.host)) return res.writeHead(403).end();
    try {
      let ruta;
      try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return json(400, { error: 'Dirección inválida.' }); }
      if (req.method === 'GET') {
        if (Object.hasOwn(rutas.leer, ruta)) return contestar(req, res, JSON.stringify(await rutas.leer[ruta]()), 'application/json');
        if (Object.hasOwn(rutas.descargas, ruta)) return contestar(req, res, rutas.descargas[ruta](), 'text/csv', { 'Content-Disposition': `attachment; filename="${path.basename(ruta)}"` });
        return archivo(req, res, ruta);
      }
      if (req.method !== 'POST' || !Object.hasOwn(rutas.cambiar, ruta)) return json(404, { error: 'No existe.' });
      if (req.headers.origin !== `http://${req.headers.host}`) return res.writeHead(403).end();
      json(200, await rutas.cambiar[ruta](await leerCuerpo(req)) ?? { ok: true });
    } catch (e) { if (!res.headersSent) json(400, { error: e.message }); }
  });
  return servidor;
}
