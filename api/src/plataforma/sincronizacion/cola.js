// @ts-check
// Outbox for nube-inventario: its own SQLite file (sincronizacion.db), never inventario.db, opened
// with the same abrirSqlite as the other databases so it runs in WAL with busy_timeout.
// One event per local transaction (P12); every row is pendiente until the cloud confirms its seq.
// The emitter state (confirmed chain head and the N5 pause) lives in the same file, table
// estado_emisor, so arming, confirmation and pause travel with the rows they describe.
//
// NOT atomic with inventario.db: two SQLite files in WAL share no commit, so a crash between the
// business write and the event insert can lose a change or keep an event whose change never
// committed. Accepted by the owner (Decisión del dueño (2026-12-09)): divergence surfaces as the
// cloud's 409 and is reported by the periodic per-table summary (P17).
import { abrirSqlite } from '../db/conexion.js';
import { HASH_GENESIS } from './cadena.js';
import { ESQUEMA_VERSION, migrarCola } from './esquema.js';

export { ESQUEMA_VERSION };

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Why the emitter stopped updating the cloud (S6): 'divergencia' is the N5 409 that does not
 * converge (the only one that also notifies the cloud), 'rechazado' a 400, 'credencial' a 401 and
 * 'lote-grande' a 413 on a single-event batch. The local inventory keeps working in every case.
 * @typedef {'divergencia' | 'rechazado' | 'credencial' | 'lote-grande'} MotivoPausa
 */

/**
 * Emitter state persisted in the outbox file (table estado_emisor, one row). `ultimoSeqConfirmado`
 * and `ultimoHash` are the head of the chain the cloud confirmed (protocolo §2.6); `pausado` stops
 * the cloud updates while the local inventory never stops (N5).
 * @typedef {{
 *   ultimoSeqConfirmado: number,
 *   ultimoHash: string,
 *   pausado: boolean,
 *   pausadoMotivo: MotivoPausa | null,
 *   pausadoEn: string | null,
 * }} EstadoEmisor
 */

/** Fresh state of an emitter that has never confirmed anything. @returns {EstadoEmisor} */
export const estadoEmisorInicial = () => ({
  ultimoSeqConfirmado: 0,
  ultimoHash: HASH_GENESIS,
  pausado: false,
  pausadoMotivo: null,
  pausadoEn: null,
});

const MOTIVOS_PAUSA = new Set(['divergencia', 'rechazado', 'credencial', 'lote-grande']);

/**
 * @param {EstadoEmisor} estado
 * @returns {EstadoEmisor} the same state, structurally validated
 */
const validarEstadoEmisor = (estado) => {
  /** @param {unknown} motivo */
  const invalido = (motivo) => new Error(`Estado del emisor inválido: ${motivo}`);
  if (estado === null || typeof estado !== 'object') throw invalido('debe ser un objeto');
  const { ultimoSeqConfirmado, ultimoHash, pausado, pausadoMotivo, pausadoEn } = estado;
  if (!Number.isSafeInteger(ultimoSeqConfirmado) || ultimoSeqConfirmado < 0) {
    throw invalido('ultimoSeqConfirmado debe ser un entero >= 0');
  }
  if (typeof ultimoHash !== 'string' || !HEX64.test(ultimoHash)) {
    throw invalido('ultimoHash debe ser 64 caracteres hex en minúsculas');
  }
  if (typeof pausado !== 'boolean') throw invalido('pausado debe ser booleano');
  if (pausadoMotivo !== null && (typeof pausadoMotivo !== 'string' || !MOTIVOS_PAUSA.has(pausadoMotivo))) {
    throw invalido('pausadoMotivo desconocido');
  }
  if (pausadoEn !== null && typeof pausadoEn !== 'string') throw invalido('pausadoEn debe ser texto ISO');
  if (pausado && (pausadoMotivo === null || pausadoEn === null)) {
    throw invalido('una pausa necesita motivo y fecha');
  }
  if (!pausado && (pausadoMotivo !== null || pausadoEn !== null)) {
    throw invalido('un emisor activo no lleva motivo ni fecha de pausa');
  }
  return { ultimoSeqConfirmado, ultimoHash, pausado, pausadoMotivo, pausadoEn };
};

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
 *   guardarHash: (id: number, hash: string) => number,
 *   hashDeSeq: (seq: number) => string | null,
 *   idsDesdeSeq: (seq: number) => number[],
 *   ultimoSeq: () => number,
 *   leerEstadoEmisor: () => EstadoEmisor,
 *   guardarEstadoEmisor: (estado: EstadoEmisor) => EstadoEmisor,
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
    "UPDATE cambios SET estado = 'pendiente', seq_evento = NULL, hash = NULL WHERE id = ?",
  );
  const asignarSeqEvento = sqlite.prepare(
    "UPDATE cambios SET seq_evento = ? WHERE id = ? AND estado = 'pendiente' AND seq_evento IS NULL",
  );
  const guardarHashEvento = sqlite.prepare(
    "UPDATE cambios SET hash = ? WHERE id = ? AND estado = 'pendiente'",
  );
  const leerMaxSeq = sqlite.prepare('SELECT COALESCE(MAX(seq_evento), 0) AS max FROM cambios');
  const leerHashDeSeq = sqlite.prepare('SELECT hash FROM cambios WHERE seq_evento = ?');
  const leerIdsDesdeSeq = sqlite.prepare(
    'SELECT id FROM cambios WHERE seq_evento IS NOT NULL AND seq_evento >= ? ORDER BY seq_evento',
  );
  const leerEstadoFila = sqlite.prepare(
    'SELECT ultimo_seq_confirmado, ultimo_hash, pausado, pausado_motivo, pausado_en FROM estado_emisor WHERE id = 1',
  );
  const guardarEstadoFila = sqlite.prepare(`
INSERT INTO estado_emisor (id, ultimo_seq_confirmado, ultimo_hash, pausado, pausado_motivo, pausado_en, actualizado_en)
VALUES (1, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  ultimo_seq_confirmado = excluded.ultimo_seq_confirmado,
  ultimo_hash = excluded.ultimo_hash,
  pausado = excluded.pausado,
  pausado_motivo = excluded.pausado_motivo,
  pausado_en = excluded.pausado_en,
  actualizado_en = excluded.actualizado_en`);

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
   * Puts events back in the pending queue and drops their `seq_evento` and `hash`, so the chain
   * reassigns a contiguous seq and hash when the batch is rebuilt.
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

  /**
   * Stores the chain hash of an armed event (its seq does not change; only pendiente rows).
   * @param {number} id
   * @param {string} hash 64 lowercase hex characters
   * @returns {number} rows changed (always 1)
   */
  const guardarHash = (id, hash) => {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('id debe ser un entero positivo');
    if (typeof hash !== 'string' || !HEX64.test(hash)) {
      throw new Error('hash debe ser 64 caracteres hex en minúsculas');
    }
    const cambios = guardarHashEvento.run(hash, id).changes;
    if (cambios !== 1) throw new Error(`No se pudo guardar el hash del evento ${id}: no está pendiente`);
    return cambios;
  };

  /**
   * Chain head for `seq`: its stored hash, HASH_GENESIS for seq 0, or null when no row holds that seq
   * (or its hash was never stored).
   * @param {number} seq
   * @returns {string | null}
   */
  const hashDeSeq = (seq) => {
    if (!Number.isInteger(seq) || seq < 0) return null;
    if (seq === 0) return HASH_GENESIS;
    const fila = /** @type {{ hash: unknown } | undefined} */ (leerHashDeSeq.get(seq));
    if (fila === undefined || fila.hash === null || fila.hash === undefined) return null;
    return String(fila.hash);
  };

  /**
   * Ids of every event holding a seq at or above `seq` (pendiente or confirmado), in seq order.
   * @param {number} seq
   * @returns {number[]}
   */
  const idsDesdeSeq = (seq) => {
    if (!Number.isInteger(seq) || seq < 1) return [];
    return /** @type {{ id: unknown }[]} */ (leerIdsDesdeSeq.all(seq)).map((fila) => Number(fila.id));
  };

  /** @returns {EstadoEmisor} */
  const leerEstadoEmisor = () => {
    const fila = /** @type {{
     *   ultimo_seq_confirmado: unknown, ultimo_hash: unknown, pausado: unknown,
     *   pausado_motivo: unknown, pausado_en: unknown,
     * } | undefined} */ (leerEstadoFila.get());
    if (fila === undefined) return estadoEmisorInicial();
    return validarEstadoEmisor({
      ultimoSeqConfirmado: Number(fila.ultimo_seq_confirmado),
      ultimoHash: String(fila.ultimo_hash),
      pausado: Number(fila.pausado) === 1,
      pausadoMotivo: /** @type {MotivoPausa | null} */ (fila.pausado_motivo === null ? null : String(fila.pausado_motivo)),
      pausadoEn: fila.pausado_en === null ? null : String(fila.pausado_en),
    });
  };

  /**
   * Writes the whole emitter state (one row, id = 1) in the outbox file.
   * @param {EstadoEmisor} estado
   * @returns {EstadoEmisor} the stored state
   */
  const guardarEstadoEmisor = (estado) => {
    const limpio = validarEstadoEmisor(estado);
    guardarEstadoFila.run(
      limpio.ultimoSeqConfirmado, limpio.ultimoHash, limpio.pausado ? 1 : 0,
      limpio.pausadoMotivo, limpio.pausadoEn, reloj.ahoraIso(),
    );
    return limpio;
  };

  return {
    ruta,
    agregarEvento,
    tomarPendientes,
    confirmar,
    reencolar,
    asignarSeq,
    guardarHash,
    hashDeSeq,
    idsDesdeSeq,
    ultimoSeq,
    leerEstadoEmisor,
    guardarEstadoEmisor,
    cerrar: () => sqlite.close(),
  };
};
