import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec } from 'node:child_process';
import { crearApp } from './app.js';
import { Catalogo } from './catalogo.js';
import { DEMO, DIR_DATOS, PUERTO } from './config.js';

const catalogo = new Catalogo();
let app;
if (DEMO) {
  // Todo simulado y en una carpeta temporal: no entra a Steam ni toca tus datos
  const { ConexionDemo, PreciosDemo, sembrarHistorial } = await import('./demo.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contratos-cs2-demo-'));
  await catalogo.iniciar(DIR_DATOS);
  const steam = new ConexionDemo(catalogo);
  app = crearApp({ steam, dir, demo: true, catalogo, precios: new PreciosDemo(steam), tiempos: { pausaMercado: 20, pausaPrecios: 25, demora: 400 } });
  sembrarHistorial(app, steam, catalogo);
  await arrancar(steam);
} else {
  const { ConexionSteam } = await import('./steam/conexion.js');
  const steam = new ConexionSteam(path.join(DIR_DATOS, 'sesion.json'));
  app = crearApp({ steam, dir: DIR_DATOS, catalogo });
  catalogo.iniciar(DIR_DATOS);
  await arrancar(steam);
}

async function arrancar(steam) {
  try { await app.iniciar(PUERTO); } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `El puerto ${PUERTO} está ocupado: seguramente el programa ya está abierto. Fijate en http://127.0.0.1:${PUERTO}` : e.message);
    process.exit(1);
  }
  console.log(`${DEMO ? 'Modo demo, con datos inventados. ' : ''}Abrí http://127.0.0.1:${PUERTO}`);
  if (process.argv.includes('--abrir')) exec(`start "" http://127.0.0.1:${PUERTO}`); // desde iniciar.bat, ya con el servidor listo
  steam.iniciar().catch((e) => { steam.mensaje = e.message; console.error(e.message); });
}

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { app?.cerrar(); setTimeout(() => process.exit(0), 300); });
