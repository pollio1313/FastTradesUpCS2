// Buscador de contratos nuevos y sus precios
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { explorar, explorarMias, floatSupuesto, salidasDe } from '../public/nucleo/buscador.js';
import { crearContexto, evaluar } from '../public/nucleo/contrato.js';
import { buscarMejor } from '../public/nucleo/optimizador.js';
import { DESGASTES, nombreMercado } from '../public/nucleo/skins.js';
import { PreciosGenerales, resumirPrecios } from '../src/precios.js';
import { azar } from './ayudas.js';

function mercadoAlAzar(semilla, colecciones = 3) {
  const r = azar(semilla), skins = [], comprar = {}, vender = {};
  for (let c = 0; c < colecciones; c++) for (const rareza of [3, 4]) for (let k = 0; k < 1 + Math.floor(r() * 2); k++) {
    const s = { nombre: `Arma ${c} | R${rareza}-${k}`, col: `Col ${c}`, rareza, min: r() < 0.6 ? 0 : r() * 0.1, max: 0.5 + r() * 0.5, img: '', color: '' };
    skins.push(s);
    let p = (rareza === 3 ? 0.5 : 5) * (0.5 + r() * 2);
    for (const w of DESGASTES) { const n = nombreMercado(s.nombre, false, w); if (r() < 0.93) { comprar[n] = Math.round(p * 100) / 100; vender[n] = Math.max(0.03, Math.round(p * 95) / 100); } p *= 0.5 + r() * 0.45; }
  }
  return { skins, comprar, vender };
}
const entradas = (c, skins) => c.partes.flatMap((p) => Array.from({ length: p.n }, () => ({ ...skins.find((s) => s.nombre === p.nombre), st: c.st, float: p.float, compra: p.precio, hoy: null })));

test('buscador: cada contrato vale lo mismo que en la calculadora', () => {
  let vistos = 0;
  for (let semilla = 1; semilla <= 25; semilla++) {
    const m = mercadoAlAzar(semilla), ctx = crearContexto({ salidas: salidasDe(m.skins), mercado: m.vender });
    for (const c of explorar({ ...m, objetivo: 'ganancia' })) {
      const r = evaluar(entradas(c, m.skins), ctx);
      vistos++;
      assert.equal(r.faltan, 0); assert.equal(c.partes.reduce((t, p) => t + p.n, 0), 10);
      for (const k of ['costo', 'ganancia', 'roi', 'prob']) assert.ok(Math.abs(r[k] - c[k]) < 1e-9, `${k}: ${r[k]} contra ${c[k]}`);
      assert.ok(!r.margen || r.margen.margen > 0.0029, 'deja margen de float');
    }
  }
  assert.ok(vistos > 20);
});

test('buscador: ninguna mezcla de tres skins supera a la mejor de dos', () => {
  for (let semilla = 1; semilla <= 8; semilla++) {
    const m = mercadoAlAzar(semilla, 2), ctx = crearContexto({ salidas: salidasDe(m.skins), mercado: m.vender }), [mejor] = explorar({ ...m, objetivo: 'ganancia', posicion: 0.5 });
    const c = m.skins.filter((s) => s.rareza === 3).flatMap((s) => DESGASTES.map((w) => ({ ...s, w, float: floatSupuesto(s, w, 0.5), compra: m.comprar[nombreMercado(s.nombre, false, w)] }))).filter((x) => x.float !== null && x.compra);
    let tope = 0;
    const r = azar(semilla + 100);
    for (let n = 0; n < 4000; n++) {
      const tres = [0, 1, 2].map(() => c[Math.floor(r() * c.length)]), a = 1 + Math.floor(r() * 8), b = 1 + Math.floor(r() * (9 - a));
      const e = evaluar([a, b, 10 - a - b].flatMap((k, i) => Array(k).fill({ ...tres[i], st: false })), ctx);
      if (!e.faltan && (!e.margen || e.margen.margen > 0.004)) tope = Math.max(tope, e.ganancia);
    }
    // Con cantidades enteras una tercera skin puede ajustar un poco el float; la diferencia tiene que ser chica
    assert.ok((mejor?.ganancia ?? 0) >= tope * 0.95 - 0.05, `semilla ${semilla}: ${mejor?.ganancia} contra ${tope}`);
  }
});

test('buscador: respeta gasto máximo, probabilidad y rareza', () => {
  for (let semilla = 1; semilla <= 10; semilla++) for (const objetivo of ['roi', 'ganancia', 'seguro']) {
    const m = mercadoAlAzar(semilla), l = explorar({ ...m, objetivo, maximo: 8, minProb: 0.5, rareza: 3 });
    assert.ok(l.every((c) => c.costo <= 8 && c.prob >= 0.5 - 1e-9 && c.rareza === 3 && c.ganancia > 0));
    assert.deepEqual(explorar({ ...m, rareza: 4 }), []); // de Restricted no sale nada en este mercado
  }
});

test('precios generales: filtra, elige el lado conservador y sigue con la copia si no hay internet', async (t) => {
  const crudo = { 'A | B (Field-Tested)': { last_24h: 2, last_7d: 3 }, 'A | B (Well-Worn)': { last_24h: null, last_7d: 1 }, 'A | B (Factory New)': { last_24h: null, last_7d: null, last_30d: 9 },
    'Souvenir A | B (Field-Tested)': { last_24h: 5 }, '★ Karambit | C (Field-Tested)': { last_24h: 500 }, 'Sticker | X': { last_24h: 1 } };
  assert.deepEqual(resumirPrecios(crudo), { 'A | B (Field-Tested)': [3, 2], 'A | B (Well-Worn)': [1, 1] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs2-precios-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const caido = async () => { throw new Error('sin internet'); }, anda = async () => new Response(JSON.stringify(crudo));
  await assert.rejects(new PreciosGenerales(dir, { minimo: 1, pedir: caido }).ver(), /No pude bajar/);
  await assert.rejects(new PreciosGenerales(dir, { pedir: anda }).ver(), /incompleta/);
  assert.equal((await new PreciosGenerales(dir, { minimo: 1, pedir: anda }).ver()).aviso, '');
  const copia = path.join(dir, 'cache', 'precios.json'), viejo = JSON.parse(fs.readFileSync(copia, 'utf8'));
  fs.writeFileSync(copia, JSON.stringify({ ...viejo, bajado: 0 }));
  const r = await new PreciosGenerales(dir, { minimo: 1, pedir: caido }).ver();
  assert.match(r.aviso, /últimos guardados/); assert.equal(Object.keys(r.precios).length, 2);
});

function misAlAzar(m, semilla, cantidad) {
  const r = azar(semilla + 500), base = m.skins.filter((s) => s.rareza === 3);
  return Array.from({ length: cantidad }, (_, n) => { const s = base[Math.floor(r() * base.length)], compra = Math.round((0.05 + r() * 0.3) * 100) / 100; return { ...s, id: String(n), st: false, float: s.min + r() * (s.max - s.min) * 0.9, compra, costo: compra, hoy: null }; });
}

test('con mis armas: no repite ni inventa skins, y vale lo mismo que en la calculadora', () => {
  let propios = 0, mixtos = 0;
  for (let semilla = 1; semilla <= 25; semilla++) {
    const m = mercadoAlAzar(semilla), mias = misAlAzar(m, semilla, 14), porId = new Map(mias.map((i) => [i.id, i])), ctx = crearContexto({ salidas: salidasDe(m.skins), mercado: m.vender });
    for (const usar of ['', mias[0].nombre]) for (const c of explorarMias({ ...m, mias, usar, objetivo: 'ganancia', maximo: 6 })) {
      const ids = c.partes.flatMap((p) => (p.propias || []).map((i) => i.id)), comprado = c.partes.filter((p) => !p.propias);
      assert.ok(ids.length > 0); assert.equal(new Set(ids).size, ids.length);
      if (usar) assert.ok(c.partes.some((p) => p.propias && p.nombre === usar));
      const lista = [...ids.map((id) => porId.get(id)), ...entradas({ partes: comprado, st: false }, m.skins)], r = evaluar(lista, ctx);
      assert.equal(lista.length, 10); assert.equal(r.faltan, 0);
      for (const k of ['costo', 'ganancia', 'roi', 'prob']) assert.ok(Math.abs(r[k] - c[k]) < 1e-9, `${k}: ${r[k]} contra ${c[k]}`);
      assert.ok(Math.abs(comprado.reduce((t, p) => t + p.n * p.precio, 0) - c.compras) < 1e-9 && c.compras <= 6);
      if (comprado.length) mixtos++; else propios++;
    }
  }
  assert.ok(propios > 5 && mixtos > 20, `${propios} propios, ${mixtos} mixtos`);
});

test('con mis armas: sin comprar, queda cerca del óptimo exacto', () => {
  let rentables = 0;
  for (let semilla = 1; semilla <= 12; semilla++) {
    const m = mercadoAlAzar(semilla, 2), mias = misAlAzar(m, semilla, 18), ctx = crearContexto({ salidas: salidasDe(m.skins), mercado: m.vender }), exacto = buscarMejor(mias, ctx, 'ganancia').mejor;
    const [c] = explorarMias({ ...m, mias, maximo: 0, objetivo: 'ganancia' }), optimo = Math.max(0, exacto?.r.ganancia ?? 0);
    assert.ok((c?.ganancia ?? 0) <= optimo + 1e-6 && (c?.ganancia ?? 0) >= optimo * 0.9 - 0.1, `semilla ${semilla}: ${c?.ganancia} contra ${optimo}`);
    if (optimo > 0.1) rentables++;
  }
  assert.ok(rentables >= 5, `solo ${rentables} casos con ganancia`);
});

test('drop: solo compra de las colecciones pedidas', () => {
  for (let semilla = 1; semilla <= 10; semilla++) {
    const m = mercadoAlAzar(semilla), col = new Map(m.skins.map((s) => [s.nombre, s.col]));
    assert.ok(explorar({ ...m, cols: ['Col 1'] }).every((c) => c.partes.every((p) => col.get(p.nombre) === 'Col 1')));
    assert.deepEqual(explorar({ ...m, cols: [] }), []);
  }
});
