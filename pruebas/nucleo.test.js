import test from 'node:test';
import assert from 'node:assert/strict';
import { clavePrecio, desgaste, leerClave, leerNombreMercado, nombreMercado } from '../public/nucleo/skins.js';
import { conComision, crearNeto, netoSteam } from '../public/nucleo/dinero.js';
import { crearContexto, evaluar } from '../public/nucleo/contrato.js';
import { buscarMejor, planificar } from '../public/nucleo/optimizador.js';
import { armarMezcla } from '../public/nucleo/recetas.js';
import { medirSuerte, normalAcumulada } from '../public/nucleo/suerte.js';
import { escenario } from './ayudas.js';

const cerca = (a, b, margen = 1e-9) => assert.ok(Math.abs(a - b) <= margen, `${a} no es ${b}`);

test('desgastes: el corte pertenece al desgaste siguiente', () => {
  assert.deepEqual([0, 0.0699, 0.07, 0.15, 0.38, 0.45, 1].map(desgaste), ['FN', 'FN', 'MW', 'FT', 'WW', 'BS', 'BS']);
});

test('nombres: ida y vuelta entre el mercado y las claves guardadas', () => {
  const n = nombreMercado('AK-47 | Redline', true, 'FT');
  assert.equal(n, 'StatTrak™ AK-47 | Redline (Field-Tested)');
  assert.deepEqual(leerNombreMercado(n), { nombre: 'AK-47 | Redline', conPrefijo: 'StatTrak™ AK-47 | Redline', st: true, w: 'FT' });
  assert.equal(leerNombreMercado('Fracture Case').w, '');
  assert.deepEqual(leerClave(clavePrecio({ nombre: 'AK-47 | Redline', st: true, float: 0.2 })), { nombre: 'AK-47 | Redline', st: true, w: 'FT' });
});

test('comisión de Steam: mínimo de un centavo por parte', () => {
  assert.deepEqual([0.03, 0.07, 0.1, 0.5, 1.15, 115].map(netoSteam), [0.01, 0.05, 0.08, 0.44, 1, 100]);
  for (let c = 1; c < 5000; c++) assert.equal(netoSteam(conComision(c) / 100), c / 100); // inversa exacta
  assert.equal(netoSteam(0.02), 0);
  cerca(crearNeto({ tipo: 'custom', porcentaje: 2 })(10), 9.8);
});

test('evaluar: valores calculados a mano', () => {
  const salidas = { 'A|3': [{ nombre: 'X', min: 0, max: 1 }], 'B|3': [{ nombre: 'Y', min: 0, max: 0.5 }, { nombre: 'Z', min: 0, max: 1 }] };
  const mercado = { 'X (Field-Tested)': 11.5, 'Y (Minimal Wear)': 2.3, 'Z (Field-Tested)': 1.15 };
  const items = Array.from({ length: 10 }, (_, n) => ({ col: n < 4 ? 'A' : 'B', rareza: 3, st: false, float: 0.1, min: 0, max: 0.5, compra: 0.3, hoy: null }));
  const r = evaluar(items, crearContexto({ salidas, mercado }));
  cerca(r.media, 0.2); // 0.1 dentro de 0..0.5
  assert.deepEqual(r.filas.map((f) => [f.nombre, +f.p.toFixed(6), +f.float.toFixed(6)]), [['X', 0.4, 0.2], ['Y', 0.3, 0.1], ['Z', 0.3, 0.2]]);
  cerca(r.costo, 3); cerca(r.esperado, 4 + 0.6 + 0.3); cerca(r.ganancia, 1.9); cerca(r.prob, 0.4); cerca(r.peor, -2); cerca(r.mejor, 7);
  cerca(r.margen.margen, 0.1); assert.equal(r.margen.nombre, 'Y'); // Y llega a 0.15 con promedio 0.3
});

test('evaluar: avisa cuando falta un precio en vez de contarlo como cero', () => {
  const { items, salidas } = escenario(1, 10);
  const r = evaluar(items, crearContexto({ salidas, mercado: {} }));
  assert.equal(r.faltan, r.filas.length);
});

test('costo: lo pagado o lo que se resigna hoy', () => {
  const datos = { salidas: {}, mercado: {} }, i = { compra: 1, hoy: 11.5 };
  assert.equal(crearContexto(datos).costo(i), 1);
  assert.equal(crearContexto({ ...datos, base: 'hoy' }).costo(i), 10);
  assert.equal(crearContexto(datos).costo({ compra: null, hoy: null }), undefined);
});

function* combinaciones(n, k, desde = 0, previas = []) {
  if (!k) { yield previas; return; }
  for (let i = desde; i <= n - k; i++) yield* combinaciones(n, k - 1, i + 1, [...previas, i]);
}

test('optimizador: coincide con probar todas las combinaciones', () => {
  for (let semilla = 1; semilla <= 12; semilla++) {
    const e = escenario(semilla, 14), ctx = crearContexto(e); // C(14,10) = 1001
    const todas = [...combinaciones(14, 10)].map((c) => evaluar(c.map((i) => e.items[i]), ctx));
    cerca(buscarMejor(e.items, ctx, 'ganancia').mejor.r.ganancia, Math.max(...todas.map((r) => r.ganancia)), 1e-6);
    cerca(buscarMejor(e.items, ctx, 'roi').mejor.r.roi, Math.max(...todas.map((r) => r.roi)), 1e-6);
    cerca(buscarMejor(e.items, ctx, 'seguro').mejor.r.prob, Math.max(...todas.map((r) => r.prob)), 1e-6);
  }
});

test('optimizador: sin 10 skins o sin precios no inventa un contrato', () => {
  const e = escenario(3, 20);
  assert.equal(buscarMejor(e.items.slice(0, 9), crearContexto(e)).mejor, null);
  const sin = buscarMejor(e.items, crearContexto({ ...e, mercado: {} }));
  assert.equal(sin.mejor, null); assert.ok(sin.faltan.length);
});

test('plan: no repite skins y solo incluye contratos rentables', () => {
  const e = escenario(8, 60);
  e.items.forEach((i) => { i.compra /= 2; }); // más baratas, para que alcance para varios contratos
  const { plan } = planificar(e.items, crearContexto(e));
  const ids = plan.flatMap((c) => c.items.map((i) => i.id));
  assert.ok(plan.length > 1);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(plan.every((c) => c.items.length === 10 && c.r.ganancia > 0));
});

test('recetas: la mezcla respeta el desgaste prometido', () => {
  const e = escenario(8, 80, 2);
  const m = armarMezcla(e.items, crearContexto(e), { cantidades: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], tope: 0.3799, bueno: 'FT', relleno: 'WW' });
  assert.ok(m, 'el escenario tiene que admitir una mezcla');
  assert.ok(m.r.filas.every((f) => f.float <= 0.38));
  assert.equal(new Set(m.items).size, 10);
});

test('suerte: diferencia contra el promedio y percentil', () => {
  const posibles = [{ clave: 'a', p: 0.5, v: 10 }, { clave: 'b', p: 0.5, v: 0 }];
  const s = medirSuerte([{ posibles, clave: 'a' }, { posibles, clave: 'a' }, { posibles: undefined, clave: 'a' }], (v) => v);
  assert.equal(s.n, 2); cerca(s.diferencia, 10); cerca(s.desvio, Math.sqrt(50));
  cerca(normalAcumulada(1.96), 0.975, 1e-4); cerca(normalAcumulada(0), 0.5, 1e-6);
});
