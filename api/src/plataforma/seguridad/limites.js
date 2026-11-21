// @ts-check
// Rate limits with a SQLite store (sesiones.db) so counters survive restarts.
import { rateLimit } from 'express-rate-limit';
import { eq, lt } from 'drizzle-orm';
import { limites } from '../db/esquema-sesiones.js';

/** @typedef {import('express-rate-limit').Store} Store */

/**
 * express-rate-limit Store backed by the `limites` table.
 * @implements {Store}
 */
class AlmacenSqlite {
  /**
   * @param {import('../db/conexion.js').BdSesiones} bd
   * @param {string} prefijo
   */
  constructor(bd, prefijo) {
    this.bd = bd;
    this.prefix = prefijo;
    this.ventanaMs = 60_000;
    this.localKeys = false;
  }

  /** @param {import('express-rate-limit').Options} opciones */
  init(opciones) {
    this.ventanaMs = opciones.windowMs;
  }

  /** @param {string} clave */
  async get(clave) {
    const f = this.bd.select().from(limites).where(eq(limites.clave, this.prefix + clave)).get();
    if (!f || f.reinicio <= Date.now()) return undefined;
    return { totalHits: f.hits, resetTime: new Date(f.reinicio) };
  }

  /** @param {string} clave */
  async increment(clave) {
    const k = this.prefix + clave;
    const ahora = Date.now();
    const r = this.bd.transaction((tx) => {
      const f = tx.select().from(limites).where(eq(limites.clave, k)).get();
      if (!f || f.reinicio <= ahora) {
        const nuevo = { clave: k, hits: 1, reinicio: ahora + this.ventanaMs };
        tx.insert(limites).values(nuevo).onConflictDoUpdate({ target: limites.clave, set: { hits: 1, reinicio: nuevo.reinicio } }).run();
        return nuevo;
      }
      tx.update(limites).set({ hits: f.hits + 1 }).where(eq(limites.clave, k)).run();
      return { ...f, hits: f.hits + 1 };
    });
    return { totalHits: r.hits, resetTime: new Date(r.reinicio) };
  }

  /** @param {string} clave */
  async decrement(clave) {
    const k = this.prefix + clave;
    const f = this.bd.select().from(limites).where(eq(limites.clave, k)).get();
    if (f && f.hits > 0) this.bd.update(limites).set({ hits: f.hits - 1 }).where(eq(limites.clave, k)).run();
  }

  /** @param {string} clave */
  async resetKey(clave) {
    this.bd.delete(limites).where(eq(limites.clave, this.prefix + clave)).run();
  }

  async resetAll() {
    this.bd.delete(limites).run();
  }

  purgar() {
    this.bd.delete(limites).where(lt(limites.reinicio, Date.now())).run();
  }
}

/**
 * @param {{ bdSesiones: import('../db/conexion.js').BdSesiones, globalPorMinuto: number, authPorMinuto: number }} opciones
 */
export const crearLimites = ({ bdSesiones, globalPorMinuto, authPorMinuto }) => {
  const mensaje = { mensaje: 'Demasiadas peticiones. Espere unos minutos' };
  const almacenGlobal = new AlmacenSqlite(bdSesiones, 'g:');
  const almacenAuth = new AlmacenSqlite(bdSesiones, 'a:');
  return {
    global: rateLimit({
      windowMs: 60_000,
      limit: globalPorMinuto,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: almacenGlobal,
      message: mensaje,
      // The SSE subscription counts like any request: one hit per connection, so a live stream
      // costs nothing more, while anonymous reconnect floods (401 without a valid sse_token) stay
      // limited. (An earlier skip compared req.path, which is relative to the /api mount, and
      // never matched; exempting it would only remove the limit from an unauthenticated path.)
    }),
    auth: rateLimit({
      windowMs: 60_000,
      limit: authPorMinuto,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: almacenAuth,
      message: mensaje,
    }),
    purgar() {
      almacenGlobal.purgar();
      almacenAuth.purgar();
    },
  };
};
