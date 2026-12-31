import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalogo } from '../src/catalogo.js';

test('las ediciones limitadas del Arsenal no sirven para contratos', () => {
  const c = new Catalogo(), skin = (name, nivel, col, n) => ({ name, rarity: { id: `rarity_${nivel}` }, collections: [{ name: col }], weapon: { weapon_id: n }, paint_index: '1' });
  c.cargar([skin('A | 1', 'legendary', 'Limited Edition Item', 1), skin('A | 2', 'ancient', 'Limited Edition Item', 2), skin('B | 1', 'legendary', 'Col B', 3), skin('B | 2', 'ancient', 'Col B', 4)]);
  assert.deepEqual(c.salidas('Limited Edition Item', 5), []);
  assert.deepEqual(c.salidas('Col B', 5).map((s) => s.nombre), ['B | 2']);
});
