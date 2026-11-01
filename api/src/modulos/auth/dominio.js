// @ts-check
// Authentication rules (pure).

/**
 * @typedef {{
 *   id: number, username: string, passwordHash: string, nombre: string | null, nivel: string | null,
 *   activo: boolean | null, fechaCreacion: string | null, ultimoAcceso: string | null,
 *   fechaBloqueo: string | null, motivoBloqueo: string | null,
 * }} Usuario
 */

/**
 * @typedef {{
 *   id: number, username: string, nombre: string | null, nivel: string | null, activo: boolean | null,
 *   fechaCreacion: string | null, ultimoAcceso: string | null, fechaBloqueo: string | null, motivoBloqueo: string | null,
 * }} UsuarioRespuesta
 */

export const CREDENCIALES_INVALIDAS = 'Credenciales inválidas';
export const DEMASIADOS_INTENTOS = 'Demasiados intentos fallidos. Espere unos minutos';
export const SESION_INVALIDA = 'Sesión inválida';

/** @param {string | null | undefined} username */
export const normalizarUsername = (username) => (username == null ? '' : username.trim().toLowerCase());

/** @param {Usuario} u @returns {UsuarioRespuesta} */
export const aRespuesta = (u) => ({
  id: u.id,
  username: u.username,
  nombre: u.nombre,
  nivel: u.nivel,
  activo: u.activo,
  fechaCreacion: u.fechaCreacion,
  ultimoAcceso: u.ultimoAcceso,
  fechaBloqueo: u.fechaBloqueo,
  motivoBloqueo: u.motivoBloqueo,
});

/** @param {string | null | undefined} nivel @param {string} esperado */
export const esNivel = (nivel, esperado) => (nivel ?? '').toUpperCase() === esperado;
