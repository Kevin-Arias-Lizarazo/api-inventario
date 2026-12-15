// @ts-check
// Outbox queue for cloud sync (S2): its own SQLite file, opened with the shared helper and migrated
// with its own numbered SQL files. One row per local transaction event (P12): seq contiguous from 1,
// the chain link (hashPrevio/hash) and the cambios payload the cloud applier needs. Nothing is
// captured here; the capture port writes through `registrar`.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirSqlite } from '#plataforma/db/conexion.js';
import { migrar } from '#plataforma/db/migrador.js';
import { HASH_GENESIS } from './dominio.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIR_MIGRACIONES = path.join(RAIZ, 'drizzle', 'nube-cola');
const HEX64 = /^[0-9a-f]{64}$/;

/** @typedef {import('./dominio.js').CambioCola} CambioCola */
/** @typedef {import('./dominio.js').EventoCola} EventoCola */
/**
 * @typedef {EventoCola & { instalacionId: string | null, creadoEn: string }} EventoGuardado
 */

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Path of the first `password_hash` key at any depth, or null. The queue is append-only and the
 * cloud rejects any event that carries one (ACT R11.B.1), so such a row would never be sendable.
 * @param {unknown} valor
 * @param {string} ruta
 * @returns {string | null}
 */
const rutaPasswordHash = (valor, ruta) => {
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i++) {
      const encontrada = rutaPasswordHash(valor[i], `${ruta}.${i}`);
      if (encontrada) return encontrada;
    }
    return null;
  }
  if (!esObjeto(valor)) return null;
  for (const [clave, hijo] of Object.entries(valor)) {
    const aqui = ruta ? `${ruta}.${clave}` : clave;
    if (clave === 'password_hash') return aqui;
    const encontrada = rutaPasswordHash(hijo, aqui);
    if (encontrada) return encontrada;
  }
  return null;
};

/**
 * @typedef {{
 *   ruta: string,
 *   reloj: { ahoraIso: () => string },
 *   encadenar: (eventoSinHash: { seq: number, hashPrevio: string, cambios: CambioCola[] }) => string,
 * }} OpcionesCola
 * encadenar: the chain core (S5) computing the event hash; sync because better-sqlite3 is sync.
 */

/**
 * @param {OpcionesCola} opciones
 */
export const crearColaNube = ({ ruta, reloj, encadenar }) => {
  const sqlite = abrirSqlite(ruta);
  try {
    migrar(sqlite, DIR_MIGRACIONES, reloj);
  } catch (err) {
    sqlite.close();
    throw err;
  }

  /**
   * @param {{ seq: unknown, instalacion_id: unknown, hash_previo: unknown, hash: unknown, cambios: unknown, creado_en: unknown }} f
   * @returns {EventoGuardado}
   */
  const aEvento = (f) => ({
    seq: Number(f.seq),
    hashPrevio: String(f.hash_previo),
    hash: String(f.hash),
    cambios: /** @type {CambioCola[]} */ (JSON.parse(String(f.cambios))),
    instalacionId: f.instalacion_id === null || f.instalacion_id === undefined ? null : String(f.instalacion_id),
    creadoEn: String(f.creado_en),
  });

  /**
   * Appends one event for a local transaction and returns it with its chain link assigned.
   * @param {{ cambios: CambioCola[], instalacionId?: string | null }} entrada
   * @returns {EventoCola}
   */
  const registrar = ({ cambios, instalacionId = null }) => {
    if (!Array.isArray(cambios) || cambios.length === 0) {
      throw new TypeError('cambios: debe ser una lista con al menos un cambio');
    }
    const prohibida = rutaPasswordHash(cambios, 'cambios');
    if (prohibida) throw new Error(`${prohibida}: no se permite guardar contraseñas en la cola de sincronización`);

    return sqlite.transaction(() => {
      const ultimo = /** @type {{ seq: number, hash: string } | undefined} */ (
        sqlite.prepare('SELECT seq, hash FROM cambios ORDER BY seq DESC LIMIT 1').get());
      const seq = ultimo ? ultimo.seq + 1 : 1;
      const hashPrevio = ultimo ? ultimo.hash : HASH_GENESIS;
      const hash = encadenar({ seq, hashPrevio, cambios });
      if (typeof hash !== 'string' || !HEX64.test(hash)) {
        throw new Error('hash: el encadenado debe devolver 64 caracteres hexadecimales en minúsculas');
      }
      sqlite.prepare(`INSERT INTO cambios (seq, instalacion_id, hash_previo, hash, cambios, estado, creado_en)
        VALUES (?, ?, ?, ?, ?, 'pendiente', ?)`).run(seq, instalacionId, hashPrevio, hash, JSON.stringify(cambios), reloj.ahoraIso());
      return { seq, hashPrevio, hash, cambios };
    })();
  };

  /**
   * Events not confirmed yet, in ascending seq order (the next lote to send).
   * @param {{ limite?: number }} [opciones]
   * @returns {EventoGuardado[]}
   */
  const pendientes = ({ limite } = {}) => {
    const filas = limite === undefined
      ? sqlite.prepare(`SELECT seq, instalacion_id, hash_previo, hash, cambios, creado_en
          FROM cambios WHERE estado = 'pendiente' ORDER BY seq`).all()
      : sqlite.prepare(`SELECT seq, instalacion_id, hash_previo, hash, cambios, creado_en
          FROM cambios WHERE estado = 'pendiente' ORDER BY seq LIMIT ?`).all(limite);
    return /** @type {any[]} */ (filas).map(aEvento);
  };

  /**
   * Marks the pending events up to `hastaSeq` as confirmed (cloud 200, `aceptadoHasta`).
   * @param {number} hastaSeq
   * @returns {number} rows confirmed by this call
   */
  const marcarConfirmados = (hastaSeq) => {
    if (!Number.isSafeInteger(hastaSeq) || hastaSeq < 0) {
      throw new TypeError('hastaSeq: debe ser un entero mayor o igual que 0');
    }
    return sqlite.prepare(`UPDATE cambios SET estado = 'confirmado', confirmado_en = ?
      WHERE estado = 'pendiente' AND seq <= ?`).run(reloj.ahoraIso(), hastaSeq).changes;
  };

  /** @returns {number} last seq ever appended (0 on an empty queue) */
  const ultimoSeq = () => Number(/** @type {{ seq: unknown }} */ (
    sqlite.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM cambios').get()).seq);

  /**
   * One stored event with its chain link, confirmed or not (chain repair on 409).
   * @param {number} seq
   * @returns {EventoGuardado | null}
   */
  const evento = (seq) => {
    const fila = sqlite.prepare(`SELECT seq, instalacion_id, hash_previo, hash, cambios, creado_en
      FROM cambios WHERE seq = ?`).get(seq);
    return fila ? aEvento(/** @type {any} */ (fila)) : null;
  };

  /** @returns {{ cantidad: number, masAntiguoEn: string | null }} */
  const resumenPendientes = () => {
    const fila = /** @type {{ cantidad: unknown, mas_antiguo: unknown } | undefined} */ (
      sqlite.prepare(`SELECT COUNT(*) AS cantidad,
        (SELECT creado_en FROM cambios WHERE estado = 'pendiente' ORDER BY creado_en ASC, seq ASC LIMIT 1) AS mas_antiguo
        FROM cambios WHERE estado = 'pendiente'`).get());
    return {
      cantidad: Number(fila?.cantidad ?? 0),
      masAntiguoEn: fila?.mas_antiguo == null ? null : String(fila.mas_antiguo),
    };
  };

  return { registrar, pendientes, marcarConfirmados, ultimoSeq, evento, resumenPendientes, cerrar: () => sqlite.close() };
};

/** @typedef {ReturnType<typeof crearColaNube>} ColaNube */
