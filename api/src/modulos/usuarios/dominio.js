// @ts-check
// Users and access levels. Root is identified by niveles_acceso.usuario_raiz_id of the ROOT row.

/** @typedef {'ROOT' | 'ADMIN' | 'SUPERVISOR' | 'USUARIO' | 'LECTOR'} Nivel */

/**
 * @typedef {{
 *   id: number,
 *   username: string,
 *   passwordHash: string,
 *   nombre: string | null,
 *   nivel: string | null,
 *   activo: boolean | null,
 *   fechaCreacion: string | null,
 *   ultimoAcceso: string | null,
 *   fechaBloqueo: string | null,
 *   motivoBloqueo: string | null,
 * }} Usuario
 */

/** @typedef {Omit<Usuario, 'id'>} UsuarioNuevo */

/** Levels an ADMIN may create or assign. */
export const NIVELES_GESTIONABLES = ['SUPERVISOR', 'USUARIO', 'LECTOR'];

/** @param {string | null | undefined} nivel */
export const nivelGestionable = (nivel) => !!nivel && NIVELES_GESTIONABLES.includes(nivel.toUpperCase());

/** @param {string | null | undefined} username */
export const normalizarUsername = (username) => (username == null ? '' : username.trim().toLowerCase());

/**
 * @param {Usuario} u
 * @returns {Omit<Usuario, 'passwordHash'>}
 */
export const vistaPublica = (u) => ({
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
