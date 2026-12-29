// Separa la decisión de la suerte: compara lo que salió con el promedio de lo que podía salir.

/** @param {{posibles: {clave, p, v}[], clave: string}[]} contratos  clave = lo que salió
 * @param {(precio: number) => number} neto */
export function medirSuerte(contratos, neto) {
  let n = 0, obtenido = 0, esperado = 0, varianza = 0;
  for (const c of contratos) {
    const salio = c.posibles?.find((x) => x.clave === c.clave);
    if (!salio || c.posibles.some((x) => x.v == null)) continue;
    const media = c.posibles.reduce((t, x) => t + x.p * neto(x.v), 0);
    n++; obtenido += neto(salio.v); esperado += media;
    varianza += c.posibles.reduce((t, x) => t + x.p * (neto(x.v) - media) ** 2, 0);
  }
  const desvio = Math.sqrt(varianza), diferencia = obtenido - esperado;
  return { n, obtenido, esperado, diferencia, desvio, percentil: desvio > 0 ? normalAcumulada(diferencia / desvio) : null };
}

/** Probabilidad de que una normal estándar quede por debajo de z (Abramowitz y Stegun 26.2.17, error < 1e-7) */
export function normalAcumulada(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const cola = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - cola : cola;
}
