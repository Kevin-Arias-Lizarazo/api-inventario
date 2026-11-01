// @ts-check
// Branded base types. Money is stored in cents and quantities in thousandths.
import { invalido } from './errores.js';

/** @typedef {number & { readonly __marca: 'Centavos' }} Centavos */
/** @typedef {number & { readonly __marca: 'Milesimas' }} Milesimas */
/** @typedef {number & { readonly __marca: 'Id' }} Id */

/**
 * @param {number} n integer amount in cents (may be negative for compensating entries)
 * @returns {Centavos}
 */
export const centavos = (n) => {
  if (!Number.isSafeInteger(n)) throw invalido('Monto inválido', 'MONTO_INVALIDO');
  return /** @type {Centavos} */ (n);
};

/**
 * @param {number} n integer quantity in thousandths
 * @returns {Milesimas}
 */
export const milesimas = (n) => {
  if (!Number.isSafeInteger(n)) throw invalido('Cantidad inválida', 'CANTIDAD_INVALIDA');
  return /** @type {Milesimas} */ (n);
};

/**
 * Converts a decimal number coming from JSON (pesos) to cents, rounding half-even.
 * @param {number} pesos
 * @returns {Centavos}
 */
export const pesosACentavos = (pesos) => centavos(redondearMitadPar(pesos * 100));

/** @param {Centavos} c @returns {number} */
export const centavosAPesos = (c) => c / 100;

/**
 * @param {number} cantidad decimal quantity
 * @returns {Milesimas}
 */
export const aMilesimas = (cantidad) => milesimas(redondearMitadPar(cantidad * 1000));

/** @param {Milesimas} m @returns {number} */
export const deMilesimas = (m) => m / 1000;

/**
 * Banker's rounding to the nearest integer, tolerant to binary float noise.
 * @param {number} x
 * @returns {number}
 */
export const redondearMitadPar = (x) => {
  if (!Number.isFinite(x)) throw invalido('Número inválido', 'NUMERO_INVALIDO');
  const r = Math.round(x * 1e6) / 1e6; // strip float noise like 12.5000000001
  const piso = Math.floor(r);
  const diff = r - piso;
  if (diff > 0.5) return piso + 1;
  if (diff < 0.5) return piso;
  return piso % 2 === 0 ? piso : piso + 1;
};

/** @param {number} n @returns {Id} */
export const id = (n) => {
  if (!Number.isSafeInteger(n) || n <= 0) throw invalido('Identificador inválido', 'ID_INVALIDO');
  return /** @type {Id} */ (n);
};
