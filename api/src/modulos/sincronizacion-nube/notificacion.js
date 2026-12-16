// @ts-check
// N5 divergence notice sent to POST /api/notificaciones (docs/contratos/notificaciones.md §5.2):
// the body carries the cloud cursor (`esperado`) and the local chain facts persisted on pause.

export const MOTIVO_DIVERGENCIA_N5 = 'divergencia-n5';
export const MENSAJE_DIVERGENCIA_N5 = 'La cadena local no coincide con la nube';

/**
 * @typedef {{
 *   ultimoSeqConfirmado: number,
 *   ultimoHash: string,
 *   ultimoSeq: number,
 *   loteDesdeSeq: number,
 *   loteHastaSeq: number,
 * }} LocalDivergencia
 */

/**
 * @typedef {{
 *   evento: {
 *     tipo: 'divergencia',
 *     motivo: string,
 *     mensaje: string,
 *     esperado: { seq: number, hashPrevio: string } | null,
 *     local: LocalDivergencia,
 *     ocurridoEn: string,
 *   },
 * }} AvisoDivergenciaNube
 */

/** @param {unknown} valor @returns {valor is Record<string, unknown>} */
const esObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/**
 * Builds the exact request body the cloud notification route expects for an N5 divergence.
 * @param {{ detalle: Record<string, unknown> | null, ocurridoEn: string }} entrada
 * @returns {AvisoDivergenciaNube}
 */
export const construirAvisoDivergencia = ({ detalle, ocurridoEn }) => {
  if (!esObjeto(detalle)) throw new TypeError('detalle: es obligatorio para avisar la divergencia');
  const esperado = esObjeto(detalle.esperado)
    ? {
      seq: Number(detalle.esperado.seq),
      hashPrevio: String(detalle.esperado.hashPrevio),
    }
    : null;
  const local = detalle.local;
  if (!esObjeto(local)) throw new TypeError('detalle.local: es obligatorio para avisar la divergencia');
  return {
    evento: {
      tipo: 'divergencia',
      motivo: MOTIVO_DIVERGENCIA_N5,
      mensaje: MENSAJE_DIVERGENCIA_N5,
      esperado,
      local: {
        ultimoSeqConfirmado: Number(local.ultimoSeqConfirmado),
        ultimoHash: String(local.ultimoHash),
        ultimoSeq: Number(local.ultimoSeq),
        loteDesdeSeq: Number(local.loteDesdeSeq),
        loteHastaSeq: Number(local.loteHastaSeq),
      },
      ocurridoEn,
    },
  };
};
