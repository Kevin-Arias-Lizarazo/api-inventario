// @ts-check
// Installation rules (pure).

/** Alphabet of the generated temporary admin password (Java InstalacionAplicacion). */
export const CARACTERES_CLAVE = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
export const LONGITUD_CLAVE_TEMPORAL = 14;

/**
 * @param {(maxExclusivo: number) => number} enteroHasta
 * @returns {string}
 */
export const generarClaveTemporal = (enteroHasta) => {
  let s = '';
  for (let i = 0; i < LONGITUD_CLAVE_TEMPORAL; i++) s += CARACTERES_CLAVE[enteroHasta(CARACTERES_CLAVE.length)];
  return s;
};

/**
 * @typedef {{
 *   id: number, username: string, nombre: string | null, nivel: string | null, activo: boolean | null,
 *   fechaCreacion: string | null, ultimoAcceso: string | null, fechaBloqueo: string | null, motivoBloqueo: string | null,
 * }} UsuarioRespuesta
 */

/**
 * @param {UsuarioRespuesta & { passwordHash?: string }} u
 * @returns {UsuarioRespuesta}
 */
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
