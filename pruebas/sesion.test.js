import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardarSesion, leerSesion } from '../src/steam/sesion.js';

const TOKEN = `inventado.${'aB3_-'.repeat(90)}.fin`;

test('la sesión vuelve igual, y la de versiones viejas se cifra sola', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs2-sesion-')), ruta = path.join(dir, 'sesion.json'), enDisco = () => fs.readFileSync(ruta, 'utf8');
  t.after(() => fs.rmSync(dir, { recursive: true }));
  assert.equal(leerSesion(ruta), null);
  fs.writeFileSync(ruta, JSON.stringify({ token: TOKEN }));
  assert.equal(leerSesion(ruta), TOKEN);
  if (process.platform === 'win32') assert.ok(!enDisco().includes(TOKEN), 'en Windows no queda a la vista');
  assert.equal(leerSesion(ruta), TOKEN);
  guardarSesion(ruta, `${TOKEN}2`);
  assert.equal(leerSesion(ruta), `${TOKEN}2`);
});
test('una sesión dañada o de otra PC pide entrar de nuevo', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs2-sesion-')), ruta = path.join(dir, 'sesion.json');
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const x of ['roto', 'null', '{}', '{"token":5}', JSON.stringify({ protegido: 'AAAA' })]) { fs.writeFileSync(ruta, x); assert.equal(leerSesion(ruta), null, x); }
});
