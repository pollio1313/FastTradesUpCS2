// La sesión de Steam en disco. Da acceso a la cuenta: en Windows se guarda cifrada con la protección de datos del
// sistema (DPAPI), así que copiar el archivo a otra PC o abrirlo con otro usuario no sirve. En otros sistemas queda
// legible solo para el usuario. No protege de un programa malicioso que corra con el mismo usuario.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** El dato va por la entrada estándar: en los argumentos lo vería cualquier programa */
function dpapi(accion, base64) {
  const orden = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $d=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${accion}($d,$null,'CurrentUser')))`;
  return execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', orden], { input: base64, encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }).trim();
}
const cifrar = (texto) => dpapi('Protect', Buffer.from(texto).toString('base64'));
const descifrar = (base64) => Buffer.from(dpapi('Unprotect', base64), 'base64').toString();

export function guardarSesion(ruta, token) {
  let datos = { token };
  if (process.platform === 'win32') {
    try {
      const protegido = cifrar(token);
      if (descifrar(protegido) !== token) throw new Error('no coincide');
      datos = { protegido };
    } catch { console.error('No pude cifrar la sesión: queda guardada sin cifrar en sesion.json. No compartas ese archivo.'); }
  }
  const temporal = `${ruta}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(datos), { mode: 0o600 });
  fs.renameSync(temporal, ruta);
}

/** @returns {string|null} null = no hay sesión, o es de otra PC o de otro usuario: hay que entrar con el QR */
export function leerSesion(ruta) {
  let datos;
  try { datos = JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch { return null; }
  if (datos?.protegido) {
    try { return descifrar(datos.protegido); } catch { console.error('No pude abrir la sesión guardada en esta PC. Entrá de nuevo con el QR.'); return null; }
  }
  if (typeof datos?.token !== 'string' || !datos.token) return null;
  // Las versiones anteriores la guardaban sin cifrar
  if (process.platform === 'win32') try { guardarSesion(ruta, datos.token); } catch (e) { console.error('No pude cifrar la sesión guardada:', e.message); }
  return datos.token;
}
