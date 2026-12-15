// @ts-check
// Persisted emitter state (S5/S6): paused flag, reason, Retry-After deadline, divergence detail
// and the resume cursor after a convergent 409. Lives in its own SQLite file next to the queue
// (the queue's migration list is already frozen) and is read by the T5 process and pendientes route.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirSqlite } from '#plataforma/db/conexion.js';
import { migrar } from '#plataforma/db/migrador.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIR_MIGRACIONES = path.join(RAIZ, 'drizzle', 'nube-estado');

/**
 * @typedef {{
 *   pausado: boolean,
 *   motivo: string | null,
 *   reintentarHasta: string | null,
 *   detalle: Record<string, unknown> | null,
 *   desdeSeq: number | null,
 *   actualizadoEn: string | null,
 * }} EstadoEmisor
 */

/** @typedef {Partial<Omit<EstadoEmisor, 'actualizadoEn'>>} CambiosEstado */

/** @type {EstadoEmisor} */
const ESTADO_INICIAL = {
  pausado: false,
  motivo: null,
  reintentarHasta: null,
  detalle: null,
  desdeSeq: null,
  actualizadoEn: null,
};

/** @param {unknown} valor @returns {valor is Record<string, unknown>} */
const esObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/**
 * @param {{
 *   ruta: string,
 *   reloj: { ahoraIso: () => string },
 * }} opciones
 */
export const crearEstadoEmisor = ({ ruta, reloj }) => {
  const sqlite = abrirSqlite(ruta);
  try {
    migrar(sqlite, DIR_MIGRACIONES, reloj);
  } catch (err) {
    sqlite.close();
    throw err;
  }

  /** @returns {EstadoEmisor} */
  const leer = () => {
    const fila = /** @type {{
     *   pausado: unknown, motivo: unknown, reintentar_hasta: unknown,
     *   detalle: unknown, desde_seq: unknown, actualizado_en: unknown,
     * } | undefined} */ (sqlite.prepare(`SELECT pausado, motivo, reintentar_hasta, detalle, desde_seq, actualizado_en
      FROM estado_emisor WHERE id = 1`).get());
    if (!fila) return { ...ESTADO_INICIAL };
    return {
      pausado: Number(fila.pausado) === 1,
      motivo: fila.motivo === null ? null : String(fila.motivo),
      reintentarHasta: fila.reintentar_hasta === null ? null : String(fila.reintentar_hasta),
      detalle: fila.detalle === null ? null : /** @type {Record<string, unknown>} */ (JSON.parse(String(fila.detalle))),
      desdeSeq: fila.desde_seq === null ? null : Number(fila.desde_seq),
      actualizadoEn: fila.actualizado_en === null ? null : String(fila.actualizado_en),
    };
  };

  /**
   * Merges `cambios` into the persisted state and returns the stored state.
   * @param {CambiosEstado} cambios
   * @returns {EstadoEmisor}
   */
  const guardar = (cambios) => {
    const siguiente = { ...leer(), ...cambios };
    if (typeof siguiente.pausado !== 'boolean') throw new TypeError('pausado: debe ser booleano');
    if (siguiente.motivo !== null && typeof siguiente.motivo !== 'string') throw new TypeError('motivo: debe ser texto o null');
    if (siguiente.reintentarHasta !== null && typeof siguiente.reintentarHasta !== 'string') {
      throw new TypeError('reintentarHasta: debe ser texto o null');
    }
    if (siguiente.detalle !== null && !esObjeto(siguiente.detalle)) {
      throw new TypeError('detalle: debe ser un objeto o null');
    }
    if (siguiente.desdeSeq !== null && (!Number.isSafeInteger(siguiente.desdeSeq) || siguiente.desdeSeq < 1)) {
      throw new TypeError('desdeSeq: debe ser un entero mayor o igual que 1 o null');
    }
    const actualizadoEn = reloj.ahoraIso();
    sqlite.prepare(`INSERT INTO estado_emisor (
        id, pausado, motivo, reintentar_hasta, detalle, desde_seq, actualizado_en
      ) VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        pausado = excluded.pausado,
        motivo = excluded.motivo,
        reintentar_hasta = excluded.reintentar_hasta,
        detalle = excluded.detalle,
        desde_seq = excluded.desde_seq,
        actualizado_en = excluded.actualizado_en`).run(
      siguiente.pausado ? 1 : 0,
      siguiente.motivo,
      siguiente.reintentarHasta,
      siguiente.detalle === null ? null : JSON.stringify(siguiente.detalle),
      siguiente.desdeSeq,
      actualizadoEn,
    );
    return { ...siguiente, actualizadoEn };
  };

  return { leer, guardar, cerrar: () => sqlite.close() };
};
