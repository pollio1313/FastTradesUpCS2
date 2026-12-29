# Contratos CS2

Programa local para hacer contratos de intercambio (trade-ups) de Counter-Strike 2 con números en la mano: busca la mejor combinación de tu inventario, dice cuánto podés ganar o perder antes de gastar nada y después separa cuánto del resultado fue decisión y cuánto fue suerte.

Todo corre en tu computadora. No hay servidor ni cuenta aparte.

## Probarlo sin cuenta de Steam

```
npm ci
npm run demo
```

Abrí http://127.0.0.1:3001. Usa un inventario inventado en una carpeta temporal; la primera vez necesita internet para bajar el catálogo de skins.

## Usarlo

Hace falta Node.js 22 o superior, la app de Steam en el celular y CS2 cerrado (la cuenta solo puede usarlo en un lugar a la vez).

```
npm ci
npm start
```

Abrí http://127.0.0.1:3000 y escaneá el QR. En Windows alcanza con doble clic en `iniciar.bat`.

## Qué hace

**Contratos**
- Busca la mejor combinación de 10 según lo que elijas: más ganancia, más rendimiento por dólar o más probabilidad de ganar.
- Reparte todo el inventario en contratos rentables que no repiten skins.
- De cada resultado muestra probabilidad, float, valor, ventas por día y antigüedad del precio, y cuánto margen de float queda antes de bajar de desgaste.
- Calcula el costo con lo que pagaste o con lo que las skins valen hoy.

**Estadísticas**
- Balance real contra el esperable, historial con todo lo que podía salir en cada contrato, exportación a CSV y órdenes de compra.
- Medida de suerte: diferencia entre lo que salió y el promedio de lo que podía salir, con su variación típica.

**Inventario**
- Cuánto pagaste cada item, deducido del historial del mercado, y cuánto recibirías hoy.

## Cómo calcula

**Float.** El de cada skin se lleva a 0–1 dentro de su propio rango, se promedian las 10 y ese promedio se lleva al rango de lo que sale.

**Probabilidad.** Cada skin aporta 10%, repartido por igual entre lo que puede salir de su colección. Valve no publica la regla; esta es la que usan la mayoría de las calculadoras actuales. Algunas fuentes describen otra, que pesa por cantidad de salidas. Las dos coinciden si todas las colecciones del contrato tienen la misma cantidad de salidas. La regla está en un solo lugar: `distribucion()`, en `public/nucleo/contrato.js`.

**Comisión.** 5% + 10% sobre lo que recibe el vendedor, cada parte redondeada hacia abajo y con mínimo de 1 centavo. En skins baratas importa: de $ 0.07 quedan $ 0.05, y no los $ 0.06 que da dividir por 1.15.

**Búsqueda.** Con 150 skins hay unas 10¹⁵ combinaciones. Pero lo que vale cada resultado solo cambia cuando el float promedio cruza un desgaste, así que el problema se parte en tramos y en cada uno es una mochila que se resuelve con programación dinámica. El rendimiento es un cociente y usa el método de Dinkelbach encima. La búsqueda por seguridad es heurística. Las pruebas comparan los tres modos contra todas las combinaciones posibles en inventarios chicos.

**Compras.** El historial de Steam no dice qué compra corresponde a cada item. Se deduce: los ID crecen con el tiempo, así que con los contratos como referencia se estima cuándo llegó cada uno y se le asigna la compra más cercana de ese nombre.

## Seguridad

- **Nada se gasta sin firmar.** Hay que mantener apretado hasta completar la firma; soltar antes la borra. Se manda exactamente lo confirmado.
- **Un contrato no se pierde.** Antes de mandarlo se anota qué se usa y qué puede salir. Si Steam no contesta o se cierra el programa, al volver a ver el inventario se sabe si se hizo.
- **Los datos no se rompen.** Cada archivo se escribe aparte y recién después reemplaza al anterior. De `datos.json` hay copia diaria en `respaldos/`, de los últimos 7 días de uso.
- **Otra página no puede usarlo.** El servidor solo escucha en `127.0.0.1` y rechaza pedidos de cualquier otro origen.

## Código

```
public/nucleo/   Cálculo puro, sin red ni disco. Lo usan el servidor y el navegador
public/js/       Interfaz, sin dependencias. La búsqueda corre en un Web Worker
public/estilo.css  Diseño: las armas sobre una base de corte, los registros en papel
src/steam/       Conexión con Steam, con CS2 y con la web del mercado
src/             Contratos, inventario, historial, archivos y servidor
src/demo.js      Steam simulado: para la demo y para las pruebas
pruebas/         npm test
```

`PUERTO` y `DIR_DATOS` son variables de entorno opcionales.

## Archivos privados

Están en `.gitignore`; no los subas ni los compartas.

| Archivo | Contenido |
| --- | --- |
| `sesion.json` | Token de inicio de sesión: **da acceso a tu cuenta de Steam** |
| `datos.json`, `respaldos/` | Precios e historial de contratos |
| `mercado.json` | Tus compras y ventas en el mercado |
| `fallos.json` | Detalle de los contratos fallidos, con datos de tu inventario |

## Tipografía

Archivo, de The Archivo Project Authors, con licencia SIL Open Font License 1.1 (`public/fuentes/LICENCIA-Archivo.txt`). Se sirve desde tu computadora.

## Advertencia

Proyecto no oficial, sin relación con Valve. Los contratos son irreversibles y las ganancias son estimaciones. Automatizar una cuenta puede ir contra los términos de Steam: usalo bajo tu responsabilidad.
