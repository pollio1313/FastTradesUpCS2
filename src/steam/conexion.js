// Conexión con Steam y con el coordinador de CS2: sesión, QR, inventario del juego y envío de contratos.
import { EventEmitter } from 'node:events';
import SteamUser from 'steam-user';
import GlobalOffensive from 'globaloffensive';
import { LoginSession, EAuthTokenPlatformType } from 'steam-session';
import QRCode from 'qrcode';
import protobuf from 'protobufjs';
import fs from 'node:fs';
import { SteamWeb } from './web.js';

const CS2 = 730, MENSAJE_CONTRATO = 1002;
// Desde la actualización de CS2 del 8/10/2026 el pedido de contrato va en protobuf
const Craft = protobuf.parse('syntax = "proto2"; message Craft { optional uint32 recipe_def = 1; repeated uint64 craft_items = 2; }',
  { keepCase: true }).root.lookupType('Craft');

/** `codigo`: 'rechazado' = Steam dijo que no; 'sin-respuesta' = puede haberse hecho igual */
export class ErrorDeContrato extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }
}

export class ConexionSteam extends EventEmitter {
  #cliente = new SteamUser();
  #juego = new GlobalOffensive(this.#cliente);
  #rutaSesion; // da acceso a la cuenta: no se comparte ni se muestra
  #jugando = false;
  #abrir = null;

  qr = null;
  mensaje = 'Generando QR...';
  bloqueado = false; // CS2 está abierto con esta cuenta en otro lado

  constructor(rutaSesion) {
    super();
    this.#rutaSesion = rutaSesion;
    this.web = new SteamWeb(() => { try { this.#cliente.webLogOn(); } catch { /* sin conexión: se renueva al volver */ } });
    this.#escuchar();
  }

  get conectado() { return this.#juego.haveGCSession; }
  /** Items como los manda CS2 */
  get inventario() { return this.#juego.inventory || []; }

  async iniciar() {
    let token;
    try { token = JSON.parse(fs.readFileSync(this.#rutaSesion, 'utf8')).token; } catch { /* no hay sesión guardada */ }
    if (!token) return this.#entrarConQR();
    this.mensaje = 'Entrando con la sesión guardada...';
    this.#cliente.logOn({ refreshToken: token });
  }

  cerrar() { this.#cliente.logOff(); }

  async #entrarConQR() {
    const sesion = new LoginSession(EAuthTokenPlatformType.SteamClient);
    sesion.loginTimeout = 180000;
    sesion.on('authenticated', () => {
      this.qr = null; this.mensaje = 'Conectando...';
      fs.writeFileSync(this.#rutaSesion, JSON.stringify({ token: sesion.refreshToken }), { mode: 0o600 });
      this.#cliente.logOn({ refreshToken: sesion.refreshToken });
    });
    sesion.on('timeout', () => { this.qr = null; this.mensaje = 'El QR venció, genero otro...'; this.#reintentar(() => this.#entrarConQR(), 1000); });
    sesion.on('error', (e) => { this.mensaje = e.message; });
    const { qrChallengeUrl } = await sesion.startWithQR();
    this.qr = await QRCode.toDataURL(qrChallengeUrl);
    this.mensaje = 'Escaneá el QR con la app de Steam del celular.';
  }

  #reintentar(accion, ms) { setTimeout(() => accion().catch((e) => { this.mensaje = e.message; }), ms); }

  // La cuenta solo puede usar CS2 en un lugar a la vez. Si estás jugando, el programa espera a que lo cierres:
  // abrirlo igual haría que Steam corte una de las dos sesiones
  #abrirCS2() {
    clearTimeout(this.#abrir);
    // Steam avisa apenas se entra si CS2 está abierto en otro lado: se espera ese aviso antes de abrirlo
    this.#abrir = setTimeout(() => {
      if (this.bloqueado || this.#jugando || !this.#cliente.steamID) return;
      this.#jugando = true;
      // Al reconectar, steam-user cree que CS2 sigue abierto y no avisa a globaloffensive: hay que cerrarlo y abrirlo
      this.#cliente.gamesPlayed([]);
      this.#cliente.gamesPlayed([CS2]);
    }, 3000);
  }

  #escuchar() {
    const c = this.#cliente;
    c.on('webSession', (id, cookies) => { this.web.abrir(c.steamID.getSteamID64(), cookies); this.emit('web'); });
    c.on('loggedOn', () => { this.bloqueado = this.#jugando = false; this.mensaje = 'Conectando con CS2...'; this.#abrirCS2(); });
    c.on('playingState', (ocupada) => {
      if (ocupada) {
        this.bloqueado = true; this.mensaje = 'Esperando a que cierres CS2.';
        if (this.#jugando) { this.#jugando = false; c.gamesPlayed([]); }
      } else if (this.bloqueado) { this.bloqueado = false; this.mensaje = 'Conectando con CS2...'; this.#abrirCS2(); }
    });
    c.on('disconnected', () => { this.#jugando = false; this.web.cerrar(); });
    c.on('error', (e) => {
      this.mensaje = e.message; console.error('Steam:', e.message);
      this.#jugando = false; this.web.cerrar(); clearTimeout(this.#abrir);
      // Se abrió CS2 en otro lado: vuelve a entrar sin abrirlo, para enterarse de cuándo se cierra
      if (e.eresult === SteamUser.EResult.LoggedInElsewhere) {
        this.bloqueado = true; this.mensaje = 'Esperando a que cierres CS2.';
        this.#reintentar(() => this.iniciar(), 15000);
      }
      // Sesión vencida o revocada: se borra y se pide el QR de nuevo
      if ([5, 15, 26, 27].includes(e.eresult) && fs.existsSync(this.#rutaSesion)) {
        fs.unlinkSync(this.#rutaSesion);
        this.#reintentar(() => this.#entrarConQR(), 0);
      }
    });
    this.#juego.on('connectedToGC', () => { this.mensaje = 'Conectado.'; });
    this.#juego.on('disconnectedFromGC', () => { this.mensaje = 'Desconectado de CS2, reintentando...'; });
  }

  /** Manda el contrato. Es IRREVERSIBLE.
   * @param {number} receta  rareza - 1, más 10 si es StatTrak
   * @param {(m: {tipo: number, hex: string}) => void} anotar  recibe todo lo que contesta CS2, para diagnosticar fallos
   * @returns {Promise<string>} id de la skin que salió */
  hacerContrato(receta, ids, anotar) {
    return new Promise((resolve, reject) => {
      const espiar = (app, tipo, d) => { if (app === CS2) anotar({ tipo, hex: d.toString('hex').slice(0, 400) }); };
      const terminar = () => {
        clearTimeout(reloj);
        this.#juego.removeListener('craftingComplete', listo);
        this.#cliente.removeListener('receivedFromGC', espiar);
      };
      const listo = (usada, ganados) => {
        terminar();
        if (usada === -1) reject(new ErrorDeContrato('rechazado', 'Steam rechazó el contrato. El detalle queda en fallos.json.'));
        else if (!ganados.length) reject(new ErrorDeContrato('sin-respuesta', 'Steam aceptó el contrato pero no dijo qué salió.'));
        else resolve(ganados[0]);
      };
      const reloj = setTimeout(() => { terminar(); reject(new ErrorDeContrato('sin-respuesta', 'Steam no respondió.')); }, 20000);
      this.#cliente.prependListener('receivedFromGC', espiar); // antes que globaloffensive, para no perder la respuesta
      this.#juego.once('craftingComplete', listo);
      const pedido = Craft.fromObject({ recipe_def: receta, craft_items: ids.map(String) });
      this.#cliente.sendToGC(CS2, MENSAJE_CONTRATO, {}, Buffer.from(Craft.encode(pedido).finish()));
    });
  }
}
