# Contratos CS2

Interfaz web local para armar contratos de intercambio (trade-ups) de Counter-Strike 2 con las skins de tu inventario.

## Qué hace

- **Contratos:** elegís 10 skins, o dejás que arme la combinación (todas FT, FT + WW, MW + FT o la de mayor ganancia estimada), y hace el contrato. El float del resultado se calcula con el rango real de cada skin.
- **Estadísticas:** balance acumulado, historial por contrato o por colección, lo vendido hasta ahora, cuánto falta para poder vender cada arma y tus órdenes de compra activas.
- **Inventario:** cuánto pagaste cada item y cuánto vale hoy en el mercado de Steam.

## Requisitos

- Node.js 18 o superior
- La app de Steam en el celular, para entrar con un código QR
- CS2 cerrado: la cuenta solo puede usarlo en un lugar a la vez

## Uso

```
npm install
node contratos-cs2-gui.js
```

Abrí http://127.0.0.1:3000 y escaneá el QR con la app de Steam. En Windows también podés ejecutar `iniciar.bat`, que instala las dependencias y abre la página.

## Archivos privados

El programa guarda estos archivos en su carpeta. Están en `.gitignore`; no los subas ni los compartas.

| Archivo | Contenido |
| --- | --- |
| `sesion.json` | Token de inicio de sesión: **da acceso a tu cuenta de Steam** |
| `datos.json` | Precios e historial de contratos |
| `mercado.json` | Tus compras y ventas en el mercado |
| `fallos.json` | Detalle de los contratos fallidos, con datos de tu inventario |

## Advertencia

Proyecto no oficial, sin relación con Valve. Los contratos son irreversibles y las ganancias son estimaciones. Automatizar una cuenta puede ir contra los términos de Steam: usalo bajo tu responsabilidad.
