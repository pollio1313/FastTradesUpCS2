# Contratos CS2

Programa local para hacer contratos de intercambio (trade-ups) de Counter-Strike 2 con números en la mano: busca la mejor combinación de tu inventario, dice cuánto podés ganar o perder antes de gastar nada y después separa cuánto del resultado fue decisión y cuánto fue suerte.

Todo corre en tu computadora. No hay servidor ni cuenta aparte.

> **Antes de usarlo:** es un proyecto no oficial, sin relación con Valve. Hacer contratos desde afuera del juego puede no estar permitido por las [reglas de Steam](https://store.steampowered.com/subscriber_agreement/), que puede limitar o cerrar tu cuenta. Los contratos no se pueden deshacer y las ganancias son estimaciones. Lo usás bajo tu responsabilidad.

## Probarlo sin cuenta de Steam

```
npm ci
npm run demo
```

Abrí http://127.0.0.1:3001. Usa un inventario inventado en una carpeta temporal; la primera vez necesita internet para bajar el catálogo de skins.

## Usarlo

Hace falta Node.js 22 o superior, la app de Steam en el celular y CS2 cerrado (la cuenta solo puede usarlo en un lugar a la vez).

**En Windows**
1. Instalá [Node.js](https://nodejs.org).
2. En esta página, tocá **Code** y **Download ZIP**, y descomprimilo.
3. Doble clic en `iniciar.bat`. La primera vez baja lo que necesita y después abre el navegador.
4. Escaneá el QR con la app de Steam.

**En otros sistemas**

```
npm ci
npm start
```

Abrí http://127.0.0.1:3000 y escaneá el QR.

## Qué hace

**Contratos**
- Busca la mejor combinación de 10 según lo que elijas: más ganancia, más rendimiento por dólar o más probabilidad de ganar.
- Reparte todo el inventario en contratos rentables que no repiten skins.
- De cada resultado muestra probabilidad, float, valor, ventas por día y antigüedad del precio, y cuánto margen de float queda antes de bajar de desgaste.
- Calcula el costo con lo que pagaste o con lo que las skins valen hoy.
- De cada skin dice si el precio es el de compra, el del contrato del que salió o el del mercado, y permite dejar afuera las que salieron de contratos.

**Calculadora**
- Busca contratos rentables en todo el mercado, sin que tengas las skins: por rareza, StatTrak, gasto máximo y probabilidad de ganar.
- Puede buscar solo con armas del drop activo (la lista está en `public/nucleo/drop.js`, con su fecha) o con las tuyas, completando con las que convenga comprar.
- Arma cualquier contrato a mano, con el float y el precio que quieras, y dice hasta qué float conviene comprar cada skin.
- Revisa los precios del momento en Steam antes de que compres.

**Estadísticas**
- Balance real contra el esperable, historial con todo lo que podía salir en cada contrato, exportación a CSV y órdenes de compra.
- Qué colecciones, qué desgastes y qué nivel de gasto rinden más, y un mapa de todas las armas según lo que costaron y devolvieron.
- Medida de suerte: diferencia entre lo que salió y el promedio de lo que podía salir, con su variación típica.

**Inventario**
- Cuánto pagaste cada item, deducido del historial del mercado, y cuánto recibirías hoy.
- Qué items concentran el valor y cuáles más subieron o bajaron desde que los compraste.

## Cómo calcula

**Float.** El de cada skin se lleva a 0–1 dentro de su propio rango, se promedian las 10 y ese promedio se lleva al rango de lo que sale.

**Probabilidad.** Cada skin aporta 10%, repartido por igual entre lo que puede salir de su colección. Valve no publica la regla; esta es la que usan la mayoría de las calculadoras actuales. Algunas fuentes describen otra, que pesa por cantidad de salidas. Las dos coinciden si todas las colecciones del contrato tienen la misma cantidad de salidas. La regla está en un solo lugar: `distribucion()`, en `public/nucleo/contrato.js`.

**Comisión.** 5% + 10% sobre lo que recibe el vendedor, cada parte redondeada hacia abajo y con mínimo de 1 centavo. En skins baratas importa: de $ 0.07 quedan $ 0.05, y no los $ 0.06 que da dividir por 1.15.

**Búsqueda.** Con 150 skins hay unas 10¹⁵ combinaciones. Pero lo que vale cada resultado solo cambia cuando el float promedio cruza un desgaste, así que el problema se parte en tramos y en cada uno es una mochila que se resuelve con programación dinámica. El rendimiento es un cociente y usa el método de Dinkelbach encima. La búsqueda por seguridad es heurística. Las pruebas comparan los tres modos contra todas las combinaciones posibles en inventarios chicos.

**Contratos nuevos.** Con todo el mercado no hay floats concretos: se supone uno dentro de cada desgaste (el 60% del rango, si no se cambia). Para la ganancia promedio, lo óptimo se logra con una o dos skins distintas, así que se prueban todos los pares en todas las cantidades. Los precios son promedios de ventas en Steam que publica CSGO Trader, bajados en un solo pedido sin datos tuyos: del día y de la semana se usa el que menos conviene. No dicen cuántas unidades hay a la venta; eso se ve al revisar en Steam.

**Compras.** El historial de Steam no dice qué compra corresponde a cada item. Se deduce: los ID crecen con el tiempo, así que con los contratos como referencia se estima cuándo llegó cada uno y se le asigna la compra más cercana de ese nombre.

## Cómo comprobar que no te roba

Desconfiá de cualquier programa que te pida entrar a Steam, también de este. Bajalo solo de este repositorio y no uses copias que te pase otra persona.

El ingreso con QR le da al programa una sesión de tu cuenta. Por eso todo el código está a la vista y se ejecuta tal cual lo ves: no hay un `.exe` ni partes ocultas. Podés probarlo primero con la demo, que no pide cuenta.

**Con quién se conecta**

| Sitio | Para qué | Dónde está en el código |
| --- | --- | --- |
| Steam | Entrar, leer tu inventario, tu historial y tus órdenes, ver precios y mandar los contratos que firmás | `src/steam/` |
| `raw.githubusercontent.com` | Bajar el catálogo de skins | `src/catalogo.js` |
| `prices.csgotrader.app` | Bajar la lista de precios | `src/precios.js` |

A los dos últimos no se les manda ningún dato de tu cuenta. El autor no recibe nada. Al instalarlo, `npm` baja además las bibliotecas anotadas en `package-lock.json`.

**Qué hace con tu cuenta.** Lo único que cambia algo en ella es `hacerContrato()`, en `src/steam/conexion.js`. No hay código para vender, comprar, regalar ni intercambiar skins.

**Dónde queda tu sesión.** En `sesion.json`, dentro de la carpeta del programa. En Windows se guarda cifrada, y el archivo no sirve en otra PC ni con otro usuario; en otros sistemas, quien lo tenga puede entrar a tu cuenta. No se lo pases a nadie. Para salir, cerrá el programa, borrá el archivo y quitá el dispositivo desde Steam Guard, en la app de Steam.

## Seguridad

- **Nada se gasta sin firmar.** Hay que mantener apretado hasta completar la firma; soltar antes la borra. Se manda exactamente lo confirmado.
- **Un contrato no se pierde.** Antes de mandarlo se anota qué se usa y qué puede salir. Si Steam no contesta o se cierra el programa, al volver a ver el inventario se sabe si se hizo.
- **Los datos no se rompen.** Cada archivo se escribe aparte y recién después reemplaza al anterior. De `datos.json` hay copia diaria en `respaldos/`, de los últimos 7 días de uso.
- **Otra página no puede usarlo.** El servidor solo escucha en `127.0.0.1` y rechaza pedidos de cualquier otro origen.
- **Las bibliotecas no ejecutan nada al instalarse** (`.npmrc`), y `package-lock.json` fija la versión y la huella de cada una.
- **Lo que no cubre.** Un virus que corra con tu usuario puede usar tu sesión, como con cualquier programa. Y mientras está abierto, otra persona con la sesión iniciada en la misma PC puede abrir la página: no lo dejes abierto en una computadora compartida.

## Código

```
public/nucleo/   Cálculo puro, sin red ni disco. Lo usan el servidor y el navegador
public/js/       Interfaz, sin dependencias. La búsqueda corre en un Web Worker
public/estilo.css  Diseño base: las armas sobre una base de corte, los registros en papel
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

## Licencia

[PolyForm Strict 1.0.0](LICENSE.md). Podés leer el código y usarlo gratis para fines no comerciales. No podés redistribuirlo, modificarlo ni venderlo. La tipografía y las bibliotecas tienen sus propias licencias.
