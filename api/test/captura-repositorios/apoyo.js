// @ts-check
// Shared test support for S3 capture tests: an in-memory inventario.db migrated to the current
// schema, a transaction port wired to a recording capture sink, and assertions for the captured
// change shape ({tabla, op, clave, fila} of P1).
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../../src/plataforma/db/esquema/index.js';
import { migrar } from '../../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { crearTransaccion } from '../../src/plataforma/db/transaccion.js';

export const DIR_PRINCIPAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'principal');

/** @typedef {import('../../src/plataforma/db/transaccion.js').CambioCapturado} CambioCapturado */

export const prepararCaptura = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR_PRINCIPAL, crearRelojSistema('America/Bogota'));
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {CambioCapturado[][]} */
  const eventos = [];
  const { transaccion, notificador, captura } = crearTransaccion({
    sqlite,
    publicar: () => {},
    captura: { registrar: (cambios) => { eventos.push(cambios); } },
  });
  /** Every change captured so far, flattened in flush order. @returns {CambioCapturado[]} */
  const cambios = () => eventos.flat();
  return { sqlite, bd, transaccion, notificador, captura, eventos, cambios };
};

/**
 * Sorted SQL column names of a table, read from SQLite itself.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {string} tabla
 */
export const columnasDe = (sqlite, tabla) =>
  /** @type {{ name: string }[]} */ (sqlite.prepare('SELECT name FROM pragma_table_info(?)').all(tabla))
    .map((c) => c.name).sort();

/**
 * Asserts one captured upsert: table, key, and a `fila` carrying exactly the table's SQL columns
 * (minus password_hash, which never leaves the capture seam) with the given value subset.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {CambioCapturado} cambio
 * @param {{ tabla: string, clave: Record<string, unknown>, valores?: Record<string, unknown> }} esperado
 */
export const afirmarUpsert = (sqlite, cambio, { tabla, clave, valores = {} }) => {
  assert.equal(cambio.tabla, tabla);
  assert.equal(cambio.op, 'upsert');
  assert.deepEqual(cambio.clave, clave);
  const fila = /** @type {Record<string, unknown>} */ (cambio.fila);
  assert.deepEqual(Object.keys(fila).sort(), columnasDe(sqlite, tabla).filter((c) => c !== 'password_hash'));
  for (const [columna, valor] of Object.entries(clave)) assert.deepEqual(fila[columna], valor);
  for (const [columna, valor] of Object.entries(valores)) assert.deepEqual(fila[columna], valor);
};

/**
 * Asserts one captured delete: table and key only, with no `fila` (P1).
 * @param {CambioCapturado} cambio
 * @param {{ tabla: string, clave: Record<string, unknown> }} esperado
 */
export const afirmarBorrar = (cambio, { tabla, clave }) => {
  assert.equal(cambio.tabla, tabla);
  assert.equal(cambio.op, 'borrar');
  assert.deepEqual(cambio.clave, clave);
  assert.equal('fila' in cambio, false);
};
