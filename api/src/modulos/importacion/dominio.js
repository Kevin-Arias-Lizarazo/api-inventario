// @ts-check
// CSV import rules (Java ImportacionAplicacion): header + rows, one catalog item per row,
// per-row errors "Fila N: <mensaje>" without aborting the import.
import { invalido } from '#nucleo/errores.js';

/** @typedef {'proveedores' | 'materiales' | 'consumibles' | 'epp'} RecursoImportable */

/** @typedef {{ linea: number, celdas: string[] }} FilaCsv */

/** @typedef {{ creados: number, errores: string[] }} ResultadoImportacion */

const RECURSOS = ['proveedores', 'materiales', 'consumibles', 'epp'];

/**
 * @param {string} rec lowercased resource
 * @returns {rec is RecursoImportable}
 */
export const esImportable = (rec) => RECURSOS.includes(rec);

/**
 * Java pre-checks on the raw text: blank -> "CSV vacío"; fewer than two lines (String.split
 * drops trailing empty strings) -> header-and-row message.
 * @param {string} csv
 */
export const validarTextoCsv = (csv) => {
  if (csv.trim() === '') throw invalido('CSV vacío');
  const lineas = csv.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop();
  if (lineas.length < 2) throw invalido('El CSV debe tener encabezado y al menos una fila');
};

/**
 * Header name (trimmed, lowercased) -> column index; later duplicates win (Java HashMap.put).
 * @param {string[]} encabezados
 * @returns {Map<string, number>}
 */
export const indiceEncabezados = (encabezados) => {
  const idx = new Map();
  encabezados.forEach((h, i) => idx.set(h.trim().toLowerCase(), i));
  return idx;
};

/**
 * Java celda(): missing column or blank value -> null, otherwise trimmed.
 * @param {string[]} cols
 * @param {Map<string, number>} idx
 * @param {string} clave
 * @returns {string | null}
 */
export const celda = (cols, idx, clave) => {
  const i = idx.get(clave);
  if (i == null || i >= cols.length) return null;
  const v = cols[i].trim();
  return v === '' ? null : v;
};

/**
 * Java skips blank lines (`lineas[i].isBlank()`).
 * @param {string[]} cols
 */
export const filaVacia = (cols) => cols.every((c) => c.trim() === '');

/**
 * @param {number} linea 1-based line number (header = 1)
 * @param {unknown} e
 */
export const errorDeFila = (linea, e) => `Fila ${linea}: ${e instanceof Error ? e.message : String(e)}`;

/** @param {string} recurso as received in the path */
export const recursoNoSoportado = (recurso) => invalido(`Recurso no soportado: ${recurso}`);
