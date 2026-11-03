// @ts-check
// Money at the HTTP boundary: pesos with at most 2 decimals <-> integer cents, converted exactly
// (string arithmetic, no float rounding). Used only by the esquemas.js adapters.
import { invalido } from './errores.js';

export const MONTO_DECIMALES = 'El monto admite máximo 2 decimales';

const PESOS = /^(-?)(\d+)(?:\.(\d+))?$/;

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/**
 * Pesos (max 2 decimals) -> integer cents, exactly. Empty -> null.
 * More than 2 decimals -> 400 "El monto admite máximo 2 decimales"; malformed -> 400 "Monto inválido".
 * @param {number | string | null | undefined} v
 * @returns {number | null}
 */
export const aCentavos = (v) => {
  if (vacio(v)) return null;
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v).trim();
  // Numbers like 1e-7 or 1e21 are not plain decimals: reject them as malformed amounts.
  const m = PESOS.exec(s);
  if (!m) {
    if (/^-?\d+(\.\d+)?e-\d+$/i.test(s)) throw invalido(MONTO_DECIMALES);
    throw invalido('Monto inválido');
  }
  const [, signo, enteros, decimales = ''] = m;
  if (decimales.replace(/0+$/, '').length > 2) throw invalido(MONTO_DECIMALES);
  const c = Number(enteros) * 100 + Number(decimales.slice(0, 2).padEnd(2, '0'));
  if (!Number.isSafeInteger(c)) throw invalido('Monto inválido');
  return signo === '-' ? -c : c;
};

/**
 * Integer cents -> pesos (exact for every safe integer: c / 100 is the closest double).
 * @param {number | null} c
 */
export const aPesos = (c) => (c == null ? null : c / 100);
