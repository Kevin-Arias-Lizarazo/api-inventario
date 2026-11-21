// @ts-check
// Persistent failed-login control (fixes S4/S9):
// - per user: progressive delay 1s, 2s, 4s... up to 30s after the 3rd failure (no hard lockout,
//   so nobody can lock the admin out from outside);
// - per IP: temporary block after too many failures;
// - per IP for the root-secret recovery endpoint: 5 attempts per hour;
// - rejected requests while blocked are audited once per IP and window, not once per request,
//   so an anonymous client cannot grow the permanent audit trail without bound.
import { and, eq, gt, lt, count, max } from 'drizzle-orm';
import { intentosLogin } from '../db/esquema/index.js';

const VENTANA_USUARIO_MS = 15 * 60 * 1000;
const LIBRES_POR_USUARIO = 3;
const RETARDO_MAX_MS = 30_000;
const VENTANA_IP_MS = 15 * 60 * 1000;
const MAX_FALLOS_IP = 30;
const VENTANA_RECUPERACION_MS = 60 * 60 * 1000;
const MAX_RECUPERACION = 5;

/** @typedef {'usuario' | 'ip' | 'recuperacion' | 'rechazo'} TipoIntento */

/**
 * @param {{ bd: import('../db/conexion.js').Bd, reloj: import('#dependencias/contratos.js').Reloj }} deps
 */
export const crearIntentosLogin = ({ bd, reloj }) => {
  /** @param {TipoIntento} tipo @param {string} clave @param {number} ventanaMs */
  const contar = (tipo, clave, ventanaMs) => {
    const desde = new Date(reloj.ahora().getTime() - ventanaMs).toISOString();
    const r = bd.select({ n: count(), ultimo: max(intentosLogin.fecha) }).from(intentosLogin)
      .where(and(eq(intentosLogin.tipo, tipo), eq(intentosLogin.clave, clave), gt(intentosLogin.fecha, desde))).get();
    return { n: r?.n ?? 0, ultimo: r?.ultimo ?? null };
  };

  return {
    /**
     * @param {string} username normalized username
     * @param {string} ip
     * @returns {boolean} false when the request must be rejected now
     */
    permitido(username, ip) {
      if (contar('ip', ip, VENTANA_IP_MS).n >= MAX_FALLOS_IP) return false;
      const u = contar('usuario', username, VENTANA_USUARIO_MS);
      if (u.n < LIBRES_POR_USUARIO || !u.ultimo) return true;
      const retardo = Math.min(RETARDO_MAX_MS, 1000 * 2 ** (u.n - LIBRES_POR_USUARIO));
      return reloj.ahora().getTime() >= Date.parse(u.ultimo) + retardo;
    },

    /** @param {string} username @param {string} ip */
    registrarFallo(username, ip) {
      const fecha = reloj.ahoraIso();
      bd.insert(intentosLogin).values([
        { tipo: 'usuario', clave: username, fecha },
        { tipo: 'ip', clave: ip, fecha },
      ]).run();
    },

    /**
     * True only for the first rejected login of this IP within the IP window (and records it).
     * @param {string} ip
     */
    primerRechazo(ip) {
      if (contar('rechazo', ip, VENTANA_IP_MS).n > 0) return false;
      bd.insert(intentosLogin).values({ tipo: 'rechazo', clave: ip, fecha: reloj.ahoraIso() }).run();
      return true;
    },

    /** @param {string} username */
    limpiar(username) {
      bd.delete(intentosLogin).where(and(eq(intentosLogin.tipo, 'usuario'), eq(intentosLogin.clave, username))).run();
    },

    /** @param {string} ip */
    recuperacionPermitida(ip) {
      return contar('recuperacion', ip, VENTANA_RECUPERACION_MS).n < MAX_RECUPERACION;
    },

    /** @param {string} ip */
    registrarFalloRecuperacion(ip) {
      bd.insert(intentosLogin).values({ tipo: 'recuperacion', clave: ip, fecha: reloj.ahoraIso() }).run();
    },

    /** Removes rows older than the largest window. */
    purgar() {
      const limite = new Date(reloj.ahora().getTime() - VENTANA_RECUPERACION_MS).toISOString();
      bd.delete(intentosLogin).where(lt(intentosLogin.fecha, limite)).run();
    },
  };
};

/** @typedef {ReturnType<typeof crearIntentosLogin>} IntentosLogin */
