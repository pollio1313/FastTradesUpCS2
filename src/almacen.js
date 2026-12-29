// Archivos JSON que no se pierden: escritura atómica, copia diaria y recuperación si uno queda dañado.
import fs from 'node:fs';
import path from 'node:path';

const COPIAS = 7;

export class ArchivoJSON {
  /** @param {string} ruta  @param {() => object} inicial  @param {{copias?: boolean}} opciones */
  constructor(ruta, inicial, { copias = false } = {}) {
    this.ruta = ruta;
    this.copias = copias;
    this.dirCopias = path.join(path.dirname(ruta), 'respaldos');
    this.datos = this.#leer(inicial);
  }

  #leer(inicial) {
    if (!fs.existsSync(this.ruta)) return inicial();
    try { return JSON.parse(fs.readFileSync(this.ruta, 'utf8')); } catch (e) {
      const roto = `${this.ruta}.roto-${Date.now()}`;
      fs.renameSync(this.ruta, roto); // nunca se pisa: puede servir para recuperar algo a mano
      console.error(`${path.basename(this.ruta)} estaba dañado (${e.message}). Lo guardé como ${path.basename(roto)}.`);
      for (const copia of this.#listarCopias().reverse()) {
        try {
          const datos = JSON.parse(fs.readFileSync(path.join(this.dirCopias, copia), 'utf8'));
          console.error(`Recuperé la copia ${copia}.`);
          return datos;
        } catch { /* se prueba con la anterior */ }
      }
      return inicial();
    }
  }

  #listarCopias() {
    const base = path.basename(this.ruta, '.json');
    if (!fs.existsSync(this.dirCopias)) return [];
    return fs.readdirSync(this.dirCopias).filter((n) => n.startsWith(`${base}-`) && /-\d{4}-\d\d-\d\d\.json$/.test(n)).sort();
  }

  /** Antes del primer guardado del día copia lo que había; conserva las últimas 7 copias */
  #copiar() {
    const hoy = new Date().toISOString().slice(0, 10);
    if (!this.copias || this.copiado === hoy || !fs.existsSync(this.ruta)) return;
    this.copiado = hoy;
    try {
      const destino = path.join(this.dirCopias, `${path.basename(this.ruta, '.json')}-${hoy}.json`);
      if (fs.existsSync(destino)) return;
      fs.mkdirSync(this.dirCopias, { recursive: true });
      fs.copyFileSync(this.ruta, destino);
      this.#listarCopias().slice(0, -COPIAS).forEach((n) => fs.unlinkSync(path.join(this.dirCopias, n)));
    } catch (e) { console.error('No pude hacer la copia diaria:', e.message); }
  }

  /** Escribe en un temporal y lo renombra: si se corta la luz a mitad, queda el archivo anterior entero */
  guardar(sangria = 1) {
    this.#copiar();
    const temporal = `${this.ruta}.tmp`, f = fs.openSync(temporal, 'w', 0o600);
    try { fs.writeFileSync(f, JSON.stringify(this.datos, null, sangria)); fs.fsyncSync(f); } finally { fs.closeSync(f); }
    // En Windows un antivirus o el editor pueden tener tomado el archivo por un instante
    for (let intento = 0; ; intento++) {
      try { fs.renameSync(temporal, this.ruta); return; } catch (e) {
        if (intento === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (intento + 1));
      }
    }
  }
}
