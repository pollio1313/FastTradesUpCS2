// El protocolo real de CS2, sin conectarse: se captura lo que se manda y se contesta como Steam
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import SteamUser from 'steam-user';
import { ConexionSteam } from '../src/steam/conexion.js';

const ids = Array.from({ length: 10 }, (_, n) => String(40000000000n + BigInt(n)));

function contestando(t, hex) {
  const enviado = [];
  t.mock.method(SteamUser.prototype, 'sendToGC', function (app, tipo, cabecera, cuerpo) {
    enviado.push({ app, tipo, cuerpo });
    setImmediate(() => this.emit('receivedFromGC', 730, 1003, Buffer.from(hex, 'hex')));
  });
  return { enviado, steam: new ConexionSteam(path.join(os.tmpdir(), 'no-existe', 'sesion.json')) };
}

test('pedido de contrato: receta e IDs en protobuf', async (t) => {
  const id = Buffer.alloc(8); id.writeBigUInt64LE(40000000999n);
  const { steam, enviado } = contestando(t, `0c00000000000100${id.toString('hex')}`), mensajes = [];
  assert.equal(await steam.hacerContrato(12, ids, (m) => mensajes.push(m)), '40000000999');
  assert.equal(enviado[0].app, 730); assert.equal(enviado[0].tipo, 1002);
  const b = enviado[0].cuerpo; // campo 1 = 12, y diez veces el campo 2 con un varint
  assert.deepEqual([b[0], b[1]], [0x08, 12]);
  const leidos = [];
  for (let p = 2; p < b.length;) { assert.equal(b[p++], 0x10); let v = 0n, s = 0n; do { v |= BigInt(b[p] & 127) << s; s += 7n; } while (b[p++] & 128); leidos.push(String(v)); }
  assert.deepEqual(leidos, ids); assert.equal(mensajes[0].tipo, 1003);
});

test('rechazo real de Steam', async (t) => {
  const { steam } = contestando(t, 'ffff050000000000');
  await assert.rejects(steam.hacerContrato(2, ids, () => {}), { codigo: 'rechazado' });
});
