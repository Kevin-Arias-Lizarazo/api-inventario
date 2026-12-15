// @ts-check
// Transaction port of the composition root: transactional change notifier (C16) and the capture
// seam for cloud sync (S3).
// - transaccion(fn) runs fn in a better-sqlite3 transaction; a nested call becomes a savepoint.
// - Notifications and captured changes issued while a transaction is open are buffered per level.
//   A level that commits (or releases its savepoint) merges its buffers into its parent; the
//   outermost commit publishes each notified resource once and flushes the captured changes as
//   one event to the capture port (one event per local transaction, P12). A level whose fn throws
//   (or whose COMMIT fails) discards only its own buffers: a failing imported row never announces
//   anything, and a rolled-back operation captures nothing.
// - Notifications and captured changes issued outside any transaction go out immediately.
// - password_hash never leaves this seam: the cloud rejects any event that carries one (ACT
//   R11.B.1). Without an injected capture port the recorder is a no-op.
// better-sqlite3 transactions are synchronous (async work goes before them), so the level stack
// cannot interleave between requests.
import { getTableColumns, getTableName } from 'drizzle-orm';

/**
 * One row change as the cloud applier receives it (P1, contract §2.2): SQL column names in
 * `clave` (only the primary key) and in `fila` (only on upsert).
 * @typedef {{
 *   tabla: string,
 *   op: 'upsert' | 'borrar',
 *   clave: Record<string, unknown>,
 *   fila?: Record<string, unknown>,
 * }} CambioCapturado
 */

/**
 * Capture port of the composition: receives the changes of one local transaction as one event.
 * Injected into the transaction seam (queue adapter); absent, capture is a no-op.
 * @typedef {{ registrar: (cambios: CambioCapturado[]) => void }} PuertoCaptura
 */

/**
 * Buffered capture recorder handed to the repositories: one change per write. Writes inside a
 * transaction accumulate in its level; outside one they flush at once.
 * @typedef {{ registrar: (cambio: CambioCapturado) => void }} Captura
 */

/** No-op recorder for repositories built without a capture port. @type {Captura} */
export const SIN_CAPTURA = { registrar() {} };

/**
 * Copies a value removing every `password_hash` key at any depth.
 * @param {unknown} valor
 * @returns {unknown}
 */
const sinPasswordHash = (valor) => {
  if (Array.isArray(valor)) return valor.map(sinPasswordHash);
  if (typeof valor !== 'object' || valor === null) return valor;
  /** @type {Record<string, unknown>} */
  const copia = {};
  for (const [clave, hijo] of Object.entries(valor)) {
    if (clave === 'password_hash') continue;
    copia[clave] = sinPasswordHash(hijo);
  }
  return copia;
};

/**
 * Upsert change of a Drizzle row: `fila` uses the SQL column names and `clave` holds the primary
 * key columns of the table.
 * @param {any} tabla Drizzle table
 * @param {Record<string, unknown>} fila row with Drizzle property names
 * @returns {CambioCapturado}
 */
export const cambioUpsert = (tabla, fila) => {
  const columnas = /** @type {Record<string, { name: string, primary: boolean }>} */ (getTableColumns(tabla));
  /** @type {Record<string, unknown>} */
  const filaSql = {};
  /** @type {Record<string, unknown>} */
  const clave = {};
  for (const [propiedad, valor] of Object.entries(fila)) {
    const columna = columnas[propiedad];
    if (!columna) continue;
    filaSql[columna.name] = valor;
    if (columna.primary) clave[columna.name] = valor;
  }
  return { tabla: getTableName(tabla), op: 'upsert', clave, fila: filaSql };
};

/**
 * Delete change of a row, keyed by its SQL primary-key columns.
 * @param {any} tabla Drizzle table
 * @param {Record<string, unknown>} clave
 * @returns {CambioCapturado}
 */
export const cambioBorrar = (tabla, clave) => ({ tabla: getTableName(tabla), op: 'borrar', clave });

/**
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   publicar: (recurso: string) => void,
 *   captura?: PuertoCaptura,
 * }} deps `publicar` sends one notification to the SSE clients (cambios.publicar); `captura`
 *   receives one event per outermost commit (no-op when omitted)
 */
export const crearTransaccion = ({ sqlite, publicar, captura }) => {
  /** @type {{ avisos: Set<string>, cambios: CambioCapturado[] }[]} open levels, outermost first */
  const niveles = [];

  /**
   * Runs fn as one level; the level is closed whether it commits or rolls back.
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  const ejecutarNivel = (fn) => {
    try {
      return sqlite.transaction(fn)();
    } finally {
      niveles.pop();
    }
  };

  /** @type {import('#nucleo/puertos.js').Transaccion} */
  const transaccion = (fn) => {
    /** @type {{ avisos: Set<string>, cambios: CambioCapturado[] }} */
    const nivel = { avisos: new Set(), cambios: [] };
    niveles.push(nivel);
    const resultado = ejecutarNivel(fn);
    // Only reached after a commit (or a released savepoint).
    const padre = niveles.at(-1);
    if (padre) {
      for (const r of nivel.avisos) padre.avisos.add(r);
      padre.cambios.push(...nivel.cambios);
    } else {
      for (const r of nivel.avisos) publicar(r);
      if (captura && nivel.cambios.length > 0) {
        captura.registrar(nivel.cambios.map((c) => /** @type {CambioCapturado} */ (sinPasswordHash(c))));
      }
    }
    return resultado;
  };

  /** @type {import('#nucleo/puertos.js').Notificador} */
  const notificador = {
    publicar(recurso) {
      const actual = niveles.at(-1);
      if (actual) actual.avisos.add(recurso);
      else publicar(recurso);
    },
  };

  /** @type {Captura} */
  const capturaEnNivel = {
    registrar(cambio) {
      const actual = niveles.at(-1);
      if (actual) actual.cambios.push(cambio);
      else if (captura) captura.registrar([/** @type {CambioCapturado} */ (sinPasswordHash(cambio))]);
    },
  };

  return { transaccion, notificador, captura: capturaEnNivel };
};
