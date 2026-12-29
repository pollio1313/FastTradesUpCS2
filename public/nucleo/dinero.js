// Comisiones. Steam cobra 5% + 10% sobre lo que recibe el vendedor, redondeando cada parte hacia abajo y con
// un mínimo de 1 centavo cada una. En skins baratas ese mínimo pesa: de $ 0.07 te quedan $ 0.05, no $ 0.06.

/** Centavos que recibe el vendedor -> centavos que paga el comprador */
export const conComision = (c) => c + Math.max(1, Math.floor(c * 0.05)) + Math.max(1, Math.floor(c * 0.1));

/** Precio publicado en dólares -> lo que te queda en dólares, al centavo */
export function netoSteam(precio) {
  const centavos = Math.round(precio * 100);
  let c = Math.max(0, Math.floor(centavos / 1.15) - 3);
  while (conComision(c + 1) <= centavos) c++;
  return c / 100;
}

/** @param {{tipo: 'steam'|'custom', porcentaje?: number}} comision */
export function crearNeto(comision) {
  if (comision.tipo === 'steam') return netoSteam;
  const queda = 1 - Math.min(100, Math.max(0, Number(comision.porcentaje) || 0)) / 100;
  return (precio) => precio * queda;
}
