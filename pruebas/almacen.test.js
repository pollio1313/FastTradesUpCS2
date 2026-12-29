import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ArchivoJSON } from '../src/almacen.js';

function carpeta(t) {
  t.mock.method(console, 'error', () => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs2-almacen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'datos.json');
}

test('un archivo dañado se aparta y se recupera la última copia', (t) => {
  const ruta = carpeta(t), a = new ArchivoJSON(ruta, () => ({ n: 0 }), { copias: true });
  a.datos.n = 1; a.guardar(); a.copiado = null; a.datos.n = 2; a.guardar(); // la copia del día guarda n = 1
  fs.writeFileSync(ruta, '{"n": 3, cort');
  assert.equal(new ArchivoJSON(ruta, () => ({ n: 0 }), { copias: true }).datos.n, 1);
  assert.ok(fs.readdirSync(path.dirname(ruta)).some((f) => f.includes('.roto-')));
});

test('conserva solo las últimas 7 copias', (t) => {
  const ruta = carpeta(t), copias = path.join(path.dirname(ruta), 'respaldos');
  fs.mkdirSync(copias); for (let d = 10; d < 20; d++) fs.writeFileSync(path.join(copias, `datos-2020-01-${d}.json`), '{}');
  fs.writeFileSync(path.join(copias, 'datos-importante.json'), '{}');
  fs.writeFileSync(ruta, '{}'); new ArchivoJSON(ruta, () => ({}), { copias: true }).guardar();
  const quedan = fs.readdirSync(copias);
  assert.equal(quedan.length, 8); assert.ok(quedan.includes('datos-importante.json')); assert.ok(!quedan.includes('datos-2020-01-10.json'));
});

test('si la escritura falla, el archivo anterior queda entero', (t) => {
  const ruta = carpeta(t), a = new ArchivoJSON(ruta, () => ({ n: 1 })); a.guardar();
  a.datos.yo = a.datos; // no se puede convertir a JSON
  assert.throws(() => a.guardar());
  assert.deepEqual(JSON.parse(fs.readFileSync(ruta, 'utf8')), { n: 1 });
});
