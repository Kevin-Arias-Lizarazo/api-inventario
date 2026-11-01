// @ts-check
// Audit query view. Keeps the Java EventoLog shape so Auditoria.jsx keeps working.

/**
 * @typedef {{
 *   seq: number,
 *   fecha: string,
 *   usuario: string | null,
 *   rol: string | null,
 *   ip: string | null,
 *   metodo: string | null,
 *   ruta: string | null,
 *   recurso: string | null,
 *   accion: string,
 *   resultado: string,
 *   duracionMs: number | null,
 *   detalle: string | null,
 *   entidadId: string | null,
 *   cambios: unknown[],
 *   hash: string,
 * }} EventoVista
 */

/**
 * @typedef {{ fecha: string | null, usuario: string | null, accion: string | null, resultado: string | null }} FiltrosAuditoria
 * fecha: local day as YYYY-MM-DD (or the legacy dd_MM_yyyy names returned by /fechas).
 */

/**
 * Accepts "YYYY-MM-DD" or legacy "dd_MM_yyyy"; returns "YYYY-MM-DD" or null when unparseable.
 * @param {string | null | undefined} fecha
 */
export const normalizarFecha = (fecha) => {
  if (!fecha || fecha.trim() === '') return null;
  const f = fecha.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(f)) return f;
  const m = /^(\d{2})_(\d{2})_(\d{4})$/.exec(f);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/** @param {string} isoDia YYYY-MM-DD @returns {string} dd_MM_yyyy */
export const aNombreLegado = (isoDia) => {
  const [a, m, d] = isoDia.split('-');
  return `${d}_${m}_${a}`;
};
