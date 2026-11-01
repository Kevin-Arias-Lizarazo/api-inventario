// @ts-check
// Password rules shared by auth, usuarios and instalacion (pure).
import { invalido } from './errores.js';

/** @param {string} texto */
export const bytesUtf8 = (texto) => {
  let n = 0;
  for (const ch of texto) {
    const c = /** @type {number} */ (ch.codePointAt(0));
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

/**
 * bcrypt silently ignores bytes beyond 72: reject instead of truncating.
 * @param {string | null | undefined} contrasena
 */
export const validarLongitudMaxima = (contrasena) => {
  if (contrasena != null && bytesUtf8(contrasena) > 72) throw invalido('La contraseña no puede superar 72 bytes');
};

/**
 * @param {string | null | undefined} contrasena
 * @param {number} minimo
 */
export const cumpleMinimo = (contrasena, minimo) => contrasena != null && [...contrasena].length >= minimo;
