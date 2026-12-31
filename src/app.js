// Arma el programa: junta la conexión, los datos y las rutas. Recibe la conexión ya creada para poder usar una simulada.
import path from 'node:path';
import { ArchivoJSON } from './almacen.js';
import { Catalogo } from './catalogo.js';
import { Contratos } from './contratos.js';
import { HistorialDeMercado, mercadoVacio, migrarMercado } from './mercado.js';
import { Inventario } from './inventario.js';
import { PreciosGenerales } from './precios.js';
import { crearServidor } from './servidor.js';
import { MINUTO, SEGUNDO } from './config.js';

const datosVacios = () => ({ precios: {}, historial: [], compras: {}, ocultas: [], mercado: {} });

/** @param {{steam, dir: string, demo?: boolean, catalogo?: Catalogo, precios?: {ver: () => Promise<{fecha, precios, aviso}>}, tiempos?: {pausaMercado?: number, pausaPrecios?: number, demora?: number}}} o */
export function crearApp({ steam, dir, demo = false, catalogo = new Catalogo(), precios = new PreciosGenerales(dir), tiempos = {} }) {
  const db = new ArchivoJSON(path.join(dir, 'datos.json'), datosVacios, { copias: true });
  db.datos = { ...datosVacios(), ...db.datos };
  for (const k in db.datos.compras) if (db.datos.compras[k].origen !== 'manual') delete db.datos.compras[k]; // versión vieja: tenían el ID del vendedor
  const archivoMercado = new ArchivoJSON(path.join(dir, 'mercado.json'), mercadoVacio);
  migrarMercado(archivoMercado.datos, db.datos);
  const fallos = new ArchivoJSON(path.join(dir, 'fallos.json'), () => []);

  const mercado = new HistorialDeMercado({ steam, db, archivo: archivoMercado, pausa: tiempos.pausaMercado });
  const inventario = new Inventario({ steam, catalogo, db, mercado, archivoMercado, pausaPrecios: tiempos.pausaPrecios });
  const contratos = new Contratos({ steam, catalogo, db, inventario, fallos, demora: tiempos.demora });

  const estado = () => {
    const porId = new Map(steam.inventario.map((i) => [i.id, i]));
    contratos.guardarEsperas(porId);
    const bloqueadas = steam.inventario.filter((i) => i.paint_wear !== undefined && inventario.bloqueadas.has(i.id)).length;
    return {
      demo, conexion: { mensaje: steam.mensaje, qr: steam.qr, bloqueado: steam.bloqueado, conectado: steam.conectado },
      ...inventario.paraContratos(), bloqueadas, pendiente: Boolean(db.datos.pendiente), catalogo: catalogo.listo,
      mercado: Object.fromEntries(Object.entries(db.datos.mercado).map(([n, x]) => [n, x.v])),
      detalle: Object.fromEntries(Object.entries(db.datos.mercado).map(([n, x]) => [n, [x.fecha, x.vol ?? null]])),
      actualizacion: { trabajando: inventario.trabajando, estado: inventario.estado, error: inventario.error },
      historial: contratos.ver(porId),
    };
  };

  const servidor = crearServidor({
    leer: {
      '/api/estado': estado,
      '/api/inventario': () => inventario.ver(),
      '/api/calculadora': async () => {
        if (!catalogo.listo) throw new Error('Todavía estoy bajando el catálogo de skins. Probá en unos segundos.');
        return { skins: catalogo.deColecciones(), ...await precios.ver() };
      },
      '/api/ordenes': async () => {
        mercado.buscarVentas(); // se pide al abrir Estadísticas
        return (await steam.web.ordenes()).map((o) => { const s = catalogo.delMercado(o.nombre); return { ...o, img: o.img || s?.img || '', color: s?.color || '', col: s?.col || '' }; });
      },
    },
    cambiar: {
      '/api/contrato': (ids) => contratos.hacer(ids),
      '/api/precio': (d) => contratos.ponerPrecio(d),
      '/api/venta': (d) => contratos.ponerVenta(d),
      '/api/compra': (d) => inventario.ponerCompra(d),
      '/api/consultar': (d) => inventario.consultarPrecio(d),
      '/api/ocultar': (d) => inventario.ocultar(d),
      '/api/actualizar': (d) => { inventario.actualizar({ forzar: d.forzar === true, contratos: d.contratos === true }); },
    },
    descargas: { '/historial.csv': () => contratos.csv() },
  });

  const relojes = [];
  const cada = (ms, accion) => relojes.push(setInterval(accion, ms));
  return {
    db, inventario, contratos, mercado, servidor,
    async iniciar(puerto) {
      await new Promise((resolve, reject) => { servidor.once('error', reject); servidor.listen(puerto, '127.0.0.1', resolve); });
      steam.on('web', () => { inventario.actualizarBloqueadas(); mercado.buscarVentas(); if (!inventario.items.length) inventario.actualizar(); });
      cada(5 * MINUTO, () => inventario.actualizarBloqueadas());
      cada(15 * MINUTO, () => mercado.buscarVentas({ renovarSesion: true }));
      // Al arrancar, y cuando aparecen skins nuevas, busca solo sus compras y precios
      cada(10 * SEGUNDO, () => { contratos.revisarPendiente(); if (!inventario.trabajando && inventario.hayNuevas()) inventario.actualizar(); });
      return servidor.address().port;
    },
    cerrar() { relojes.forEach(clearInterval); steam.cerrar(); servidor.close(); servidor.closeAllConnections(); },
  };
}
