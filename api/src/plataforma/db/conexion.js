// @ts-check
// Opens the two SQLite files (inventario.db and sesiones.db) with Drizzle over better-sqlite3.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import * as esquema from './esquema/index.js';
import * as esquemaSesiones from './esquema-sesiones.js';

/** @typedef {import('drizzle-orm/better-sqlite3').BetterSQLite3Database<typeof esquema>} Bd */
/** @typedef {import('drizzle-orm/better-sqlite3').BetterSQLite3Database<typeof esquemaSesiones>} BdSesiones */
/**
 * Transaction handle passed to synchronous transaction callbacks.
 * @typedef {Parameters<Parameters<Bd['transaction']>[0]>[0]} Tx
 */
/** @typedef {Bd | Tx} BdOTx */

/**
 * @param {string} ruta
 * @returns {import('better-sqlite3').Database}
 */
export const abrirSqlite = (ruta) => {
  mkdirSync(path.dirname(ruta), { recursive: true });
  const sqlite = new Database(ruta);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    sqlite.pragma('synchronous = NORMAL');
  } catch (err) {
    // A corrupt file fails on the first statement (the open itself is lazy): do not leak the handle.
    sqlite.close();
    throw err;
  }
  return sqlite;
};

/**
 * @param {{ rutaBd: string, rutaBdSesiones: string }} config
 */
export const abrirBasesDeDatos = (config) => {
  const sqlite = abrirSqlite(config.rutaBd);
  const sqliteSesiones = abrirSqlite(config.rutaBdSesiones);
  /** @type {Bd} */
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {BdSesiones} */
  const bdSesiones = drizzle({ client: sqliteSesiones, schema: esquemaSesiones });
  return {
    sqlite,
    sqliteSesiones,
    bd,
    bdSesiones,
    cerrar() {
      sqlite.close();
      sqliteSesiones.close();
    },
  };
};

/** @typedef {ReturnType<typeof abrirBasesDeDatos>} BasesDeDatos */

export { esquema, esquemaSesiones };
