// De punta a punta: servidor, contratos y datos en disco, con Steam simulado
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { crearApp } from '../src/app.js';
import { Catalogo } from '../src/catalogo.js';
import { ConexionDemo } from '../src/demo.js';
import { claveGrupo } from '../public/nucleo/skins.js';
import { catalogoDePrueba } from './ayudas.js';

async function levantar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs2-prueba-')), catalogo = new Catalogo();
  catalogo.cargar(catalogoDePrueba());
  const steam = new ConexionDemo(catalogo), app = crearApp({ steam, dir, catalogo, tiempos: { pausaMercado: 0, pausaPrecios: 0, demora: 0 } });
  const puerto = await app.iniciar(0), base = `http://127.0.0.1:${puerto}`;
  t.after(() => { app.cerrar(); fs.rmSync(dir, { recursive: true, force: true }); });
  await app.inventario.actualizar();
  const enviar = async (ruta, datos, origin = base) => {
    const r = await fetch(base + ruta, { method: 'POST', headers: { origin }, body: JSON.stringify(datos) });
    return { codigo: r.status, json: r.status === 403 ? null : await r.json() };
  };
  const diez = () => Object.values(Object.groupBy(app.inventario.disponibles(), claveGrupo)).find((l) => l.length >= 10).slice(0, 10).map((i) => i.id);
  const guardado = () => JSON.parse(fs.readFileSync(path.join(dir, 'datos.json'), 'utf8'));
  return { dir, steam, app, base, puerto, enviar, diez, guardado, estado: async () => (await fetch(`${base}/api/estado`)).json() };
}
const silenciar = (t) => { t.mock.method(console, 'error', () => {}); t.mock.method(console, 'log', () => {}); };

test('contrato: gasta las 10, guarda el resultado y lo que podía salir', async (t) => {
  const a = await levantar(t), ids = a.diez(), r = await a.enviar('/api/contrato', ids);
  assert.equal(r.codigo, 200);
  const [h] = a.guardado().historial;
  assert.equal(h.salio.id, r.json.id);
  assert.deepEqual(h.usados.map((u) => u.id).sort(), [...ids].sort());
  assert.ok(Math.abs(h.posibles.reduce((s, x) => s + x.p, 0) - 1) < 1e-9);
  assert.ok(h.posibles.some((x) => Math.abs(x.float - h.salio.float) < 1e-6), 'el float previsto es el que salió');
  assert.equal(a.guardado().pendiente, undefined);
  const e = await a.estado();
  assert.ok(e.items.every((i) => !ids.includes(i.id)));
  assert.ok(e.historial[0].posibles.some((x) => x.clave === e.historial[0].clave));
});

test('contrato rechazado: no queda pendiente y se anota el detalle', async (t) => {
  silenciar(t);
  const a = await levantar(t); a.steam.falla = 'rechazado';
  const r = await a.enviar('/api/contrato', a.diez());
  assert.equal(r.codigo, 400); assert.match(r.json.error, /rechazó/);
  assert.equal(a.guardado().pendiente, undefined); assert.equal(a.guardado().historial.length, 0);
  for (let n = 0; n < 50 && !fs.existsSync(path.join(a.dir, 'fallos.json')); n++) await new Promise((ok) => { setTimeout(ok, 10); });
  const [f] = JSON.parse(fs.readFileSync(path.join(a.dir, 'fallos.json'), 'utf8'));
  assert.equal(f.skins.length, 10); assert.equal(f.mensajesDeSteam[0].tipo, 1003);
});

test('contrato hecho cuya respuesta se perdió: se reconoce por el float', async (t) => {
  const a = await levantar(t); a.steam.falla = 'se-pierde';
  const r = await a.enviar('/api/contrato', a.diez());
  assert.equal(r.codigo, 200);
  assert.equal(a.guardado().historial[0].salio.id, a.steam.inventario.at(-1).id);
});

test('contrato sin respuesta: bloquea otro hasta saber, y si no se hizo lo descarta', async (t) => {
  silenciar(t);
  const a = await levantar(t); a.steam.falla = 'sin-respuesta';
  assert.equal((await a.enviar('/api/contrato', a.diez())).codigo, 400);
  assert.ok(a.guardado().pendiente);
  a.steam.falla = null;
  assert.match((await a.enviar('/api/contrato', a.diez())).json.error, /confirmando/);
  assert.equal(a.guardado().historial.length, 0);
  a.app.db.datos.pendiente.fecha -= 3 * 60000;
  a.app.contratos.revisarPendiente();
  assert.equal(a.guardado().pendiente, undefined);
  assert.equal((await a.enviar('/api/contrato', a.diez())).codigo, 200);
});

test('contrato: rechaza pedidos mal armados sin tocar Steam', async (t) => {
  silenciar(t);
  const a = await levantar(t), ids = a.diez(), antes = a.steam.inventario.length;
  for (const malo of [null, {}, [], ids.slice(1), [...ids.slice(1), ids[1]], [...ids.slice(1), '99999999999']]) assert.equal((await a.enviar('/api/contrato', malo)).codigo, 400);
  a.app.inventario.bloqueadas = new Set(); a.steam.web.inventario = async () => [{ id: ids[0] }];
  assert.match((await a.enviar('/api/contrato', ids)).json.error, /a la venta o protegidas/);
  assert.equal(a.steam.inventario.length, antes);
});

test('seguridad: otra web no puede leer ni gastar, y no se sirven archivos privados', async (t) => {
  const a = await levantar(t);
  assert.equal((await a.enviar('/api/contrato', a.diez(), 'https://malo.example')).codigo, 403);
  const conHost = await new Promise((ok) => { http.get({ port: a.puerto, host: '127.0.0.1', path: '/api/estado', headers: { host: 'malo.example' } }, (r) => { r.resume(); ok(r.statusCode); }); });
  assert.equal(conHost, 403);
  for (const ruta of ['/..%2fdatos.json', '/%2e%2e/package.json', '/sesion.json', '/..%5csrc%5cindex.js', '/js', '/%00.js', '/%']) assert.ok([400, 404].includes((await fetch(a.base + ruta)).status), ruta);
  assert.equal((await fetch(`${a.base}/`)).status, 200);
});

test('estado: si nada cambió contesta 304', async (t) => {
  const a = await levantar(t), r = await fetch(`${a.base}/api/estado`), etag = r.headers.get('etag');
  assert.equal((await fetch(`${a.base}/api/estado`, { headers: { 'if-none-match': etag } })).status, 304);
});

test('compras: encuentra a cuánto se compró casi todo el inventario', async (t) => {
  const a = await levantar(t), { items } = await (await fetch(`${a.base}/api/inventario`)).json();
  assert.ok(items.filter((i) => i.compra).length > items.length * 0.9);
  assert.ok(items.every((i) => i.valor > 0));
});

test('precios a mano y CSV', async (t) => {
  const a = await levantar(t);
  await a.enviar('/api/contrato', a.diez());
  const { fecha } = a.guardado().historial[0];
  assert.equal((await a.enviar('/api/venta', { fecha, v: 4.5 })).codigo, 200);
  assert.equal((await a.enviar('/api/venta', { fecha, v: -1 })).codigo, 400);
  assert.equal(a.guardado().historial[0].salio.precio, 4.5);
  const csv = (await (await fetch(`${a.base}/historial.csv`)).text()).split('\r\n');
  assert.equal(csv.length, 2); assert.match(csv[1], /;4,50;3,92;/);
});

test('calculadora: consulta un precio cualquiera y rechaza nombres que no existen', async (t) => {
  const a = await levantar(t), nombre = 'Arma Alfa | Diseño 00 (Field-Tested)', r = await a.enviar('/api/consultar', { nombre });
  assert.equal(r.codigo, 200); assert.ok(r.json.v > 0);
  assert.equal(a.guardado().mercado[nombre].v, r.json.v);
  for (const malo of ['Nada | Nada (Field-Tested)', 'Arma Alfa | Diseño 00', '__proto__', null]) assert.equal((await a.enviar('/api/consultar', { nombre: malo })).codigo, 400);
});
