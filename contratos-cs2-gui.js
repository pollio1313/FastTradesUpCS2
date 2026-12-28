// Contratos de CS2 con interfaz gráfica.
// Instalar: npm install steam-user steam-session globaloffensive qrcode
// Usar:     node contratos-cs2-gui.js  y abrir http://127.0.0.1:3000  (CS2 cerrado, Node 18+)

const http = require('http');
const fs = require('fs');
const path = require('path');

const ARCHIVO = path.join(__dirname, 'datos.json'); // precios e historial
let db = { precios: {}, historial: [] };
if (fs.existsSync(ARCHIVO)) db = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
db.compras ??= {}; // id del item -> precio de compra puesto a mano
for (const k in db.compras) if (db.compras[k].origen !== 'manual') delete db.compras[k]; // tenían el ID del vendedor
db.ocultas ??= []; // id de los items ocultos en Inventario
db.mercado ??= {}; // nombre en el mercado -> valor actual
const guardar = () => fs.writeFileSync(ARCHIVO, JSON.stringify(db, null, 1));

// Contratos viejos que se guardaron sin el ID del arma: se completan una sola vez, con copia de datos.json
const RECUPERADOS = path.join(__dirname, 'ids-recuperados.json');
if (fs.existsSync(RECUPERADOS)) {
  const ids = JSON.parse(fs.readFileSync(RECUPERADOS, 'utf8'));
  fs.copyFileSync(ARCHIVO, path.join(__dirname, 'datos-copia.json'));
  db.historial.forEach((h) => { if (!h.salio.id && ids[h.fecha]) Object.assign(h.salio, ids[h.fecha]); });
  guardar();
  fs.renameSync(RECUPERADOS, RECUPERADOS + '.aplicado');
}
const wear = (f) => (f < 0.07 ? 'FN' : f < 0.15 ? 'MW' : f < 0.38 ? 'FT' : f < 0.45 ? 'WW' : 'BS');
const claveP = (i) => i.nombre + (i.st ? ' StatTrak' : '') + '|' + wear(i.float);
const LARGO = { FN: 'Factory New', MW: 'Minimal Wear', FT: 'Field-Tested', WW: 'Well-Worn', BS: 'Battle-Scarred' };
const enMercado = (nombre, st, w) => (st ? 'StatTrak™ ' : '') + nombre + ' (' + LARGO[w] + ')';
const valorHoy = (i) => (i.float === undefined ? null : db.mercado[enMercado(i.nombre, i.st, wear(i.float))]?.v ?? null);
// Lo que salió: su valor de mercado. Lo usado: lo que se pagó o, si no hay compra registrada, lo que darían hoy por venderlo
const foto = (i) => ({ k: claveP(i), precio: valorHoy(i) ?? (i.float === undefined ? null : db.precios[claveP(i)] ?? null) });
const fotoUsada = (i) => {
  const pagado = compraDe(i.id)?.precio ?? null, hoy = valorHoy(i);
  return { k: claveP(i), id: i.id, precio: pagado ?? (hoy === null ? null : Math.round(hoy / 1.15 * 100) / 100), ...(pagado === null && { estimado: true }) };
};

// Desde cuándo se puede vender lo que salió. La fecha se guarda para seguir viéndola con CS2 abierto o sin conexión
function estadoVenta(salio, porId) {
  if (salio.vendido || !salio.id) return {};
  const i = porId.get(salio.id);
  if (!i) return porId.size || !salio.libera ? {} : { libera: salio.libera }; // con el inventario cargado, si no está es que ya no la tenés
  if (bloqueadas.has(i.id)) return { enVenta: true };
  return { libera: i.tradable_after ? i.tradable_after.getTime() : 1 }; // 1 = sin espera
}
function guardarEsperas(porId) {
  let cambio = false;
  for (const { salio } of db.historial) {
    const t = porId.get(salio.id)?.tradable_after?.getTime();
    if (t && salio.libera !== t) { salio.libera = t; cambio = true; }
  }
  if (cambio) guardar();
}

const conImagen = (h, porId) => {
  const nombre = h.salio.k.split('|').slice(0, -1).join('|').replace(' StatTrak', '');
  return { ...h, salio: { ...h.salio, img: imagenes.get(nombre) || '', color: colorDe(nombre), col: coleccionDe.get(nombre) || '', libera: undefined, ...estadoVenta(h.salio, porId) } };
};

// Precio real de venta de un solo contrato
function ponerVenta({ fecha, v }) {
  const h = db.historial.find((x) => x.fecha === fecha);
  if (!h || !(v >= 0)) throw new Error('Precio inválido.');
  if (h.salio.vendido) throw new Error('Ya tiene el precio real de venta.');
  h.salio.precio = v;
  guardar();
  return { ok: true };
}

function ponerPrecio({ k, v }) {
  if (typeof k !== 'string' || !(v >= 0)) throw new Error('Precio inválido.');
  db.precios[k] = v;
  // Completa los precios que faltaban en el historial, sin cambiar los ya anotados
  db.historial.forEach((h) => [...h.usados, h.salio].forEach((x) => { if (x.k === k && x.precio === null) x.precio = v; }));
  guardar();
  return { ok: true };
}
const SteamUser = require('steam-user');
const GlobalOffensive = require('globaloffensive');
const { LoginSession, EAuthTokenPlatformType } = require('steam-session');
const QRCode = require('qrcode');
const protobuf = require('protobufjs');

// Desde la actualización de CS2 del 8/10/2026 el pedido de contrato va en protobuf
const Craft = protobuf.parse('syntax = "proto2"; message Craft { optional uint32 recipe_def = 1; repeated uint64 craft_items = 2; }',
  { keepCase: true }).root.lookupType('Craft');

const HOST = '127.0.0.1:3000';
const client = new SteamUser();
const csgo = new GlobalOffensive(client);
const info = new Map();
const imagenes = new Map(); // nombre -> imagen, para el mini historial
const colores = new Map(); // nombre -> color de la rareza
// Acepta también el nombre del mercado, con StatTrak y desgaste
const colorDe = (n) => colores.get(String(n).replace('StatTrak™ ', '').replace('Souvenir ', '').replace(/ \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/, '')) || '';
const coleccionDe = new Map(); // nombre -> colección
const porColeccion = new Map(); // "coleccion|rareza" -> skins posibles
const NIVEL = { common: 1, uncommon: 2, rare: 3, mythical: 4, legendary: 5, ancient: 6 };
const nivel = (s) => NIVEL[String(s.rarity?.id).split('_')[1]];
let qr = null, mensaje = 'Generando QR...', ocupado = false, bloqueado = false; // bloqueado: CS2 está abierto con esta cuenta en otro lado

const bajarSkins = () => fetch('https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/skins.json', { signal: AbortSignal.timeout(60000) })
  .then((r) => r.json())
  .then((l) => l.forEach((s) => {
    info.set(s.weapon?.weapon_id + ':' + s.paint_index, s);
    imagenes.set(s.name, s.image);
    colores.set(s.name, s.rarity?.color || '');
    coleccionDe.set(s.name, s.collections?.[0]?.name || '');
    (s.collections || []).forEach((c) => {
      const k = c.name + '|' + nivel(s);
      if (!porColeccion.has(k)) porColeccion.set(k, []);
      porColeccion.get(k).push({ nombre: s.name, min: s.min_float ?? 0, max: s.max_float ?? 1, img: s.image, color: s.rarity?.color || '' });
    });
  }))
  .catch(() => { console.log('No pude bajar nombres ni imágenes, reintento en 30 segundos.'); setTimeout(bajarSkins, 30000); });
bajarSkins();

// Skins publicadas en el mercado o protegidas por intercambio (contexto 16 de Steam):
// CS2 las muestra en el inventario, pero rechaza cualquier contrato que las use
let bloqueadas = new Set();
async function actualizarBloqueadas() {
  if (!cookies) return;
  try {
    const r = await fetch('https://steamcommunity.com/inventory/' + client.steamID.getSteamID64() + '/730/16?l=english&count=1000',
      { headers: { Cookie: cookies }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    bloqueadas = new Set((j?.assets || []).map((a) => a.assetid));
  } catch (e) { console.error('No pude consultar las skins bloqueadas:', e.message); } // sigue con la lista anterior
}

// Sin cajas de almacenamiento, souvenirs (12) ni cuchillos/guantes (3)
const disponibles = () => (csgo.inventory || []).filter((i) =>
  i.paint_wear !== undefined && !i.casket_id && !bloqueadas.has(i.id) && i.rarity >= 1 && i.rarity <= 5 &&
  i.quality !== 12 && i.quality !== 3);

function datos(i) {
  const s = info.get(i.def_index + ':' + i.paint_index);
  return {
    id: i.id, rareza: i.rarity, st: i.kill_eater_value !== undefined, float: i.paint_wear,
    nombre: s?.name || 'arma ' + i.def_index + ' / skin ' + i.paint_index, img: s?.image || '',
    min: s?.min_float ?? 0, max: s?.max_float ?? 1, col: s?.collections?.[0]?.name || '',
  };
}

// Cada contrato fallido queda en fallos.json con todo lo necesario para saber por qué
const FALLOS = path.join(__dirname, 'fallos.json');

// Cómo ve Steam cada skin: contexto 2 = inventario normal, 16 = protegida por intercambio
async function segunSteam(ids) {
  if (!cookies) return 'sin sesión web';
  const res = {};
  for (const ctx of [2, 16]) {
    try {
      const r = await fetch('https://steamcommunity.com/inventory/' + client.steamID.getSteamID64() + '/730/' + ctx + '?l=english&count=1000',
        { headers: { Cookie: cookies }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) { res['contexto ' + ctx] = 'error HTTP ' + r.status; continue; }
      const j = await r.json(), desc = new Map((j?.descriptions || []).map((d) => [d.classid + '_' + d.instanceid, d]));
      res['contexto ' + ctx] = { total: j?.total_inventory_count ?? 0, leidos: j?.assets?.length ?? 0 };
      (j?.assets || []).filter((a) => ids.includes(a.assetid)).forEach((a) => {
        const d = desc.get(a.classid + '_' + a.instanceid) || {};
        res[a.assetid] = { contexto: ctx, tradable: d.tradable, marketable: d.marketable,
          avisos: (d.owner_descriptions || []).map((x) => x.value).filter((x) => x && x.trim()) };
      });
    } catch (e) { res['contexto ' + ctx] = 'error: ' + e.message; }
  }
  return res;
}

async function guardarFallo(error, ids, mensajes) {
  try {
    const lista = Array.isArray(ids) ? ids.map(String) : [];
    const skins = lista.map((id) => {
      const i = (csgo.inventory || []).find((x) => x.id === id);
      if (!i) return { id, problema: 'no está en el inventario de CS2' };
      const { attribute, account_id, ...resto } = i;
      return { nombre: datos(i).nombre, coleccion: datos(i).col, ...resto,
        atributos: Object.fromEntries((attribute || []).map((a) => [a.def_index, a.value_bytes ? Buffer.from(a.value_bytes).toString('hex') : a.value])) };
    });
    const fallo = { fecha: new Date().toLocaleString('es-AR'), error, conectado: csgo.haveGCSession,
      itemsEnInventario: (csgo.inventory || []).length, mensajesDeSteam: mensajes, skins, segunSteam: await segunSteam(lista) };
    let todos = [];
    if (fs.existsSync(FALLOS)) {
      try { todos = JSON.parse(fs.readFileSync(FALLOS, 'utf8')); } catch { fs.renameSync(FALLOS, FALLOS + '.roto-' + Date.now()); }
    }
    todos.push(fallo);
    fs.writeFileSync(FALLOS, JSON.stringify(todos, null, 1));
    console.log('Detalle guardado en fallos.json');
  } catch (e) { console.error('No pude guardar el fallo:', e.message); }
}

async function contrato(ids) {
  if (bloqueado) throw new Error('Tenés CS2 abierto. Cerralo y esperá a que diga "Conectado.". No se gastó nada.');
  if (!csgo.haveGCSession) throw new Error('No hay conexión con CS2. Esperá a que diga "Conectado." y probá de nuevo. No se gastó nada.');
  await actualizarBloqueadas(); // por si publicaste alguna recién
  const trabadas = csgo.inventory.filter((i) => ids.includes(i.id) && bloqueadas.has(i.id)).map((i) => datos(i).nombre);
  if (trabadas.length) throw new Error('No se pueden usar porque están a la venta o protegidas: ' + trabadas.join(', ') + '. No se gastó nada; armá el contrato de nuevo.');
  const items = disponibles().map(datos).filter((i) => ids.includes(i.id));
  if (items.length !== 10 || items.some((i) => i.rareza !== items[0].rareza || i.st !== items[0].st)) {
    throw new Error('Se necesitan 10 skins de la misma rareza y tipo.');
  }
  const receta = items[0].rareza - 1 + (items[0].st ? 10 : 0);
  return new Promise((resolve, reject) => {
    const listo = async (usada, ganados) => {
      clearTimeout(timer);
      if (usada === -1) return reject(new Error('Steam rechazó el contrato. El detalle queda en fallos.json.'));
      await new Promise((r) => setTimeout(r, 1500));
      const nuevo = csgo.inventory.find((i) => i.id === ganados[0]);
      const salio = nuevo ? datos(nuevo) : { nombre: 'Item nuevo, revisá tu inventario', img: '' };
      db.historial.push({ fecha: Date.now(), usados: items.map(fotoUsada), salio: { ...foto(salio), id: salio.id, float: salio.float } });
      try { guardar(); } catch (e) { console.error('No pude guardar el historial:', e.message); }
      resolve(salio);
    };
    const timer = setTimeout(() => {
      csgo.removeListener('craftingComplete', listo);
      reject(new Error('Steam no respondió. Revisá el inventario antes de reintentar.'));
    }, 20000);
    csgo.once('craftingComplete', listo);
    const pedido = Craft.fromObject({ recipe_def: receta, craft_items: items.map((i) => String(i.id)) });
    client.sendToGC(730, 1002, {}, Buffer.from(Craft.encode(pedido).finish()));
  });
}

const PAGINA = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Contratos CS2</title>
<style>
:root{color-scheme:light dark;--fondo:#f2f2f7;--tarjeta:#fff;--relleno:rgba(118,118,128,.12);--relleno2:rgba(118,118,128,.2);--pulgar:#fff;--linea:rgba(60,60,67,.14);--txt:#1d1d1f;--sec:#6a6a70;--azul:#0071e3;--vidrio:rgba(255,255,255,.72);
--verde:#1f8a3b;--rojo:#d70015;--naranja:#a85100;--trazoV:#28a745;--trazoR:#ff3b30;--sombra:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.06);--flota:0 12px 48px rgba(0,0,0,.22)}
@media(prefers-color-scheme:dark){:root{--fondo:#000;--tarjeta:#1c1c1e;--relleno:rgba(118,118,128,.24);--relleno2:rgba(118,118,128,.38);--pulgar:#636366;--linea:rgba(84,84,88,.55);--txt:#f5f5f7;--sec:#a1a1a8;--azul:#0a78eb;--vidrio:rgba(28,28,30,.72);
--verde:#30d158;--rojo:#ff6961;--naranja:#ffb340;--trazoV:#30d158;--trazoR:#ff453a;--sombra:none;--flota:0 12px 48px rgba(0,0,0,.7)}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{background:var(--fondo);color:var(--txt);font:14px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;margin:0;padding:0 388px 24px 20px;-webkit-font-smoothing:antialiased}
h2,h3{letter-spacing:-.02em;margin:0}h3{font-size:17px;font-weight:600}
nav{position:sticky;top:0;z-index:5;margin:0 -388px 16px -20px;padding:10px 20px;display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:center;background:var(--vidrio);backdrop-filter:saturate(180%) blur(24px);-webkit-backdrop-filter:saturate(180%) blur(24px);border-bottom:1px solid var(--linea)}
nav strong{font-size:17px;font-weight:600;letter-spacing:-.02em}#msg{margin:0;color:var(--sec);font-size:12px;text-align:right}
button,select,input[type=number],input:not([type]){font:inherit;font-weight:500;min-height:34px;padding:6px 14px;border-radius:10px;border:0;background:var(--relleno);color:var(--txt);transition:background .15s,transform .1s,opacity .15s}
button,select{cursor:pointer}button:hover,select:hover{background:var(--relleno2)}button:active{transform:scale(.97)}
input[type=number],input:not([type]){font-weight:400}input:disabled{opacity:.6}::placeholder{color:var(--sec)}
:focus-visible{outline:3px solid color-mix(in srgb,var(--azul) 55%,transparent);outline-offset:1px}
select{appearance:none;padding-right:32px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='14' fill='none' stroke='%238e8e93' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2 5l3-3 3 3M2 9l3 3 3-3'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 11px center}
option{background:var(--tarjeta);color:var(--txt)}
.seg{display:inline-flex;padding:2px;gap:2px;border-radius:10px;background:var(--relleno)}
.seg button,.seg label{min-height:30px;padding:5px 16px;border-radius:8px;background:none;font-weight:500;font-size:13px;cursor:pointer;transition:background .2s,box-shadow .2s}
.seg .activa,.seg label:has(:checked){background:var(--pulgar);box-shadow:0 1px 4px rgba(0,0,0,.16);font-weight:600}
.seg input{position:absolute;opacity:0;pointer-events:none}.seg label:has(:focus-visible){outline:3px solid var(--azul)}
.switch{display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px}
.switch input{appearance:none;margin:0;width:42px;height:26px;border-radius:99px;background:var(--relleno2);position:relative;cursor:pointer;transition:background .2s;flex:none}
.switch input::after{content:"";position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.25);transition:transform .2s}
.switch input:checked{background:#34c759}.switch input:checked::after{transform:translateX(16px)}
header{display:flex;gap:10px 24px;flex-wrap:wrap;background:var(--tarjeta);padding:14px 16px;border-radius:18px;box-shadow:var(--sombra)}
.grupo{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.grupo small{width:100%;color:var(--sec);font-size:12px}
#mejor,#hacer{background:var(--azul);color:#fff;font-weight:600}#mejor:hover,#hacer:hover{filter:brightness(1.08)}
#mejor:disabled{opacity:.5}
aside{position:fixed;top:72px;right:20px;bottom:20px;width:348px;padding:18px 16px 0;background:var(--tarjeta);border-radius:20px;box-shadow:var(--sombra);overflow-y:auto;font-size:13px;display:flex;flex-direction:column}
aside>*{flex:none}aside h3{margin-bottom:6px}
.pie{position:sticky;bottom:0;margin:auto -16px 0;padding:14px 16px 16px;background:linear-gradient(transparent,var(--tarjeta) 14px)}
#hacer{width:100%;min-height:46px;border-radius:14px;font-size:15px}#hacer:disabled{background:var(--relleno);color:var(--sec);cursor:default;filter:none}
.fila{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--linea);cursor:pointer}.fila:hover{opacity:.65}
#cols{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}#cols input{position:absolute;opacity:0;pointer-events:none}
#cols label{background:var(--tarjeta);box-shadow:var(--sombra);border-radius:99px;padding:6px 14px;font-size:13px;cursor:pointer}
#cols label:has(:checked){background:var(--azul);color:#fff}#cols label:has(:focus-visible){outline:3px solid var(--azul)}
#aviso,#alerta{background:color-mix(in srgb,#ff9f0a 16%,var(--tarjeta));border-radius:14px;padding:12px 16px;margin:0 0 14px}#aviso:empty,#alerta:empty{display:none}
#qr{border-radius:20px;margin-bottom:14px;box-shadow:var(--sombra)}
#grilla{display:grid;grid-template-columns:repeat(auto-fill,minmax(164px,1fr));gap:12px}
.carta{background:var(--tarjeta);border-radius:18px;padding:12px;cursor:pointer;font-size:13px;font-weight:500;box-shadow:var(--sombra);transition:transform .2s,box-shadow .2s}
.carta:hover{transform:translateY(-2px)}.carta{position:relative}.carta.sel{box-shadow:0 0 0 3px var(--r);background:color-mix(in srgb,var(--r) 14%,var(--tarjeta))}.carta.sel::after{content:'✓';position:absolute;top:8px;right:8px;width:24px;height:24px;border-radius:50%;background:var(--txt);color:var(--tarjeta);font-weight:700;line-height:24px;text-align:center}.carta img{width:100%}.carta small{display:block;font-weight:400;color:var(--sec);margin-top:3px}
.tag{--c:#8e8e93;display:inline-block;margin-top:6px;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;white-space:nowrap;background:color-mix(in srgb,var(--c) 18%,transparent);color:color-mix(in srgb,var(--c) 55%,var(--txt))}.fila .tag{margin:0}
.FN{--c:#34c759}.MW{--c:#7cb518}.FT{--c:#0a84ff}.WW{--c:#ff9500}.BS{--c:#ff3b30}
.gana{color:var(--verde)}.pierde{color:var(--rojo)}
.fichas{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:0 0 16px}
.ficha{background:var(--tarjeta);border-radius:16px;padding:12px 14px;box-shadow:var(--sombra)}.ficha small{display:block;color:var(--sec);font-size:12px}.ficha b{font-size:20px;font-weight:600;letter-spacing:-.02em}
aside .fichas,.ordenes .fichas{gap:8px;margin:12px 0;grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}aside .ficha,.ordenes .ficha{background:var(--relleno);box-shadow:none}aside .ficha b{font-size:17px}
.drop{display:flex;gap:10px;align-items:center;background:var(--relleno);border-radius:14px;padding:8px 10px;margin-top:8px}.drop img{width:96px}.drop small{color:var(--sec)}
.drop.g{background:color-mix(in srgb,#34c759 13%,transparent)}.drop.p{background:color-mix(in srgb,#ff3b30 11%,transparent)}
#panel,#inv{display:none}body:is(.est,.inv){padding-right:20px}body:is(.est,.inv) nav{margin-right:-20px}
body.est #panel{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px}body.inv #inv{display:block}
body:is(.est,.inv) :is(header,aside,#cols,#aviso,#grilla,#resultado){display:none}
.tarjeta,.ordenes{background:var(--tarjeta);border-radius:20px;box-shadow:var(--sombra);padding:18px;margin-bottom:16px}.tabla{overflow-x:auto;padding:8px 18px}
.ordenes{align-self:start;font-size:13px}.ordenes h3,.cabGraf{display:flex;justify-content:space-between;align-items:center}
.cabGraf{flex-wrap:wrap;gap:12px;margin-bottom:14px}.cabGraf>div:last-child{display:flex;gap:16px;align-items:center;flex-wrap:wrap}.cabGraf small{color:var(--sec)}#balPer{display:block;font-size:28px;font-weight:700;letter-spacing:-.03em;line-height:1.2}
#grafico{position:relative;display:flex;min-height:60px;color:var(--sec)}#grafico svg{display:block;flex:none}#grafico text{fill:var(--sec);font-size:11px}
.desliza{overflow-x:auto;overflow-y:hidden;flex:1;min-width:0}
.globo{position:absolute;top:0;width:190px;padding:10px 12px;border-radius:14px;background:var(--vidrio);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);box-shadow:var(--flota);color:var(--txt);font-size:12px;pointer-events:none;z-index:3}
.globo img{width:84px;display:block;margin:0 auto 4px}.globo b{display:block}.globo .gana,.globo .pierde{font-size:20px;letter-spacing:-.02em}.globo span{display:block;color:var(--sec)}
.orden{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--linea)}.orden img{width:56px}
.colOrden{margin-top:20px}.colOrden h4{margin:0;font-size:14px;font-weight:600}.colOrden>.tags{margin-bottom:10px}.tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.tags .tag{margin:0}.orden .tag{font-size:11px;font-weight:500}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th{color:var(--sec);font-size:12px;font-weight:500}td,th{padding:9px 10px;text-align:left;font-size:13px}tr+tr td{border-top:1px solid var(--linea)}
td small{display:block;color:var(--sec);font-size:11px}td small.gana{color:var(--verde)}td input[type=number]{width:104px}td button{font-size:12px;min-height:28px;padding:4px 12px;margin:2px;color:var(--azul)}td img{width:64px;display:block}.arma{display:flex;align-items:center;gap:10px}.arma img{flex:none}
#hist tr.vendida td{background:color-mix(in srgb,#34c759 9%,transparent)}#hist .espera{flex:none;width:58px;margin:0;padding:2px 0;font-size:11px;text-align:center}#hist tr.coleccion td{font-weight:600}#verHist{margin:10px 0 6px}
#estadoPrecios{max-width:300px}#actPrecios:disabled{opacity:.5;cursor:default}
.barra{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px}.barra>input,.barra>select{background-color:var(--tarjeta);box-shadow:var(--sombra)}#buscaInv{width:260px}
#tablaInv tr.oculta{opacity:.5}#estadoInv{color:var(--naranja);font-size:13px;margin:0 0 12px}#estadoInv:empty{display:none}
#resultado{position:fixed;inset:0;background:color-mix(in srgb,var(--fondo) 70%,transparent);backdrop-filter:blur(30px) saturate(160%);-webkit-backdrop-filter:blur(30px) saturate(160%);display:flex;flex-direction:column;align-items:center;justify-content:safe center;gap:18px;padding:20px;z-index:10;text-align:center;overflow:auto}
#resultado:empty{display:none}#resultado h2{font-size:34px;font-weight:700}#resultado>button{background:var(--azul);color:#fff;min-height:44px;padding:0 40px;border-radius:99px;font-weight:600}
.mini{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:90vw}.mini img{width:80px;background:var(--tarjeta);border-radius:12px;padding:6px;box-shadow:inset 0 -3px var(--linea)}
.mini img.g{box-shadow:inset 0 -3px var(--trazoV)}.mini img.p{box-shadow:inset 0 -3px var(--trazoR)}
.premio{width:300px;border-radius:26px;padding:20px;box-shadow:var(--flota);cursor:default;animation:entra .6s cubic-bezier(.2,1.3,.4,1)}@keyframes entra{from{transform:scale(.4);opacity:0}}
dialog{width:min(340px,90vw);padding:22px 20px 18px;border:0;border-radius:22px;background:var(--tarjeta);color:var(--txt);box-shadow:var(--flota);text-align:center}dialog::backdrop{background:rgba(0,0,0,.35);backdrop-filter:blur(6px)}
dialog p{margin:8px 0 18px;color:var(--sec);white-space:pre-line;overflow-wrap:anywhere}dialog input{width:100%;margin-bottom:16px}.acc{display:flex;gap:8px}.acc button{flex:1;min-height:42px;border-radius:12px;font-weight:600}
.acc .si{background:var(--azul);color:#fff}.acc .si.peligro{background:#d70015}
@media(max-width:900px){body,body:is(.est,.inv){padding:0 14px 20px}nav,body:is(.est,.inv) nav{margin:0 -14px 14px;padding:10px 14px;grid-template-columns:1fr;justify-items:center;gap:8px}nav strong{display:none}#msg{text-align:center}aside{position:static;width:auto;margin-top:14px;max-height:none}body.est #panel{grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
*{scrollbar-width:thin;scrollbar-color:var(--relleno2) transparent}
@media(prefers-color-scheme:dark){td button{color:#4da3ff}}
img.rz.rz{border-radius:10px;padding:4px;background:color-mix(in srgb,var(--r) 26%,transparent)}
</style>
<nav><strong>Contratos CS2</strong><div class="seg"><button id="t1" class="activa">Contratos</button><button id="t2">Estadísticas</button><button id="t3">Inventario</button></div><p id="msg"></p></nav><p id="alerta"></p><header>
<div class="grupo"><small>Skins</small><select id="grupo"></select><select id="desgaste"><option value="">Todo desgaste</option><option>FN</option><option>MW</option><option>FT</option><option>WW</option><option>BS</option></select><button id="limpiar">Limpiar</button></div>
<div class="grupo"><small>Armar contrato</small><button id="todasft">Todas FT</button><button id="armar">FT + WW</button><button id="mwft">MW + FT</button><button id="mejor">Buscar el mejor</button></div>
<div class="grupo"><small id="estadoPrecios">Precios del mercado</small><button id="actPrecios">Actualizar precios</button></div>
<div class="grupo"><small>Comisión</small><select id="tipo"><option value="steam">Steam (15%)</option><option value="custom">Personalizada</option></select><input id="com" type="number" min="0" max="100" value="0" style="width:76px" hidden></div>
</header>
<aside><h3 id="cuenta">Para el contrato</h3><div id="lista"></div><div id="prev"></div><div class="pie"><button id="hacer" disabled>Hacer contrato (0/10)</button></div></aside>
<div id="panel"><div><div id="stats"></div><section class="tarjeta"><div class="cabGraf"><div><small>Balance del período</small><b id="balPer"></b></div><div><label class="switch"><input type="checkbox" id="verArmas"> Ver armas</label><div class="seg" id="periodo"><label><input type="radio" name="periodo" value="semana">Semana</label><label><input type="radio" name="periodo" value="mes" checked>Mes</label><label><input type="radio" name="periodo" value="anio">Año</label></div></div></div><div id="grafico"></div></section><section class="tarjeta tabla"><div class="seg" id="verHist"><label><input type="radio" name="verHist" value="contrato" checked>Por contrato</label><label><input type="radio" name="verHist" value="coleccion">Por colección</label></div><table id="hist"></table></section></div><div class="ordenes"><h3>Mis order buys <button id="recargar" title="Actualizar" aria-label="Actualizar órdenes">↻</button></h3><div id="ordenes"></div></div></div>
<div id="inv"><div id="statsInv"></div><div class="barra"><input id="buscaInv" placeholder="Buscar item"><select id="ordenInv"><option value="valor">Mayor valor</option><option value="compra">Mayor compra</option><option value="gana">Más ganancia</option><option value="pierde">Más pérdida</option><option value="nombre">Nombre</option></select><button id="recargarInv" title="Actualizar precios" aria-label="Actualizar precios">↻</button><label id="etOcultas" class="switch"><input type="checkbox" id="verOcultas"> <span id="cuantasOcultas"></span></label></div><p id="estadoInv"></p><section class="tarjeta tabla"><table id="tablaInv"></table></section></div>
<div id="cols"></div><p id="aviso"></p><img id="qr" hidden><div id="resultado"></div><div id="grilla"></div>
<script>
var R=['','Consumer Grade','Industrial Grade','Mil-Spec','Restricted','Classified'];
var CR=['','#b0c3d9','#5e98d9','#4b69ff','#8847ff','#d32ce6','#eb4b4b'];
// Fondo suave con el color de la rareza
function fondo(m,c){if(c){m.classList.add('rz');m.style.setProperty('--r',c)}}
// El color de la rareza, mezclado con el del texto para que se lea en claro y en oscuro
function tinta(k){return 'color-mix(in srgb,'+(CR[parseInt(k)]||'gray')+' 65%,var(--txt))'}
function pintarRareza(){$('grupo').style.color=tinta($('grupo').value);$('grupo').style.fontWeight='600'}
var LARGO={FN:'Factory New',MW:'Minimal Wear',FT:'Field-Tested',WW:'Well-Worn',BS:'Battle-Scarred'};
function enMercado(n,st,w){return (st?'StatTrak™ ':'')+n+' ('+LARGO[w]+')'}
// Lo que pagaste; si no hay compra registrada, lo que te darían hoy al venderla
function costo(i){return i.compra!==null?i.compra:i.hoy===null?undefined:i.hoy*factor()}
var mercado={},precios={},historial=[],items=[],salidas={},sel=new Set(),cols=new Set(),firma='',trabajando=false;
function desgaste(f){return f<0.07?'FN':f<0.15?'MW':f<0.38?'FT':f<0.45?'WW':'BS'}
function norm(i){return (i.float-i.min)/(i.max-i.min)}
function posibles(i){return salidas[i.col+'|'+i.rareza]||[]}
function delGrupo(){return items.filter(function(i){return clave(i)===$('grupo').value})}
function colecciones(){
  var c={};delGrupo().forEach(function(i){c[i.col]=(c[i.col]||0)+1});
  $('cols').replaceChildren.apply($('cols'),Object.keys(c).sort().map(function(n){
    var l=document.createElement('label'),x=document.createElement('input');
    x.type='checkbox';x.checked=cols.has(n);
    x.onchange=function(){if(x.checked)cols.add(n);else cols.delete(n);pintar()};
    l.append(x,(n||'Sin colección')+' ('+c[n]+')');return l
  }))
}
// Steam suma el 15% sobre lo que cobra el vendedor, por eso se divide
function factor(){return $('tipo').value==='steam'?1/1.15:1-Number($('com').value)/100}
function evaluar(e){
  var a=0,p={},gasto=0,esperado=0,prob=0,faltan=0;
  e.forEach(function(i){
    a+=norm(i)/10;
    var c=costo(i);
    if(c===undefined)faltan++;else gasto+=c
  });
  e.forEach(function(i){var o=posibles(i);o.forEach(function(s){
    if(!p[s.nombre])p[s.nombre]={s:s,p:0,st:i.st};p[s.nombre].p+=0.1/o.length})});
  var filas=Object.keys(p).map(function(n){
    var x=p[n],f=x.s.min+a*(x.s.max-x.s.min),k=enMercado(n,x.st,desgaste(f)),v=mercado[k]==null?undefined:mercado[k];
    return {n:n,p:x.p,f:f,k:k,v:v,img:x.s.img,color:x.s.color}
  });
  filas.forEach(function(x){
    if(x.v===undefined){faltan++;return}
    esperado+=x.p*x.v*factor();if(x.v*factor()>gasto)prob+=x.p
  });
  return {filas:filas,costo:gasto,esperado:esperado,prob:prob,faltan:faltan}
}
function plata(d){return (d>=0?'+ $ ':'- $ ')+Math.abs(d).toFixed(2)}
function porciento(d,c){return c>0?(d>=0?'+ ':'- ')+Math.abs(d/c*100).toFixed(1)+'%':'-'}
function color(d){return d>=0?'gana':'pierde'}
function fichas(l){
  var c=document.createElement('div');c.className='fichas';
  l.forEach(function(x){var d=document.createElement('div'),t=document.createElement('small'),v=document.createElement('b');
    d.className='ficha';t.textContent=x[0];v.textContent=x[1];v.className=x[2]||'';d.append(t,v);c.appendChild(d)});
  return c
}
function cifras(r){
  var v=r.filas.map(function(x){return x.v*factor()-r.costo});
  var d=r.esperado-r.costo,max=Math.max.apply(null,v),min=Math.min.apply(null,v);
  return [['Ganancia promedio',plata(d),color(d)],['Ganancia en %',porciento(d,r.costo),color(d)],['Costo','$ '+r.costo.toFixed(2)],
    ['MaxWin',plata(max),color(max)],['MinWin',plata(min),color(min)]]
}
function resumen(r){
  if(r.faltan)return 'Faltan '+r.faltan+' precios del mercado.';
  return cifras(r).map(function(x){return x[0]+' '+x[1]}).join(' · ')+'.'
}
function prever(){
  var e=items.filter(function(i){return sel.has(i.id)});
  if(e.length!==10){$('prev').replaceChildren();return}
  var r=evaluar(e),t;
  if(r.faltan){t=document.createElement('p');t.textContent=resumen(r)}else t=fichas(cifras(r));
  $('prev').replaceChildren.apply($('prev'),[t].concat(r.filas.map(function(x){
    var d=document.createElement('div'),t=document.createElement('div'),m=document.createElement('img'),g=document.createElement('b'),b=document.createElement('small');
    d.className='drop';m.src=x.img||'';fondo(m,x.color);t.textContent=x.n+' · '+(x.p*100).toFixed(1)+'% · '+desgaste(x.f)+' '+x.f.toFixed(4);
    g.style.display='block';
    if(x.v!==undefined&&e.every(function(i){return costo(i)!==undefined})){
      var dif=x.v*factor()-r.costo;d.classList.add(dif>=0?'g':'p');g.className=dif>=0?'gana':'pierde';
      g.textContent=plata(dif)+' ('+porciento(dif,r.costo)+')'
    }
    b.textContent=x.v===undefined?'Sin precio en el mercado':'Mercado: $ '+x.v.toFixed(2);
    t.append(g,b);d.append(m,t);return d
  })))
}
// Elige n skins "buenas" y 10-n de relleno, con los floats más altos que todavía respetan el tope
function intentar(n,pool,tope,bueno,relleno){
  var lim=1;pool.forEach(function(i){posibles(i).forEach(function(s){lim=Math.min(lim,(tope-s.min)/(s.max-s.min))})});
  var A=pool.filter(function(i){return desgaste(i.float)===bueno}),B=pool.filter(function(i){return desgaste(i.float)===relleno});
  if(A.length<n||B.length<10-n)return null;
  var e=A.slice(0,n).concat(B.slice(0,10-n)),suma=e.reduce(function(t,i){return t+norm(i)},0);
  if(suma>lim*10)return null;
  for(;;){
    var mejor=null;
    e.forEach(function(v,k){(desgaste(v.float)===bueno?A:B).forEach(function(c){
      var g=norm(c)-norm(v);
      if(g>0.000001&&e.indexOf(c)<0&&suma+g<=lim*10&&(!mejor||g>mejor.g))mejor={k:k,c:c,g:g}
    })});
    if(!mejor)return e;
    e[mejor.k]=mejor.c;suma+=mejor.g
  }
}
// Skins utilizables de un grupo, separadas por colección y ordenadas por float
function porCol(g){
  var c={};
  items.filter(function(i){return clave(i)===g&&posibles(i).length}).sort(function(a,b){return norm(a)-norm(b)})
    .forEach(function(i){(c[i.col]=c[i.col]||[]).push(i)});
  return c
}
function pares(n){var r=[];n.forEach(function(a,x){r.push([a]);n.slice(x+1).forEach(function(b){r.push([a,b])})});return r}
function ordenar(l){return l.sort(function(a,b){return norm(a)-norm(b)})}
// De varios candidatos se queda con el de mayor ganancia esperada (si hay precios)
function elegir(lista){
  var m=null;
  lista.forEach(function(e){var r=evaluar(e),d=r.faltan?-1e12:r.esperado-r.costo;if(!m||d>m.d)m={e:e,d:d,r:r}});
  return m
}
function usar(e,texto){
  $('grupo').value=clave(e[0]);cols=new Set(e.map(function(i){return i.col}));colecciones();
  sel=new Set(e.map(function(i){return i.id}));$('desgaste').value='';$('aviso').textContent=texto;pintar()
}
function fallo(t){sel.clear();$('aviso').textContent=t;pintar()}
function candidatos(n,tope,bueno,relleno){
  var c=porCol($('grupo').value),grupos=cols.size?[Array.from(cols)]:pares(Object.keys(c));
  return grupos.map(function(g){
    return intentar(n,ordenar([].concat.apply([],g.map(function(x){return c[x]||[]}))),tope,bueno,relleno)
  }).filter(Boolean)
}
function armar(){
  var n=2;
  for(var k=n;k<=Math.min(n+1,10);k++){
    var m=elegir(candidatos(k,0.3799,'FT','WW'));
    if(!m)continue;
    if(k>n&&!m.r.faltan&&m.d<=0)return fallo('Con '+n+' FT no sale, y con '+k+' no es rentable. '+resumen(m.r));
    return usar(m.e,'Armado con '+k+' FT y '+(10-k)+' WW.'+(m.r.faltan?' Faltan precios para saber si conviene.':''))
  }
  fallo('No pude armar un FT seguro con '+n+' ni con '+(n+1)+' FT.')
}
// Las 10 FT: la combinación con mayor ganancia promedio, en las colecciones marcadas o en todas
function todasFT(){
  var l=delGrupo().filter(function(i){return desgaste(i.float)==='FT'&&posibles(i).length&&(!cols.size||cols.has(i.col))});
  if(l.length<10)return fallo('Necesitás 10 skins FT que sirvan para contrato; hay '+l.length+(cols.size?' en las colecciones marcadas.':'.'));
  var m=mejorDeGrupo(l.filter(function(i){return costo(i)!==undefined}),{});
  if(m)return usar(m.e,'Armado con 10 FT. '+(m.d>0?'':'Ninguna combinación es rentable; esta es la que menos pierde. ')+resumen(evaluar(m.e)));
  usar(ordenar(l).slice(0,10),'Armado con las 10 FT de menor float ajustado. Faltan precios para saber si conviene.')
}
function mwft(){
  for(var k=1;k<=10;k++){
    var m=elegir(candidatos(k,0.1499,'MW','FT'));
    if(m)return usar(m.e,'Armado con '+k+' MW y '+(10-k)+' FT: todos los resultados salen MW o mejor.'+(m.r.faltan?' Faltan precios.':''))
  }
  fallo('No hay una mezcla de MW y FT que dé MW seguro.')
}
// Busca en la rareza elegida entre todas las combinaciones de 10 de un grupo la de mayor ganancia promedio.
// Lo que vale cada resultado solo cambia cuando el float promedio cruza un desgaste: se parte en esos tramos y,
// en cada uno, cada skin aporta un valor fijo. Se guarda el mejor valor por cantidad de skins y suma de floats.
function mejorDeGrupo(l,faltan){
  var N=l.map(norm),orden=N.slice().sort(function(a,b){return a-b}),PASO=0.002,B=Math.ceil(10/PASO)+2,mejor=null;
  function media(v){return v.reduce(function(t,x){return t+x},0)/10}
  var min=media(orden.slice(0,10)),max=media(orden.slice(-10)),cortes={};
  l.forEach(function(i){posibles(i).forEach(function(s){[0.07,0.15,0.38,0.45].forEach(function(t){
    var a=(t-s.min)/(s.max-s.min);if(a>min&&a<max)cortes[a]=a})})});
  var bordes=[min-0.001].concat(Object.keys(cortes).map(function(k){return cortes[k]}).sort(function(a,b){return a-b}),[max+0.001]);
  for(var t=0;t<bordes.length-1;t++){
    var lo=(bordes[t]+0.000001)*10,hi=(bordes[t+1]-0.000001)*10,medio=(lo+hi)/20,porC={},I=[],V=[];
    if(hi<=lo)continue;
    l.forEach(function(i,j){
      var c=i.col;
      if(!(c in porC)){
        var o=posibles(i),suma=0;
        o.forEach(function(s){var n=enMercado(s.nombre,i.st,desgaste(s.min+medio*(s.max-s.min))),v=mercado[n];
          if(v==null){faltan[n]=1;suma=NaN}else suma+=v*factor()/o.length});
        porC[c]=suma
      }
      if(!isNaN(porC[c])){I.push(j);V.push(porC[c]/10-costo(i))}
    });
    var n=I.length;if(n<10)continue;
    var techo=V.slice().sort(function(a,b){return b-a}).slice(0,10).reduce(function(a,b){return a+b},0);
    if(mejor&&techo<=mejor.d+0.000001)continue;
    var val=[],sum=[],prev=new Int16Array(n*11*B).fill(-1);
    for(var c=0;c<=10;c++){val.push(new Float64Array(B).fill(-Infinity));sum.push(new Float64Array(B))}
    val[0][0]=0;
    for(var j=0;j<n;j++){
      var x=N[I[j]],v=V[j];
      for(c=Math.min(j,9);c>=0;c--){
        var va=val[c],sa=sum[c],vb=val[c+1],sb=sum[c+1],base=(j*11+c+1)*B;
        for(var b=0;b<B;b++){
          if(va[b]===-Infinity)continue;
          var s=sa[b]+x;if(s>hi)continue;
          var d=Math.floor(s/PASO);
          if(va[b]+v>vb[d]){vb[d]=va[b]+v;sb[d]=s;prev[base+d]=b}
        }
      }
    }
    var fin=-1;
    for(b=0;b<B;b++)if(val[10][b]>-Infinity&&sum[10][b]>=lo&&(fin<0||val[10][b]>val[10][fin]+0.000001))fin=b;
    if(fin<0||(mejor&&val[10][fin]<=mejor.d))continue;
    var e=[],d2=val[10][fin];
    for(j=n-1,c=10,b=fin;c>0;j--){var p=prev[(j*11+c)*B+b];if(p>=0){e.push(l[I[j]]);b=p;c--}}
    mejor={e:e,d:d2}
  }
  return mejor
}
// Los precios nuevos van apareciendo solos, a medida que Steam los da
async function actualizarPrecios(){
  $('actPrecios').disabled=true;$('estadoPrecios').textContent='Actualizando...';
  try{await fetch('/actualizar-inventario',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({forzar:true,contratos:true})})}catch(x){}
  cargar()
}
async function buscarMejor(){
  var boton=$('mejor'),faltan={},sinCosto=0,mejor=null,r,elegida=$('grupo').value,rareza=R[parseInt(elegida)]+(elegida.indexOf('st')>0?' StatTrak':'');
  if(!elegida)return fallo('Todavía no se cargaron tus skins.');
  boton.disabled=true;
  try{
    // Primero se ponen al día las compras y los precios del mercado
    $('aviso').textContent='Actualizando compras y precios del mercado...';
    await fetch('/actualizar-inventario',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    for(;;){
      r=await (await fetch('/estado')).json();
      if(!r.inventario.trabajando)break;
      $('aviso').textContent=r.inventario.estado+' Cuando termine busco el mejor contrato.';
      await new Promise(function(ok){setTimeout(ok,1500)})
    }
    await cargar();
    $('aviso').textContent='Probando combinaciones...';
    var l=items.filter(function(i){return clave(i)===elegida&&posibles(i).length});
    sinCosto=l.length;l=l.filter(function(i){return costo(i)!==undefined});sinCosto-=l.length;
    if(l.length<10)return fallo('Necesitás 10 skins '+rareza+' que sirvan para contrato y tengan precio; hay '+l.length+'.');
    await new Promise(function(ok){setTimeout(ok,20)}); // deja que se vea el aviso
    mejor=mejorDeGrupo(l,faltan);
    var sin=Object.keys(faltan),nota=(sin.length?' Sin precio en el mercado: '+sin.slice(0,5).join(', ')+(sin.length>5?' y '+(sin.length-5)+' más':'')+'; no conté los contratos que podían dar eso.':'')+
      (sinCosto?' Dejé afuera '+sinCosto+' skins sin compra ni precio.':'')+(r.inventario.error?' '+r.inventario.error:'');
    if(!mejor)return fallo('No encontré ningún contrato '+rareza+' con todos los precios.'+nota);
    var est=mejor.e.filter(function(i){return i.compra===null}).length;
    usar(mejor.e,(mejor.d>0?'Mejor contrato '+rareza+'. ':'Ningún contrato '+rareza+' es rentable; este es el que menos pierde. ')+resumen(evaluar(mejor.e))+
      (est?' '+est+' de las 10 no tienen compra registrada: cuento lo que te darían hoy por ellas.':'')+nota)
  }catch(x){fallo('No pude buscar: '+x.message)}finally{boton.disabled=false}
}
function $(id){return document.getElementById(id)}
function clave(i){return i.rareza+(i.st?'-st':'')}
function carta(i){
  var d=document.createElement('div');d.className='carta'+(sel.has(i.id)?' sel':'');
  if(i.img){var m=document.createElement('img');m.src=i.img;fondo(m,CR[i.rareza]);d.appendChild(m)}
  d.style.setProperty('--r',CR[i.rareza]||'#8e8e93');
  var t=document.createElement('div');
  t.textContent=i.nombre+(i.st?' (StatTrak)':'');
  d.appendChild(t);
  if(i.id){var n=document.createElement('small');n.textContent='ID '+i.id;d.appendChild(n)}
  if(i.float!==undefined){var g=document.createElement('span');g.className='tag '+desgaste(i.float);
    g.textContent=desgaste(i.float)+' · '+i.float.toFixed(4);d.appendChild(g);
    if(i.compra!==undefined){var b=document.createElement('small');
      var falta=i.deContrato?'De contrato':i.buscando?'Buscando compra':'Sin compra';
      b.textContent=i.compra!==null?(i.deContrato?'Costo de contrato: $ ':'Compra: $ ')+i.compra.toFixed(2):i.hoy===null?falta+', sin precio':falta+', vale $ '+i.hoy.toFixed(2);d.appendChild(b)}}
  return d
}
// Ventanita de aviso: devuelve null si se cancela, y si no lo escrito (o true)
function dialogo(o){
  return new Promise(function(ok){
    var d=document.createElement('dialog'),f=document.createElement('form'),t=document.createElement('h3'),p=document.createElement('p'),e=document.createElement('input'),acc=document.createElement('div'),no=document.createElement('button'),si=document.createElement('button');
    f.method='dialog';t.textContent=o.titulo;p.textContent=o.texto||'';acc.className='acc';
    no.type='button';no.textContent='Cancelar';no.onclick=function(){d.close()};
    si.value='si';si.textContent=o.accion||'Aceptar';si.className='si'+(o.peligro?' peligro':'');
    if(o.cancelar)acc.appendChild(no);acc.appendChild(si);f.append(t,p);
    if(o.entrada!==undefined){e.value=o.entrada;e.inputMode='decimal';f.appendChild(e)}
    f.appendChild(acc);d.appendChild(f);document.body.appendChild(d);
    d.onclose=function(){d.remove();ok(d.returnValue!=='si'?null:o.entrada!==undefined?e.value:true)};
    d.showModal();(o.entrada!==undefined?e:o.cancelar?no:si).focus()
  })
}
function avisar(t){return dialogo({titulo:'Atención',texto:t})}
async function ponerPrecio(k){
  var t=await dialogo({titulo:'Precio',texto:k,entrada:precios[k]===undefined?'':precios[k],cancelar:true,accion:'Guardar'});
  if(t===null||t.trim()==='')return;
  var v=Number(t.replace(',','.'));
  if(!(v>=0)){avisar('Escribí solo un número, sin separador de miles.');return}
  await fetch('/precio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({k:k,v:v})});
  cargar()
}
// Si ya se vendió, lo que Steam pagó de verdad; si no, el precio estimado menos la comisión
function recibido(x){return x.vendido?x.vendido.neto:(x.precio||0)*factor()}
// Cartelito con lo que falta para poder vender: 1D 6H, 4H o 35M
function falta(ms){
  var m=Math.ceil(ms/60000),d=Math.floor(m/1440),h=Math.floor(m%1440/60);
  return d?d+'D'+(h?' '+h+'H':''):h?h+'H':m+'M'
}
function ponerEspera(e){
  var t=Number(e.dataset.libera),listo=t<=Date.now();
  e.className='espera tag '+(listo?'FN':'WW');e.textContent=listo?'Lista':falta(t-Date.now());
  e.title=listo?'Ya se puede vender':'Se puede vender desde el '+new Date(t).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})
}
function espera(x){
  var e=document.createElement('span');e.className='espera';
  if(x.enVenta){e.className='espera tag FT';e.textContent='En venta';e.title='Publicada en el mercado'}
  else if(x.libera){e.dataset.libera=x.libera;ponerEspera(e)}
  return e
}
setInterval(function(){document.querySelectorAll('.espera[data-libera]').forEach(ponerEspera)},30000);
var abiertas=new Set(); // colecciones desplegadas en el historial
// Una fila por colección (la del arma que salió) con sus totales; al tocarla se ven sus contratos
function porColeccion(cs){
  var l=[];
  Object.keys(cs).sort(function(a,b){return (cs[b].r-cs[b].g)-(cs[a].r-cs[a].g)}).forEach(function(k){
    var c=cs[k],tr=document.createElement('tr'),b=document.createElement('button'),d=c.r-c.g,ver=abiertas.has(k);
    b.textContent=(ver?'▾ ':'▸ ')+(k||'Sin colección');b.setAttribute('aria-expanded',ver);
    b.onclick=function(){if(ver)abiertas.delete(k);else abiertas.add(k);estadisticas()};
    [b,c.filas.length+(c.filas.length===1?' contrato':' contratos'),'$ '+c.g.toFixed(2),c.vendidas+(c.vendidas===1?' vendida':' vendidas'),'$ '+c.r.toFixed(2),
     c.n?d.toFixed(2)+' ('+porciento(d,c.g)+')':'faltan precios'].forEach(function(t,j){
      var td=document.createElement('td');td.append(t);if(j===5&&c.n)td.className=color(d);tr.appendChild(td)});
    tr.className='coleccion';l.push(tr);if(ver)l=l.concat(c.filas)
  });
  return l
}
function estadisticas(){
  var g=0,vendidas=0,vendido=0,r=0,n=0,gan=0,cs={},porCol=document.querySelector('#verHist :checked').value==='coleccion',filas=[],puntos=[0],contratos=[null];
  historial.forEach(function(h){
    var venta=h.salio.precio,falta=venta===null||h.usados.some(function(x){return x.precio===null});
    var c=h.usados.reduce(function(t,x){return t+(x.precio||0)},0),v=recibido(h.salio);
    if(h.salio.vendido){vendidas++;vendido+=h.salio.vendido.neto}
    var k=h.salio.col||'',cc=cs[k]=cs[k]||{g:0,r:0,n:0,vendidas:0,filas:[]};
    if(h.salio.vendido)cc.vendidas++;if(!falta){cc.n++;cc.g+=c;cc.r+=v}
    if(!falta){n++;g+=c;r+=v;if(v>c)gan++;puntos.push(r-g);contratos.push(h)}
    var tr=document.createElement('tr');if(h.salio.vendido)tr.className='vendida';
    [new Date(h.fecha).toLocaleString('es-AR'),h.salio.k.replace('|',' '),falta?'faltan precios':'$ '+c.toFixed(2),
     venta===null?'':'$ '+venta.toFixed(2),venta===null?'':'$ '+v.toFixed(2),falta?'':(v-c).toFixed(2)].forEach(function(t,j){
      var td=document.createElement('td');td.textContent=t;
      if(j===1&&h.salio.img){var m=document.createElement('img'),arma=document.createElement('div');arma.className='arma';m.src=h.salio.img;m.alt='';m.loading='lazy';fondo(m,h.salio.color);arma.append(espera(h.salio),m,t);td.replaceChildren(arma)}
      if(j===3){var inp=document.createElement('input');inp.type='number';inp.min=0;inp.step='0.01';inp.value=venta===null?'':venta;
        inp.onchange=function(){if(inp.value!=='')guardarVenta(h.fecha,Number(inp.value))};
        var nota=document.createElement('small'),ven=h.salio.vendido;inp.disabled=!!ven;nota.style.display='block';nota.className=ven?'gana':'';
        nota.textContent=ven?'Vendida el '+new Date(ven.fecha).toLocaleDateString('es-AR'):'Estimado, sin vender';td.replaceChildren(inp,nota)}if(j===5&&!falta)td.className=v>=c?'gana':'pierde';tr.appendChild(td)});
    var faltan=h.usados.concat(h.salio).filter(function(x){return x.precio===null&&x.k.indexOf('|')>0});
    if(faltan.length){var b=document.createElement('button');b.textContent='Completar';b.onclick=function(){ponerPrecio(faltan[0].k)};tr.appendChild(b)}
    filas.unshift(tr);cc.filas.unshift(tr)
  });
  var cab=document.createElement('tr');
  (porCol?['Colección','Contratos','Costo','Vendidas','Recibís','Resultado']:['Fecha','Salió','Costo','Precio de venta','Recibís','Resultado']).forEach(function(t){var th=document.createElement('th');th.textContent=t;cab.appendChild(th)});
  $('hist').replaceChildren.apply($('hist'),[cab].concat(porCol?porColeccion(cs):filas));
  graficar(puntos,contratos);
  $('stats').replaceChildren(fichas([
    ['Balance',plata(r-g),color(r-g)],['Gastado','$ '+g.toFixed(2)],['Recibido','$ '+r.toFixed(2)],
    ['Rendimiento',(g?((r-g)/g*100).toFixed(1):'0')+'%',color(r-g)],
    ['Con ganancia',gan+' de '+n],['Vendidas',vendidas+' de '+historial.length],['Vendido hasta ahora','$ '+vendido.toFixed(2)]
  ]))
}
// Balance acumulado: arriba de la línea punteada vas ganando
async function verOrdenes(){
  $('ordenes').textContent='Cargando...';
  try{
    var r=await (await fetch('/ordenes')).json();
    if(r.error){$('ordenes').textContent=r.error;return}
    if(!r.ordenes.length){$('ordenes').textContent='No tenés órdenes de CS2 activas.';return}
    var total=0,moneda='$ ',cs={},W=['FN','MW','FT','WW','BS',''];
    r.ordenes.forEach(function(o){
      var q=Number(o.quantity),resta=Number(o.quantity_remaining),precio=Number(o.price)/100;
      moneda=Number(o.wallet_currency)===1?'US$ ':'$ ';total+=precio*resta;
      var c=cs[o.col]=cs[o.col]||{suma:{},skins:{}},w=c.suma[o.desgaste]=c.suma[o.desgaste]||[0,0];
      w[0]+=q-resta;w[1]+=q;
      (c.skins[o.skin]=c.skins[o.skin]||[]).push({o:o,t:(q-resta)+'/'+q+' '+o.desgaste+' · $ '+precio.toFixed(2)})
    });
    function etiqueta(w,t){var e=document.createElement('span');e.className='tag '+w;e.textContent=t;return e}
    // Una sección por colección: arriba lo comprado por desgaste, abajo el detalle de cada skin
    var filas=Object.keys(cs).sort(function(a,b){return !a-!b||a.localeCompare(b)}).map(function(k){
      var c=cs[k],g=document.createElement('section'),h=document.createElement('h4'),s=document.createElement('div');
      g.className='colOrden';s.className='tags';h.textContent=k||'Sin colección';
      W.forEach(function(w){if(c.suma[w])s.appendChild(etiqueta(w,c.suma[w].join('/')+' '+w))});
      g.append(h,s);
      Object.keys(c.skins).sort().forEach(function(n){
        var l=c.skins[n].sort(function(a,b){return W.indexOf(a.o.desgaste)-W.indexOf(b.o.desgaste)});
        var d=document.createElement('div'),m=document.createElement('img'),t=document.createElement('div'),x=document.createElement('div'),y=document.createElement('div');
        d.className='orden';m.src=l[0].o.img;m.alt='';fondo(m,l[0].o.color);x.textContent=n;y.className='tags';
        l.forEach(function(i){y.appendChild(etiqueta(i.o.desgaste,i.t))});
        t.append(x,y);d.append(m,t);g.appendChild(d)
      });
      return g
    });
    var f=document.createElement('div');f.appendChild(fichas([['Total pendiente en órdenes',moneda+total.toFixed(2)]]));
    $('ordenes').replaceChildren.apply($('ordenes'),[f].concat(filas))
  }catch(x){$('ordenes').textContent='No pude consultar las órdenes.'}
}
function nodo(t,a){var n=document.createElementNS('http://www.w3.org/2000/svg',t);for(var k in a)n.setAttribute(k,a[k]);return n}
var ultimoGrafico=[[0],[null]],corrido=null; // corrido: dónde lo dejaste al deslizar; null = pegado al final
function graficar(todos,contratos){ultimoGrafico=[todos,contratos];dibujar()}
// Cada contrato del período elegido es un punto; el balance arranca en 0
function dibujar(){
  var todos=ultimoGrafico[0],contratos=ultimoGrafico[1],caja=$('grafico'),EJE=62,ancho=caja.clientWidth-EJE;
  if(ancho<=0)return; // pestaña cerrada: se dibuja al abrirla
  var dias={semana:7,mes:30,anio:365}[document.querySelector('#periodo :checked').value],desde=Date.now()-dias*86400000,p=[0],hs=[null];
  todos.slice(1).forEach(function(v,j){
    if(contratos[j+1].fecha<desde)return;
    p.push(p[p.length-1]+v-todos[j]);hs.push(contratos[j+1])
  });
  var n=p.length-1,total=p[n],armas=$('verArmas').checked;
  $('balPer').textContent=n?plata(total):'-';$('balPer').className=n?color(total):'';
  if(!n){caja.textContent='No hay contratos con todos los precios en este período.';return}
  // Con las armas a la vista cada punto necesita su lugar: si no entran, el gráfico se desliza de costado
  var borde=armas?28:14,W=Math.max(ancho,borde*2+n*(armas?40:10)),paso=(W-borde*2)/n;
  var iw=Math.min(50,paso-6),ih=iw*0.75,arriba=armas?ih+18:14,ALTO=220,H=arriba+ALTO+30;
  var max=Math.max.apply(null,p),min=Math.min.apply(null,p),rango=max-min||1;
  var base=Math.pow(10,Math.floor(Math.log10(rango/4))),marca=[1,2,5,10].map(function(m){return m*base}).find(function(m){return rango/m<=5});
  function y(v){return arriba+(max-v)/rango*ALTO}
  function x(i){return borde+i*paso}
  var eje=nodo('svg',{width:EJE,height:H}),s=nodo('svg',{width:W,height:H,role:'img','aria-label':'Balance acumulado del período: '+plata(total)}),trazo=total>=0?'var(--trazoV)':'var(--trazoR)';
  for(var k=Math.ceil(min/marca-0.001);k*marca<=max+marca*0.001;k++){
    var v=k*marca,t=nodo('text',{x:EJE-8,y:y(v)+4,'text-anchor':'end'});t.textContent='$ '+v.toFixed(marca<1?2:0);eje.appendChild(t);
    s.appendChild(nodo('line',{x1:0,x2:W,y1:y(v),y2:y(v),stroke:k?'var(--linea)':'var(--sec)','stroke-dasharray':k?'none':'4'}))
  }
  var linea=p.map(function(v,i){return x(i)+','+y(v)}).join(' ');
  s.appendChild(nodo('polygon',{points:x(0)+','+y(0)+' '+linea+' '+x(n)+','+y(0),fill:trazo,opacity:0.12}));
  s.appendChild(nodo('polyline',{points:linea,fill:'none',stroke:trazo,'stroke-width':2.5,'stroke-linejoin':'round','stroke-linecap':'round'}));
  var guia=nodo('line',{y1:arriba-6,y2:arriba+ALTO,stroke:'var(--sec)',visibility:'hidden'});s.appendChild(guia);
  if(armas)hs.forEach(function(h,i){
    if(!h||!h.salio.img)return;
    var py=y(p[i])-ih-9;
    var m=nodo('image',{x:x(i)-iw/2+2,y:py+2,width:iw-4,height:ih-4});m.setAttribute('href',h.salio.img);s.appendChild(m)
  });
  p.forEach(function(v,i){s.appendChild(nodo('circle',{cx:x(i),cy:y(v),r:4.5,fill:trazo,stroke:'var(--tarjeta)','stroke-width':2}))});
  // La fecha se escribe solo cuando cambia el día
  var dia='',ultimo=-99;
  hs.forEach(function(h,i){
    if(!h)return;
    var f=new Date(h.fecha).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit'});
    if(f===dia||x(i)-ultimo<42)return;
    var t=nodo('text',{x:x(i),y:H-6,'text-anchor':'middle'});t.textContent=f;s.appendChild(t);dia=f;ultimo=x(i)
  });
  var d=document.createElement('div'),g=document.createElement('div');d.className='desliza';g.className='globo';g.hidden=true;d.appendChild(s);
  s.onpointermove=s.onpointerdown=function(e){
    var i=Math.max(1,Math.min(n,Math.round((e.clientX-s.getBoundingClientRect().left-borde)/paso))),h=hs[i],dif=p[i]-p[i-1];
    guia.setAttribute('x1',x(i));guia.setAttribute('x2',x(i));guia.setAttribute('visibility','visible');
    var a=document.createElement('b'),r=document.createElement('b'),b=document.createElement('span'),c=document.createElement('span');
    a.textContent=h.salio.k.replace('|FN',' · FN').replace('|MW',' · MW').replace('|FT',' · FT').replace('|WW',' · WW').replace('|BS',' · BS');
    r.textContent=plata(dif);r.className=color(dif);b.textContent='Balance: '+plata(p[i]);c.textContent=new Date(h.fecha).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'});
    g.replaceChildren(a,r,b,c);
    if(h.salio.img){var m=document.createElement('img');m.src=h.salio.img;m.alt='';g.prepend(m)}
    g.hidden=false;
    var px=EJE+x(i)-d.scrollLeft;g.style.left=(px+206>caja.clientWidth?Math.max(0,px-206):px+16)+'px'
  };
  s.onpointerleave=function(){g.hidden=true;guia.setAttribute('visibility','hidden')};
  d.onscroll=function(){s.onpointerleave();corrido=d.scrollLeft+d.clientWidth<d.scrollWidth-4?d.scrollLeft:null};
  caja.replaceChildren(eje,d,g);d.scrollLeft=corrido===null?d.scrollWidth:corrido
}
async function guardarVenta(fecha,v){
  await fetch('/venta',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fecha:fecha,v:v})});cargar()
}
function mostrarResultado(r){
  var mini=document.createElement('div');mini.className='mini';
  historial.slice(0,-1).slice(-10).forEach(function(h){
    var m=document.createElement('img'),x=h.salio;m.src=x.img;m.alt=m.title=x.k.replace('|',' ');
    var c=h.usados.reduce(function(t,u){return t+(u.precio||0)},0);
    if(x.precio!==null&&h.usados.every(function(u){return u.precio!==null}))m.className=recibido(x)>=c?'g':'p';
    fondo(m,x.color);mini.appendChild(m)
  });
  var t=document.createElement('h2');t.textContent='Te salió';
  var h=historial[historial.length-1];
  if(h&&h.salio.precio!==null&&h.usados.every(function(u){return u.precio!==null})){
    var d=h.salio.precio*factor()-h.usados.reduce(function(a,u){return a+u.precio},0);
    t.textContent=plata(d);t.className=d>=0?'gana':'pierde'
  }
  var c=carta(r);c.classList.add('premio');
  var b=document.createElement('button');b.textContent='Cerrar';b.onclick=function(){$('resultado').replaceChildren()};
  $('resultado').replaceChildren(mini,t,c,b)
}
function pestana(p){document.body.className=p;if(p==='est')dibujar();['','est','inv'].forEach(function(n,j){$('t'+(j+1)).className=n===p?'activa':''})}
function elegidas(){
  var e=items.filter(function(i){return sel.has(i.id)}),n={};
  e.forEach(function(i){var w=desgaste(i.float);n[w]=(n[w]||0)+1});
  $('cuenta').textContent='Para el contrato '+e.length+'/10'+Object.keys(n).map(function(w){return ' · '+n[w]+' '+w}).join('');
  $('lista').replaceChildren.apply($('lista'),e.map(function(i){
    var f=document.createElement('div'),a=document.createElement('span'),b=document.createElement('span');
    f.className='fila';f.title='Quitar';a.textContent=i.nombre;b.className='tag '+desgaste(i.float);b.textContent=desgaste(i.float)+' ✕';
    f.append(a,b);f.onclick=function(){sel.delete(i.id);pintar()};return f
  }))
}
function visibles(){pintarRareza();return delGrupo().filter(function(i){
  return (!cols.size||cols.has(i.col))&&(!$('desgaste').value||desgaste(i.float)===$('desgaste').value)}).sort(function(a,b){return a.float-b.float})}
function pintar(){
  $('grilla').replaceChildren.apply($('grilla'),visibles().map(function(i){
    var d=carta(i);
    d.onclick=function(){if(sel.has(i.id))sel.delete(i.id);else if(sel.size<10)sel.add(i.id);pintar()};
    return d
  }));
  $('hacer').textContent='Hacer contrato ('+sel.size+'/10)';
  $('hacer').disabled=trabajando||sel.size!==10;elegidas();prever()
}
function grupos(){
  var antes=$('grupo').value,c={};
  items.forEach(function(i){c[clave(i)]=(c[clave(i)]||0)+1});
  $('grupo').replaceChildren.apply($('grupo'),Object.keys(c).sort().map(function(k){
    var o=new Option(R[parseInt(k)]+(k.indexOf('st')>0?' StatTrak':'')+' ('+c[k]+')',k);o.style.color=tinta(k);return o
  }));
  if(c[antes])$('grupo').value=antes
}
async function cargar(){
  try{
    var e=await (await fetch('/estado')).json();
    $('msg').textContent=e.mensaje;$('alerta').textContent=e.bloqueado?'Tenés CS2 abierto y Steam no deja leer tus skins al mismo tiempo. Cerrá el juego y se cargan solas.':'';$('qr').hidden=!e.qr;if(e.qr)$('qr').src=e.qr;
    $('actPrecios').disabled=e.inventario.trabajando;$('estadoPrecios').textContent=e.inventario.estado||e.inventario.error||'Precios del mercado';
    var f=JSON.stringify([e.items,e.precios,e.historial,e.mercado]);
    if(f!==firma){firma=f;items=e.items;salidas=e.salidas;precios=e.precios;mercado=e.mercado;historial=e.historial;estadisticas();
      sel=new Set(items.map(function(i){return i.id}).filter(function(id){return sel.has(id)}));
      grupos();colecciones();pintar()}
  }catch(x){$('msg').textContent='El script no está corriendo.'}
}
try{$('verArmas').checked=localStorage.getItem('verArmas')!=='no'}catch(x){$('verArmas').checked=true}
$('verArmas').onchange=function(){try{localStorage.setItem('verArmas',$('verArmas').checked?'si':'no')}catch(x){}dibujar()};
window.addEventListener('resize',dibujar);
$('grupo').onchange=function(){sel.clear();cols.clear();$('aviso').textContent='';colecciones();pintar()};
$('limpiar').onclick=$('grupo').onchange;$('desgaste').onchange=pintar;$('armar').onclick=armar;$('todasft').onclick=todasFT;$('verHist').onchange=estadisticas;$('periodo').onchange=dibujar;$('mwft').onclick=mwft;$('mejor').onclick=buscarMejor;$('actPrecios').onclick=actualizarPrecios;$('t1').onclick=function(){pestana('')};$('t2').onclick=function(){pestana('est');verOrdenes()};$('t3').onclick=function(){pestana('inv');pedirInventario(false)};$('recargarInv').onclick=function(){pedirInventario(true)};$('verOcultas').onchange=$('buscaInv').oninput=$('ordenInv').onchange=pintarInventario;$('recargar').onclick=verOrdenes;$('com').onchange=$('tipo').onchange=function(){$('com').hidden=$('tipo').value!=='custom';pintar();estadisticas();pintarInventario()};
$('hacer').onclick=async function(){
  // Se manda exactamente lo que se confirmó, aunque la página se actualice mientras tanto
  var ids=Array.from(sel);
  if(!await dialogo({titulo:'¿Hacer el contrato?',texto:resumen(evaluar(items.filter(function(i){return sel.has(i.id)})))+' Vas a gastar 10 skins, es IRREVERSIBLE.',cancelar:true,accion:'Hacer contrato',peligro:true}))return;
  trabajando=true;pintar();
  try{
    var r=await (await fetch('/contrato',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(ids)})).json();
    if(r.error)avisar(r.error);
    else{await cargar();mostrarResultado(r)}
  }catch(x){avisar('Error de conexión. Revisá el inventario.')}
  sel.clear();trabajando=false;pintar();cargar()
};
// ---- Pestaña Inventario ----
var inventario={items:[]},firmaInv='';
async function verInventario(){
  try{
    var e=await (await fetch('/inventario')).json(),f=JSON.stringify(e.items);
    $('estadoInv').textContent=[e.estado,e.error].filter(Boolean).join(' ');
    // No redibuja mientras estás escribiendo un precio
    if(f!==firmaInv&&!$('tablaInv').contains(document.activeElement)){firmaInv=f;inventario=e;pintarInventario()}
  }catch(x){$('estadoInv').textContent='El script no está corriendo.'}
}
async function pedirInventario(forzar){
  await fetch('/actualizar-inventario',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({forzar:forzar})});
  verInventario()
}
async function guardarCompra(id,v){
  var r=await (await fetch('/compra',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:id,v:v})})).json();
  if(r.error)avisar(r.error);
  firmaInv='';verInventario()
}
async function ocultar(d){
  await fetch('/ocultar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
  if(document.activeElement)document.activeElement.blur();
  verInventario()
}
function pintarInventario(){
  var visibles=inventario.items.filter(function(i){return !i.oculta}),ocultas=inventario.items.length-visibles.length,iguales={};
  $('etOcultas').hidden=!ocultas;$('cuantasOcultas').textContent='Ver ocultas ('+ocultas+')';if(!ocultas)$('verOcultas').checked=false;
  var pagado=0,valor=0,neto=0,netoComp=0,comparados=0,busca=$('buscaInv').value.toLowerCase(),orden=$('ordenInv').value;
  inventario.items.forEach(function(i){
    i.neto=i.valor===null?null:i.valor*factor();
    var g=i.nombre+i.oculta;iguales[g]=(iguales[g]||0)+1;
    i.dif=i.compra&&i.compra.precio!==null&&i.neto!==null?i.neto-i.compra.precio:null;
    if(i.oculta&&!$('verOcultas').checked)return;
    if(i.valor!==null){valor+=i.valor*i.cantidad;neto+=i.neto*i.cantidad}
    if(i.dif!==null){comparados++;pagado+=i.compra.precio*i.cantidad;netoComp+=i.neto*i.cantidad}
  });
  $('statsInv').replaceChildren(fichas([['Items',String(($('verOcultas').checked?inventario.items:visibles).length)],['Valor actual','$ '+valor.toFixed(2)],
    ['Recibirías si vendés todo','$ '+neto.toFixed(2)],['Pagaste ('+comparados+' con ambos precios)','$ '+pagado.toFixed(2)],
    ['Resultado de esos '+comparados,comparados?plata(netoComp-pagado):'-',comparados?color(netoComp-pagado):'']]));
  function dato(i){return orden==='compra'?(i.compra?i.compra.precio:null):orden==='valor'?i.valor:i.dif}
  var lista=(($('verOcultas').checked)?inventario.items:visibles).filter(function(i){return i.nombre.toLowerCase().indexOf(busca)>=0}).sort(function(a,b){
    if(orden==='nombre')return a.nombre.localeCompare(b.nombre);
    var x=dato(a),y=dato(b);
    if(x===null||y===null)return (x===null)-(y===null);
    return orden==='pierde'?x-y:y-x
  });
  var cab=document.createElement('tr');
  ['','Item','Compra','Valor actual','Recibís','Resultado',''].forEach(function(t){var th=document.createElement('th');th.textContent=t;cab.appendChild(th)});
  $('tablaInv').replaceChildren.apply($('tablaInv'),[cab].concat(lista.map(function(i){
    var tr=document.createElement('tr'),c=[0,1,2,3,4,5,6].map(function(){var td=document.createElement('td');tr.appendChild(td);return td});
    if(i.img){var m=document.createElement('img');m.src=i.img;m.loading='lazy';fondo(m,i.color);c[0].appendChild(m)}
    var n=document.createElement('div'),s=document.createElement('small');
    n.textContent=i.nombre+(i.cantidad>1?' x'+i.cantidad:'');
    s.textContent=[i.float===undefined?'':'Float '+i.float.toFixed(4),i.trabada?'A la venta o protegida':''].filter(Boolean).join(' · ');c[1].append(n,s);
    var o=document.createElement('small');
    if(i.compra&&i.compra.origen!=='manual'&&i.compra.precio!==null){
      c[2].textContent='$ '+i.compra.precio.toFixed(2);
      o.textContent=(i.compra.origen==='contrato'?'Costo del contrato, ':'Mercado, ')+new Date(i.compra.fecha).toLocaleDateString('es-AR')
    }else{
      var p=document.createElement('input');p.type='number';p.min=0;p.step='0.01';p.placeholder='Sin dato';p.value=i.compra?i.compra.precio:'';
      p.onchange=function(){guardarCompra(i.id,p.value===''?null:Number(p.value))};c[2].appendChild(p);
      if(i.compra)o.textContent=i.compra.precio===null?'Comprada en otra moneda':'Puesto a mano'
    }
    c[2].appendChild(o);
    c[3].textContent=i.valor===null?'-':'$ '+i.valor.toFixed(2);
    c[4].textContent=i.neto===null?'-':'$ '+i.neto.toFixed(2);
    c[5].textContent=i.dif===null?'':plata(i.dif);if(i.dif!==null)c[5].className=color(i.dif);
    var verbo=i.oculta?'Mostrar':'Ocultar',q=iguales[i.nombre+i.oculta],b=document.createElement('button');
    b.textContent=verbo;b.onclick=function(){ocultar({id:i.id,oculta:!i.oculta})};c[6].appendChild(b);
    if(q>1){var bt=document.createElement('button');bt.textContent=verbo+' las '+q+' iguales';bt.onclick=function(){ocultar({nombre:i.nombre,oculta:!i.oculta})};c[6].appendChild(bt)}
    if(i.oculta)tr.className='oculta';
    return tr
  })))
}
cargar();setInterval(cargar,3000);setInterval(function(){if(document.body.className==='inv')verInventario()},3000);
</script></html>`;

http.createServer((req, res) => {
  const json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  // Solo acepta pedidos de esta misma página, para que otra web no pueda gastar tus skins
  if (![HOST, 'localhost:3000'].includes(req.headers.host)) return res.writeHead(403).end();
  if (req.url === '/ordenes') {
    actualizarVentas(false); // se pide al abrir Estadísticas
    return ordenes().then((o) => json({ ordenes: o }), (e) => json({ error: e.message }));
  }
  // Muestra resumida del historial: dos movimientos de cada tipo, sin textos largos ni SteamID
  if (req.url === '/muestra') return muestra().then(
    (t) => { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(t); },
    (e) => json({ error: e.message }));
  if (req.url === '/inventario') return json(verInventario());
  if (req.url === '/estado') {
    const porId = new Map((csgo.inventory || []).map((i) => [i.id, i]));
    guardarEsperas(porId);
    const deContrato = new Set(db.historial.map((h) => h.salio.id)), salidas = {};
    const items = disponibles().map(datos).map((i) => {
      const c = compraDe(i.id);
      return { ...i, compra: c?.precio ?? null, hoy: valorHoy(i), deContrato: deContrato.has(i.id) && c?.origen !== 'manual', buscando: !c && !inv.revisados.has(i.id) };
    });
    items.forEach((i) => { salidas[i.col + '|' + i.rareza] = porColeccion.get(i.col + '|' + (i.rareza + 1)) || []; });
    const ocultas = (csgo.inventory || []).filter((i) => i.paint_wear !== undefined && bloqueadas.has(i.id)).length;
    return json({ qr, bloqueado, mensaje: mensaje + (ocultas ? ' ' + ocultas + ' skins ocultas por estar a la venta o protegidas.' : ''), items, salidas, precios: db.precios,
      mercado: Object.fromEntries(Object.entries(db.mercado).map(([n, x]) => [n, x.v])),
      inventario: { trabajando: inv.trabajando, estado: inv.estado, error: inv.error }, historial: db.historial.map((h) => conImagen(h, porId)) });
  }
  if (['/contrato', '/precio', '/venta', '/compra', '/ocultar', '/actualizar-inventario'].includes(req.url) && req.method === 'POST') {
    if (req.headers.origin !== 'http://' + req.headers.host) return res.writeHead(403).end();
    let cuerpo = '';
    req.on('data', (d) => { cuerpo += d; if (cuerpo.length > 2000) req.destroy(); });
    req.on('end', async () => {
      if (req.url === '/venta') {
        try { return json(ponerVenta(JSON.parse(cuerpo))); } catch (e) { return json({ error: e.message }); }
      }
      if (req.url === '/precio') {
        try { return json(ponerPrecio(JSON.parse(cuerpo))); } catch (e) { return json({ error: e.message }); }
      }
      if (req.url === '/compra') {
        try { return json(ponerCompra(JSON.parse(cuerpo))); } catch (e) { return json({ error: e.message }); }
      }
      if (req.url === '/ocultar') {
        try { return json(ponerOculta(JSON.parse(cuerpo))); } catch (e) { return json({ error: e.message }); }
      }
      if (req.url === '/actualizar-inventario') {
        try { const p = JSON.parse(cuerpo); actualizarInventario(p.forzar === true, p.contratos === true); return json({ ok: true }); } catch (e) { return json({ error: e.message }); }
      }
      if (ocupado) return json({ error: 'Ya hay un contrato en curso.' });
      ocupado = true;
      let ids = null;
      const mensajes = [];
      const espiar = (app, tipo, d) => { if (app === 730 && mensajes.length < 50) mensajes.push({ tipo, hex: d.toString('hex').slice(0, 400) }); };
      client.prependListener('receivedFromGC', espiar); // antes que globaloffensive, para no perder la respuesta
      try { ids = JSON.parse(cuerpo); json(await contrato(ids)); } catch (e) {
        console.error(new Date().toLocaleString('es-AR'), 'Contrato:', e.message);
        json({ error: e.message });
        guardarFallo(e.message, ids, mensajes);
      }
      client.removeListener('receivedFromGC', espiar);
      ocupado = false;
    });
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(PAGINA);
}).listen(3000, '127.0.0.1', () => console.log('Abrí http://' + HOST));

const SESION = path.join(__dirname, 'sesion.json'); // da acceso a tu cuenta: no la compartas

async function main() {
  if (fs.existsSync(SESION)) {
    mensaje = 'Entrando con la sesión guardada...';
    return client.logOn({ refreshToken: JSON.parse(fs.readFileSync(SESION, 'utf8')).token });
  }
  return entrarConQR();
}

async function entrarConQR() {
  const session = new LoginSession(EAuthTokenPlatformType.SteamClient);
  session.loginTimeout = 180000;
  const { qrChallengeUrl } = await session.startWithQR();
  qr = await QRCode.toDataURL(qrChallengeUrl);
  mensaje = 'Escaneá el QR con la app de Steam del celular.';
  session.on('authenticated', () => {
    qr = null; mensaje = 'Conectando...';
    fs.writeFileSync(SESION, JSON.stringify({ token: session.refreshToken }));
    client.logOn({ refreshToken: session.refreshToken });
  });
  session.on('timeout', () => { qr = null; mensaje = 'El QR venció, reiniciá el script.'; });
  session.on('error', (e) => { mensaje = e.message; });
}

let cookies = null;
client.on('webSession', (id, c) => { cookies = c.map((x) => x.split(';')[0]).join('; '); actualizarBloqueadas(); actualizarVentas(false); if (!inv.items.length) actualizarInventario(false); });
setInterval(actualizarBloqueadas, 5 * 60000);

async function ordenes() {
  if (!cookies) throw new Error('Todavía no hay sesión web. Probá en unos segundos.');
  const r = await fetch('https://steamcommunity.com/market/actions?q=QueryMyBuyOrders&qp=' + encodeURIComponent('[0,50,true]'),
    { headers: { Cookie: cookies, 'x-valve-request-type': 'queryAction' }, signal: AbortSignal.timeout(15000) });
  const texto = await r.text();
  const buscar = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (Array.isArray(o.rgItems)) return o.rgItems;
    if (Array.isArray(o.rgBuyOrders)) return o.rgBuyOrders;
    for (const v of Object.values(o)) { const x = buscar(v); if (x) return x; }
    return null;
  };
  let lista = null;
  try { lista = buscar(JSON.parse(texto)); } catch {}
  if (!lista) {
    console.log('RESPUESTA DE STEAM (órdenes):', texto.slice(0, 1500));
    client.webLogOn();
    throw new Error('Respuesta inesperada (código ' + r.status + '): ' + texto.slice(0, 300));
  }
  return lista.map((x) => {
    const o = x.order || x, icono = x.description?.icon_url;
    // "StatTrak™ AK-47 | X (Well-Worn)" -> skin "StatTrak™ AK-47 | X", desgaste "WW"
    const nombre = String(o.hash_name), w = Object.keys(LARGO).find((k) => nombre.endsWith(' (' + LARGO[k] + ')')) || '';
    const skin = w ? nombre.slice(0, -LARGO[w].length - 3) : nombre;
    return { ...o, skin, desgaste: w, col: coleccionDe.get(skin.replace('StatTrak™ ', '').replace('Souvenir ', '')) || '',
      color: colorDe(o.hash_name), img: icono ? 'https://community.fastly.steamstatic.com/economy/image/' + icono
      : imagenes.get(String(o.hash_name).replace('StatTrak™ ', '').replace(/ \([^()]*\)$/, '')) || '' };
  }).filter((o) => Number(o.appid) === 730);
}

// ---- Precio real de venta, sacado del historial del mercado de Steam ----
// `desde` tiene que ser múltiplo de `cantidad`, como lo pide la web de Steam: si no, no devuelve nada
async function historialMercado(desde, cantidad) {
  const r = await fetch('https://steamcommunity.com/market/actions?q=QueryMyHistory&qp=' + encodeURIComponent(JSON.stringify([desde, cantidad])),
    { headers: { Cookie: cookies, 'x-valve-request-type': 'queryAction' }, signal: AbortSignal.timeout(15000) });
  const texto = await r.text();
  let j;
  try { j = JSON.parse(texto); } catch { throw new Error('respuesta inesperada de Steam (código ' + r.status + ')'); }
  const { rgItems: lista, eResult } = j.data || j;
  if (eResult !== 1) throw new Error('Steam rechazó el pedido del historial (resultado ' + eResult + ', posición ' + desde + ')');
  if (!Array.isArray(lista)) throw new Error('Steam no devolvió el historial (código ' + r.status + ')');
  return { lista, total: Number((j.data || j).cTotal) || 0 };
}

// Steam cobra 5% + 10% sobre lo que recibe el vendedor, mínimo 1 centavo cada uno
const conComision = (c) => c + Math.max(1, Math.floor(c * 0.05)) + Math.max(1, Math.floor(c * 0.1));

// Recorre el historial del más nuevo al más viejo hasta `limite`; devuelve si llegó
async function recorrerHistorial(limite, paginas, ver, avance = () => {}) {
  const pedir = async (n) => {
    for (let intento = 1; ; intento++) {
      try { return await historialMercado(n, 50); } catch (e) {
        if (intento === 4) throw e;
        await new Promise((r) => setTimeout(r, intento * 10000)); // Steam a veces frena: espera y repite
      }
    }
  };
  let ultima = Infinity;
  for (let n = 0; n < paginas; n++) {
    const { lista, total } = await pedir(n * 50);
    if (!lista.length) {
      if (n * 50 < total) throw new Error('Steam devolvió vacía la posición ' + n * 50 + ' de ' + total);
      return true;
    }
    if (Number(lista[0].time_event) > ultima) throw new Error('las páginas del historial vienen desordenadas');
    lista.forEach(ver);
    avance(n + 1, Math.ceil(total / 50));
    ultima = Number(lista[lista.length - 1].time_event);
    if ((n + 1) * 50 >= total || ultima < limite) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

let buscandoVentas = false, ultimaBusqueda = 0;
async function actualizarVentas(reintentarSesion) {
  if (!cookies || buscandoVentas || Date.now() - ultimaBusqueda < 60000) return;
  const pendientes = new Map(db.historial.filter((h) => h.salio.id && !h.salio.vendido).map((h) => [h.salio.id, h]));
  if (!pendientes.size) return;
  buscandoVentas = true; ultimaBusqueda = Date.now();
  let nuevas = 0;
  try {
    // Alcanza con mirar desde el contrato pendiente más viejo, o desde la última búsqueda completa (con un día de margen)
    const limite = Math.max(Math.min(...[...pendientes.values()].map((h) => h.fecha)), (db.ventasHasta || 0) - 86400000);
    const inicio = Date.now();
    const completa = await recorrerHistorial(limite, 60, (e) => {
      const h = e.event_type === 3 && Number(e.listing?.asset?.appid) === 730 && pendientes.get(String(e.listing.asset.id));
      const c = Number(e.purchase?.received_amount);
      if (!h || h.salio.vendido || !(c > 0)) return;
      if (String(e.purchase.received_currencyid) !== '2001') { console.error('Venta en otra moneda, no la cargo:', h.salio.k); return; }
      h.salio.vendido = { neto: c / 100, fecha: Number(e.time_event) };
      h.salio.precio = conComision(c) / 100;
      nuevas++;
    });
    if (completa) db.ventasHasta = inicio;
    guardar();
  } catch (e) {
    console.error('No pude actualizar las ventas:', e.message);
    if (reintentarSesion) try { client.webLogOn(); } catch {}
  } finally {
    buscandoVentas = false;
    if (nuevas) { guardar(); console.log('Ventas encontradas:', nuevas); } // aunque se corte a mitad, lo hallado sirve
  }
}
setInterval(() => actualizarVentas(true), 15 * 60000);

// ---- Inventario: a cuánto se compró cada item y cuánto vale hoy ----
const inv = { items: [], compras: new Map(), vistos: new Set(), revisados: new Set(), ultima: 0, error: '', estado: '', trabajando: false };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Contexto 2 = inventario normal, 16 = publicadas o protegidas por intercambio
async function leerInventario() {
  const items = [], porId = new Map((csgo.inventory || []).map((i) => [i.id, i]));
  for (const ctx of [2, 16]) {
    let desde = '';
    do {
      const r = await fetch('https://steamcommunity.com/inventory/' + client.steamID.getSteamID64() + '/730/' + ctx + '?l=english&count=1000' + desde,
        { headers: { Cookie: cookies }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('Steam no devolvió el inventario (código ' + r.status + ').');
      const j = await r.json(), desc = new Map((j?.descriptions || []).map((d) => [d.classid + '_' + d.instanceid, d]));
      for (const a of j?.assets || []) {
        const d = desc.get(a.classid + '_' + a.instanceid), float = porId.get(a.assetid)?.paint_wear;
        // Medallas, música de fábrica y demás cosas que nunca se pueden vender quedan afuera
        const seVendera = (d?.owner_descriptions || []).some((x) => /(tradable|marketable).* after/i.test(x.value));
        if (!d || !(d.marketable || ctx === 16 || float !== undefined || seVendera)) continue;
        items.push({ id: a.assetid, nombre: d.market_hash_name, float, cantidad: Number(a.amount) || 1, trabada: ctx === 16,
          img: d.icon_url ? 'https://community.fastly.steamstatic.com/economy/image/' + d.icon_url : '' });
      }
      desde = j?.more_items ? '&start_assetid=' + j.last_assetid : '';
    } while (desde);
  }
  return items;
}

// Compras y ventas del mercado, en un archivo aparte porque son miles
const MERCADO = path.join(__dirname, 'mercado.json');
let mercado = { v: 2, compras: {}, ventas: {}, hasta: 0 };
if (fs.existsSync(MERCADO)) mercado = JSON.parse(fs.readFileSync(MERCADO, 'utf8'));
// La primera versión daba por terminada la lectura en la página 1: se vuelve a leer todo
if (mercado.v !== 2) { mercado.v = 2; mercado.hasta = 0; db.ventasHasta = 0; }

// ID del item -> clave de su compra. Una vez encontrada no se vuelve a calcular ni cambia
mercado.enlaces ??= {};
const guardarMercado = () => fs.writeFileSync(MERCADO, JSON.stringify(mercado));

async function buscarCompras() {
  while (buscandoVentas) await espera(500);
  buscandoVentas = true; // las dos búsquedas leen el mismo historial: de a una
  try {
    const inicio = Date.now();
    const completa = await recorrerHistorial(mercado.hasta - 86400000, 1000, (e) => {
      const p = e.purchase, asset = e.listing?.asset, nombre = e.description?.market_hash_name;
      if (Number(asset?.appid) !== 730 || !nombre || !p) return;
      const clave = e.listing.listingid + '|' + e.time_event, fecha = Number(e.time_event);
      if (e.event_type === 3) mercado.ventas[clave] = { nombre, fecha, id: String(asset.id) };
      const total = Number(p.paid_amount) + Number(p.paid_fee || 0);
      // precio null = se compró en otra moneda
      if (e.event_type === 4 && total > 0) mercado.compras[clave] = { nombre, fecha, precio: String(p.currencyid) === '2001' ? total / 100 : null };
    }, (n, total) => { inv.estado = 'Leyendo tu historial del mercado: página ' + n + (total ? ' de ' + total : '') + '...'; });
    if (completa) mercado.hasta = inicio;
    return completa;
  } finally { buscandoVentas = false; guardarMercado(); }
}

// El historial trae el ID que la skin tenía con el vendedor, no el tuyo. Pero los ID de Steam suben con el tiempo:
// con los contratos (ID y hora exactos) se estima cuándo recibiste cada item y se busca la compra de ese nombre más cercana.
function emparejarCompras() {
  const HORA = 3600000, deContrato = new Set(db.historial.map((h) => h.salio.id)), grupos = new Map();
  const grupo = (n) => { if (!grupos.has(n)) grupos.set(n, { items: [], compras: [] }); return grupos.get(n); };
  inv.items.forEach((i) => { if (!deContrato.has(i.id)) grupo(i.nombre).items.push({ id: Number(i.id), clave: i.id, tope: Infinity }); });
  // Las ya vendidas o usadas en contratos también ocupan su compra
  db.historial.forEach((h) => h.usados.forEach((u) => { if (u.id && !deContrato.has(u.id)) grupo(enMercado(u.k.split('|').slice(0, -1).join('|').replace(' StatTrak', ''), u.k.includes(' StatTrak|'), u.k.split('|').pop())).items.push({ id: Number(u.id), tope: h.fecha }); }));
  Object.values(mercado.ventas).forEach((v) => { if (!deContrato.has(v.id)) grupo(v.nombre).items.push({ id: Number(v.id), tope: v.fecha }); });
  Object.entries(mercado.compras).forEach(([clave, c]) => grupo(c.nombre).compras.push({ ...c, clave }));

  // Puntos de referencia ID -> hora: los contratos, y los nombres con un solo item y una sola compra
  const fijos = db.historial.filter((h) => h.salio.id).map((h) => ({ id: Number(h.salio.id), t: h.fecha })).sort((a, b) => a.id - b.id);
  const enOrden = (a, b) => (a.id - b.id) * (a.t - b.t) > 0;
  const unicos = [...grupos.values()].filter((g) => g.items.length === 1 && g.compras.length === 1 && g.compras[0].fecha <= g.items[0].tope)
    .map((g) => ({ id: g.items[0].id, t: g.compras[0].fecha })).filter((u) => fijos.every((f) => enOrden(u, f))).sort((a, b) => a.id - b.id);
  // De los únicos queda la cadena más larga que respeta el orden, para descartar casualidades
  let mejor = null;
  unicos.forEach((u, n) => {
    u.largo = 1;
    for (const p of unicos.slice(0, n)) if (enOrden(p, u) && p.largo >= u.largo) { u.largo = p.largo + 1; u.previo = p; }
    if (!mejor || u.largo > mejor.largo) mejor = u;
  });
  const ref = [...fijos];
  for (let u = mejor; u; u = u.previo) ref.push(u);
  ref.sort((a, b) => a.id - b.id);
  const res = new Map();
  if (ref.length < 2) return res;
  const a0 = ref[0], z = ref[ref.length - 1], ritmo = (z.t - a0.t) / (z.id - a0.id);
  // Hora estimada y margen de error, que crece al alejarse de las referencias
  const estimar = (id) => {
    const n = ref.findIndex((r) => r.id >= id), a = ref[n - 1], b = ref[n];
    const t = a && b ? a.t + (id - a.id) * (b.t - a.t) / (b.id - a.id) : a0.id >= id ? a0.t + (id - a0.id) * ritmo : z.t + (id - z.id) * ritmo;
    return { t, margen: 12 * HORA + 0.25 * Math.min(...[a, b, n < 0 ? z : null].filter(Boolean).map((r) => Math.abs(t - r.t))) };
  };
  const tomadas = new Set(Object.values(mercado.enlaces));
  for (const g of grupos.values()) {
    // Lo ya enlazado queda como está: solo se reparten los items y las compras que sobran
    const items = g.items.filter((i) => !mercado.enlaces[i.id]), compras = g.compras.filter((c) => !tomadas.has(c.clave));
    if (!compras.length || !items.some((i) => i.clave)) continue;
    items.sort((a, b) => a.id - b.id); compras.sort((a, b) => a.fecha - b.fecha);
    // Empareja en orden con la menor diferencia de hora total; dejar un item sin compra cuesta su margen
    const M = compras.length + 1, costo = [new Float64Array(M)], paso = [null];
    items.forEach((i, n) => {
      const e = estimar(i.id), ant = costo[n], fila = new Float64Array(M), p = new Uint8Array(M);
      fila[0] = ant[0] + e.margen;
      for (let m = 1; m < M; m++) {
        const c = compras[m - 1], dif = Math.abs(c.fecha - e.t);
        fila[m] = ant[m] + e.margen;
        if (fila[m - 1] <= fila[m]) { fila[m] = fila[m - 1]; p[m] = 1; }
        if (dif <= e.margen && c.fecha <= i.tope && ant[m - 1] + dif < fila[m]) { fila[m] = ant[m - 1] + dif; p[m] = 2; }
      }
      costo.push(fila); paso.push(p);
    });
    for (let n = items.length, m = compras.length; n > 0;) {
      if (paso[n][m] === 1) { m--; continue; }
      if (paso[n][m] === 2) { m--; if (items[n - 1].clave) res.set(items[n - 1].clave, { ...compras[m], origen: 'mercado' }); }
      n--;
    }
  }
  return res;
}

// Todo lo que puede salir de un contrato con las skins que hay, en cada desgaste alcanzable
function posiblesResultados() {
  const grupos = {}, res = new Set(), TOPES = { FN: [0, 0.07], MW: [0.07, 0.15], FT: [0.15, 0.38], WW: [0.38, 0.45], BS: [0.45, 1] };
  const salidas = (i) => porColeccion.get(i.col + '|' + (i.rareza + 1)) || [];
  disponibles().map(datos).filter((i) => salidas(i).length).forEach((i) => (grupos[i.rareza + (i.st ? 'st' : '')] ??= []).push(i));
  for (const g of Object.values(grupos)) {
    if (g.length < 10) continue;
    const f = g.map((i) => (i.float - i.min) / (i.max - i.min)).sort((a, b) => a - b), media = (l) => l.reduce((t, x) => t + x, 0) / 10;
    const bajo = media(f.slice(0, 10)), alto = media(f.slice(-10));
    for (const i of g) for (const s of salidas(i)) for (const w in TOPES) {
      if (s.min + bajo * (s.max - s.min) <= TOPES[w][1] && s.min + alto * (s.max - s.min) >= TOPES[w][0]) res.add(enMercado(s.nombre, i.st, w));
    }
  }
  return [...res];
}

// Steam deja consultar unos 20 precios por minuto: se guardan y solo se piden los viejos
// contratos: pone al día también lo que puede salir de un contrato, y empieza por eso
async function buscarPrecios(vence, cortar, contratos) {
  const vencido = (n, ms) => !(Date.now() - db.mercado[n]?.fecha < ms);
  const tengo = inv.items.map((i) => i.nombre).filter((n) => vencido(n, vence));
  const salen = posiblesResultados().filter((n) => vencido(n, contratos ? vence : 6 * 3600000));
  const nombres = [...new Set(contratos ? [...salen, ...tengo] : [...tengo, ...salen])];
  for (let n = 0; n < nombres.length; n++) {
    inv.estado = 'Buscando precios actuales: ' + (n + 1) + ' de ' + nombres.length + '...';
    if (n) await espera(3200);
    if (cortar && hayNuevas()) return; // primero la compra de las skins nuevas; los precios siguen después
    const r = await fetch('https://steamcommunity.com/market/priceoverview/?appid=730&currency=1&market_hash_name=' + encodeURIComponent(nombres[n]),
      { signal: AbortSignal.timeout(15000) });
    if (r.status === 429) throw new Error('Steam limitó las consultas de precios. Esperá unos minutos y volvé a actualizar: sigue desde donde quedó.');
    if (!r.ok && r.status !== 500) continue; // queda el precio anterior, si había
    const j = r.ok ? await r.json() : null; // 500 = Steam no tiene precio para ese nombre
    const texto = j?.lowest_price || j?.median_price;
    db.mercado[nombres[n]] = { v: texto ? Number(texto.replace(/[^0-9.]/g, '')) : null, fecha: Date.now() };
    guardar();
  }
}

async function actualizarInventario(forzar, contratos) {
  if (inv.trabajando) return;
  inv.trabajando = true; inv.error = ''; inv.ultima = Date.now();
  inv.vistos = new Set(disponibles().map((i) => i.id));
  const errores = [];
  try {
    if (!cookies) throw new Error('Todavía no hay sesión web. Probá en unos segundos con ↻.');
    inv.estado = 'Leyendo el inventario...';
    inv.items = await leerInventario();
    inv.compras = emparejarCompras();
    let completa = false;
    try { completa = await buscarCompras(); } catch (e) { errores.push('No pude leer todas las compras: ' + e.message + '. Tocá ↻ para reintentar.'); }
    inv.compras = emparejarCompras();
    // Con el historial a medias la compra correcta puede faltar: solo se guarda si se leyó entero
    if (completa && inv.compras.size) {
      inv.compras.forEach((c, id) => { mercado.enlaces[id] = c.clave; });
      guardarMercado();
    }
    inv.revisados = new Set(inv.items.map((i) => i.id));
    await buscarPrecios(forzar ? 10 * 60000 : 6 * 3600000, !forzar, contratos);
  } catch (e) { errores.push(e.message); }
  inv.error = errores.join(' '); inv.estado = ''; inv.trabajando = false;
  if (errores.length) console.error('Inventario:', inv.error);
}

const hayNuevas = () => cookies && csgo.haveGCSession && Date.now() - inv.ultima > 2 * 60000 && disponibles().some((i) => !inv.vistos.has(i.id));
// Al arrancar, y cuando aparecen skins nuevas, busca solo sus compras y precios
setInterval(() => {
  if (!inv.trabajando && hayNuevas()) actualizarInventario(false);
}, 10000);

// Lo que salió de un contrato costó lo que costaron las 10 skins usadas
function compraDe(id) {
  if (db.compras[id]) return db.compras[id];
  const h = db.historial.find((x) => x.salio.id === id);
  if (!h) {
    const guardada = mercado.compras[mercado.enlaces[id]];
    return guardada ? { ...guardada, origen: 'mercado' } : inv.compras.get(id) || null;
  }
  if (h.usados.some((x) => x.precio === null)) return null;
  return { precio: h.usados.reduce((t, x) => t + x.precio, 0), fecha: h.fecha, origen: 'contrato' };
}

const verInventario = () => ({ error: inv.error, estado: inv.estado,
  items: inv.items.map((i) => ({ ...i, color: colorDe(i.nombre), oculta: db.ocultas.includes(i.id), compra: compraDe(i.id), valor: db.mercado[i.nombre]?.v ?? null })) });

// Precio de compra a mano, para lo que vino por intercambio o fuera del mercado; vacío lo borra
function ponerCompra({ id, v }) {
  if (!/^\d+$/.test(id) || !(v === null || (typeof v === 'number' && v >= 0))) throw new Error('Precio inválido.');
  if (v === null) delete db.compras[id]; else db.compras[id] = { precio: v, fecha: Date.now(), origen: 'manual' };
  guardar();
  return { ok: true };
}

// Oculta o vuelve a mostrar un item, o todos los que tienen ese nombre
function ponerOculta({ id, nombre, oculta }) {
  const ids = inv.items.filter((i) => (nombre ? i.nombre === nombre : i.id === id)).map((i) => i.id);
  db.ocultas = db.ocultas.filter((x) => !ids.includes(x)).concat(oculta ? ids : []);
  guardar();
  return { ok: true };
}

async function muestra() {
  if (!cookies) throw new Error('Todavía no hay sesión web.');
  const r = await fetch('https://steamcommunity.com/market/actions?q=QueryMyHistory&qp=' + encodeURIComponent('[0,50]'),
    { headers: { Cookie: cookies, 'x-valve-request-type': 'queryAction' }, signal: AbortSignal.timeout(15000) });
  const texto = await r.text();
  try {
    const j = JSON.parse(texto), d = j.data || j, vistos = {};
    if (d.rgEvents) d.rgEvents = d.rgEvents.filter((e) => (vistos[e.event_type] = (vistos[e.event_type] || 0) + 1) <= 2);
    const largos = ['descriptions', 'owner_descriptions', 'actions', 'market_actions', 'icon_url', 'icon_url_large'];
    return JSON.stringify(j, (k, v) => (largos.includes(k) ? undefined : /steamid/i.test(k) ? '***' : v), 1);
  } catch { return r.status + '\n' + texto.slice(0, 3000); }
}

// La cuenta solo puede usar CS2 en un lugar a la vez. Si estás jugando, el programa espera a que lo cierres:
// abrirlo igual haría que Steam corte una de las dos sesiones
let jugando = false, abrir = null;
function abrirCS2() {
  clearTimeout(abrir);
  // Steam avisa apenas se entra si CS2 está abierto en otro lado: se espera ese aviso antes de abrirlo
  abrir = setTimeout(() => {
    if (bloqueado || jugando || !client.steamID) return;
    jugando = true;
    // Al reconectar, steam-user cree que CS2 sigue abierto y no avisa a globaloffensive: hay que cerrarlo y abrirlo
    client.gamesPlayed([]);
    client.gamesPlayed([730]);
  }, 3000);
}
client.on('loggedOn', () => { bloqueado = jugando = false; mensaje = 'Conectando con CS2...'; abrirCS2(); });
client.on('playingState', (ocupada) => {
  if (ocupada) {
    bloqueado = true; mensaje = 'Esperando a que cierres CS2.';
    if (jugando) { jugando = false; client.gamesPlayed([]); }
  } else if (bloqueado) { bloqueado = false; mensaje = 'Conectando con CS2...'; abrirCS2(); }
});
client.on('disconnected', () => { jugando = false; cookies = null; });
client.on('error', (e) => {
  mensaje = e.message; console.error(e);
  jugando = false; cookies = null; clearTimeout(abrir);
  // Se abrió CS2 en otro lado: vuelve a entrar sin abrirlo, para enterarse de cuándo se cierra
  if (e.eresult === SteamUser.EResult.LoggedInElsewhere) {
    bloqueado = true; mensaje = 'Esperando a que cierres CS2.';
    setTimeout(() => main().catch((x) => { mensaje = x.message; }), 15000);
  }
  // Sesión vencida o revocada: se borra y se pide el QR de nuevo
  if ([5, 15, 26, 27].includes(e.eresult) && fs.existsSync(SESION)) {
    fs.unlinkSync(SESION);
    entrarConQR().catch((x) => { mensaje = x.message; });
  }
});
csgo.on('connectedToGC', () => { mensaje = 'Conectado.'; });
csgo.on('disconnectedFromGC', () => { mensaje = 'Desconectado de CS2, reintentando...'; });
main().catch((e) => { mensaje = e.message; console.error(e); });
