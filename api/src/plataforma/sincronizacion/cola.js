// @ts-check
// Outbox for nube-inventario: its own SQLite file (sincronizacion.db), never inventario.db, opened
// with the same abrirSqlite as the other databases so it runs in WAL with busy_timeout.
// One event per local transaction (P12); every row is pendiente until the cloud confirms its seq.
//
// NOT atomic with inventario.db: two SQLite files in WAL share no commit, so a crash between the
// business write and the event insert can lose a change or keep an event whose change never
// committed. Accepted by the owner (Decisión del dueño (2026-12-09)): divergence surfaces as the
// cloud's 409 and is reported by the periodic per-table summary (P17).
import { abrirSqlite } from '../db/conexion.js';
import { ESQUEMA_VERSION, migrarCola } from './esquema.js';

export { ESQUEMA_VERSION };

/**
 * One row change as it travels in the batch (protocolo §2.2, P1). `op` is 'upsert' with `fila`, or
 * 'borrar' without it; `clave` carries only the primary key column, by its SQL name.
 * @typedef {{
 *   tabla: string,
 *   op: 'upsert' | 'borrar',
 *   clave: Record<string, unknown>,
 *   fila?: Record<string, unknown>,
 * }} Cambio
 */

/**
 * Pending event read from the outbox; the chain owns `seqEvento` (see asignarSeq).
 * @typedef {{
 *   id: number,
 *   creadoEn: string,
 *   cambios: Cambio[],
 *   seqEvento: number | null,
 * }} EventoPendiente
 */

/**
 * Port the emitter (modulos/sincronizacion-nube) uses; declared here because only dependencias/
 * owns contratos.js.
 * @typedef {{
 *   agregarEvento: (cambios: Cambio[]) => { id: number, creadoEn: string },
 *   tomarPendientes: (limite: number, maxBytes: number) => EventoPendiente[],
 *   confirmar: (ids: number[]) => number,
 *   reencolar: (ids: number[]) => number,
 *   asignarSeq: (ids: number[]) => number[],
 *   ultimoSeq: () => number,
 *   cerrar: () => void,
 * }} ColaSalida
 */

/** Tables the cloud never replicates (protocolo §2.7): an event naming one is a capture bug. */
const TABLAS_NO_REPLICADAS = new Set(['auditoria', 'intentos_login', 'esquema_version', 'sesiones']);

/**
 * `password_hash` is forbidden anywhere inside an event: the cloud answers 400 and stores nothing
 * (protocolo §2.2). The capture layer strips it before calling here; the outbox refuses it again.
 * @param {unknown} valor
 * @returns {boolean}
 */
const contienePasswordHash = (valor) => {
  if (Array.isArray(valor)) return valor.some(contienePasswordHash);
  if (valor === null || typeof valor !== 'object') return false;
  const objeto = /** @type {Record<string, unknown>} */ (valor);
  return Object.keys(objeto).some((k) => k === 'password_hash' || contienePasswordHash(objeto[k]));
};

/**
 * Spanish reason why one change cannot be stored, or null when it is acceptable.
 * @param {unknown} cambio
 * @returns {string | null}
 */
const motivoRechazo = (cambio) => {
  if (cambio === null || typeof cambio !== 'object' || Array.isArray(cambio)) return 'debe ser un objeto';
  const c = /** @type {Record<string, unknown>} */ (cambio);
  if (typeof c.tabla !== 'string' || c.tabla === '') return 'tabla debe ser el nombre de una tabla';
  if (TABLAS_NO_REPLICADAS.has(c.tabla)) return `la tabla ${c.tabla} no se replica en la nube`;
  if (c.op !== 'upsert' && c.op !== 'borrar') return 'op debe ser "upsert" o "borrar"';
  const clave = /** @type {Record<string, unknown> | null} */ (c.clave ?? null);
  if (clave === null || typeof clave !== 'object' || Array.isArray(clave) || Object.keys(clave).length === 0) {
    return 'clave debe ser un objeto con la columna de clave primaria';
  }
  if (contienePasswordHash(c)) return 'password_hash: no se permite replicar contraseñas';
  return null;
};

/**
 * @param {unknown} ids
 * @returns {number[]} distinct positive integers, in the given order
 */
const normalizarIds = (ids) => {
  if (!Array.isArray(ids)) throw new Error('ids debe ser una lista de identificadores de evento');
  /** @type {number[]} */
  const enteros = [];
  for (const id of ids) {
    if (!Number.isInteger(id) || /** @type {number} */ (id) < 1) {
      throw new Error('ids debe ser una lista de identificadores de evento');
    }
    if (!enteros.includes(/** @type {number} */ (id))) enteros.push(/** @type {number} */ (id));
  }
  return enteros;
};

/**
 * Opens (creating it on first use) the outbox file and applies its own migrations.
 * @param {{ ruta: string, reloj?: { ahoraIso: () => string } }} opciones `reloj` comes from
 *   dependencias in main.js; the system clock is only a fallback for isolated use.
 * @returns {ColaSalida & { ruta: string }}
 */
export const abrirCola = ({ ruta, reloj = { ahoraIso: () => new Date().toISOString() } }) => {
  const sqlite = abrirSqlite(ruta);
  try {
    migrarCola(sqlite, reloj);
  } catch (err) {
    sqlite.close();
    throw err;
  }

  const insertarEvento = sqlite.prepare(
    "INSERT INTO cambios (estado, creado_en, cambios) VALUES ('pendiente', ?, ?)",
  );
  const leerPendientes = sqlite.prepare(
    "SELECT id, creado_en, cambios, seq_evento FROM cambios WHERE estado = 'pendiente' ORDER BY id LIMIT ?",
  );
  const confirmarEvento = sqlite.prepare(
    "UPDATE cambios SET estado = 'confirmado' WHERE id = ? AND estado = 'pendiente'",
  );
  const reencolarEvento = sqlite.prepare(
    "UPDATE cambios SET estado = 'pendiente', seq_evento = NULL WHERE id = ?",
  );
  const asignarSeqEvento = sqlite.prepare(
    "UPDATE cambios SET seq_evento = ? WHERE id = ? AND estado = 'pendiente' AND seq_evento IS NULL",
  );
  const leerMaxSeq = sqlite.prepare('SELECT COALESCE(MAX(seq_evento), 0) AS max FROM cambios');

  /** @returns {number} */
  const ultimoSeq = () => Number(/** @type {{ max: unknown }} */ (leerMaxSeq.get()).max);

  /**
   * Stores one local transaction as one event. The caller dumps it after committing to
   * inventario.db; this write is not part of that transaction.
   * @param {Cambio[]} cambios non-empty list of {tabla, op, clave, fila}
   * @returns {{ id: number, creadoEn: string }}
   */
  const agregarEvento = (cambios) => {
    if (!Array.isArray(cambios) || cambios.length === 0) {
      throw new Error('Evento de sincronización rechazado: cambios debe ser una lista con al menos un cambio');
    }
    cambios.forEach((cambio, i) => {
      const motivo = motivoRechazo(cambio);
      if (motivo !== null) throw new Error(`Evento de sincronización rechazado: cambios[${i}]: ${motivo}`);
    });
    const creadoEn = reloj.ahoraIso();
    const resultado = insertarEvento.run(creadoEn, JSON.stringify(cambios));
    return { id: Number(resultado.lastInsertRowid), creadoEn };
  };

  /**
   * Oldest pending events, capped by count and by the size of their serialized `cambios`. The first
   * pending event is always returned even if it alone exceeds `maxBytes`: the batch builder
   * re-measures the real envelope and a 413 splits the batch.
   * @param {number} limite
   * @param {number} maxBytes
   * @returns {EventoPendiente[]}
   */
  const tomarPendientes = (limite, maxBytes) => {
    if (!Number.isInteger(limite) || limite < 1) throw new Error('limite debe ser un entero positivo');
    if (!Number.isInteger(maxBytes) || maxBytes < 1) throw new Error('maxBytes debe ser un entero positivo');
    /** @type {EventoPendiente[]} */
    const eventos = [];
    let bytes = 0;
    const filas = /** @type {{ id: number, creado_en: string, cambios: string, seq_evento: number | null }[]} */ (
      leerPendientes.all(limite));
    for (const fila of filas) {
      const tamano = Buffer.byteLength(fila.cambios, 'utf8');
      if (eventos.length > 0 && bytes + tamano > maxBytes) break;
      eventos.push({
        id: Number(fila.id),
        creadoEn: String(fila.creado_en),
        cambios: /** @type {Cambio[]} */ (JSON.parse(fila.cambios)),
        seqEvento: fila.seq_evento === null ? null : Number(fila.seq_evento),
      });
      bytes += tamano;
    }
    return eventos;
  };

  /**
   * Marks events as confirmed (the cloud answered 200 or duplicate). Keeps `seq_evento`.
   * @param {number[]} ids
   * @returns {number} rows changed
   */
  const confirmar = (ids) => {
    const lista = normalizarIds(ids);
    return sqlite.transaction(() => lista.reduce((total, id) => total + confirmarEvento.run(id).changes, 0))();
  };

  /**
   * Puts events back in the pending queue and drops their `seq_evento`, so the chain reassigns a
   * contiguous seq when the batch is rebuilt.
   * @param {number[]} ids
   * @returns {number} rows changed
   */
  const reencolar = (ids) => {
    const lista = normalizarIds(ids);
    return sqlite.transaction(() => lista.reduce((total, id) => total + reencolarEvento.run(id).changes, 0))();
  };

  /**
   * Assigns the next contiguous seq to the given pending events, in the given order.
   * @param {number[]} ids
   * @returns {number[]} assigned seqs, same order as `ids`
   */
  const asignarSeq = (ids) => {
    const lista = normalizarIds(ids);
    return sqlite.transaction(() => {
      let seq = ultimoSeq();
      return lista.map((id) => {
        const siguiente = seq + 1;
        if (asignarSeqEvento.run(siguiente, id).changes !== 1) {
          throw new Error(`No se pudo asignar seq al evento ${id}: no está pendiente o ya tiene seq`);
        }
        seq = siguiente;
        return siguiente;
      });
    })();
  };

  return {
    ruta,
    agregarEvento,
    tomarPendientes,
    confirmar,
    reencolar,
    asignarSeq,
    ultimoSeq,
    cerrar: () => sqlite.close(),
  };
};
