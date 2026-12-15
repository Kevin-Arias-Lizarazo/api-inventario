// @ts-check
// Drizzle adapter for usuarios and niveles_acceso.
import { asc, eq, sql } from 'drizzle-orm';
import { usuarios, nivelesAcceso } from '#plataforma/db/esquema/index.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('./dominio.js').Usuario} Usuario */

/** @param {typeof usuarios.$inferSelect} f @returns {Usuario} */
const aDominio = (f) => ({
  id: f.id,
  username: f.username,
  passwordHash: f.passwordHash,
  nombre: f.nombre,
  nivel: f.nivelAcceso,
  activo: f.activo,
  fechaCreacion: f.fechaCreacion,
  ultimoAcceso: f.ultimoAcceso,
  fechaBloqueo: f.fechaBloqueo,
  motivoBloqueo: f.motivoBloqueo,
});

/** @param {import('./dominio.js').UsuarioNuevo} u */
const aFila = (u) => ({
  username: u.username,
  passwordHash: u.passwordHash,
  nombre: u.nombre,
  nivelAcceso: u.nivel,
  activo: u.activo,
  fechaCreacion: u.fechaCreacion,
  ultimoAcceso: u.ultimoAcceso,
  fechaBloqueo: u.fechaBloqueo,
  motivoBloqueo: u.motivoBloqueo,
});

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 */
export const crearRepositorioUsuarios = (bd, captura = CAPTURA_NULA) => ({
  /** @returns {Usuario[]} */
  todos: () => bd.select().from(usuarios).orderBy(asc(usuarios.id)).all().map(aDominio),

  /** @param {number} id @returns {Usuario | null} */
  porId: (id) => {
    const f = bd.select().from(usuarios).where(eq(usuarios.id, id)).get();
    return f ? aDominio(f) : null;
  },

  /** @param {string} username @returns {Usuario | null} */
  porUsername: (username) => {
    const f = bd.select().from(usuarios).where(eq(usuarios.username, username)).get();
    return f ? aDominio(f) : null;
  },

  /** @param {import('./dominio.js').UsuarioNuevo} u @returns {Usuario} */
  insertar: (u) => {
    const f = bd.insert(usuarios).values(aFila(u)).returning().get();
    // The port strips password_hash: the cloud has no such column (protocolo §2.2).
    captura.registrar({ tabla: 'usuarios', op: 'alta', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  /** @param {Usuario} u @returns {Usuario} */
  actualizar: (u) => {
    const f = bd.update(usuarios).set(aFila(u)).where(eq(usuarios.id, u.id)).returning().get();
    captura.registrar({ tabla: 'usuarios', op: 'cambio', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  /**
   * C06: writes only the credential columns (password_hash, ultimo_acceso), so the level, the
   * active flag and the block data are never rewritten from a stale read. Null when the user
   * does not exist.
   * @param {number} id
   * @param {{ passwordHash?: string, ultimoAcceso?: string | null }} cambios
   * @returns {Usuario | null}
   */
  // No capture (N13): every write here is a credential write. password_hash never leaves the
  // machine and the login's ultimo_acceso update generates no sync event.
  actualizarCredenciales: (id, cambios) => {
    /** @type {{ passwordHash?: string, ultimoAcceso?: string | null }} */
    const columnas = {};
    if (cambios.passwordHash !== undefined) columnas.passwordHash = cambios.passwordHash;
    if (cambios.ultimoAcceso !== undefined) columnas.ultimoAcceso = cambios.ultimoAcceso;
    const f = Object.keys(columnas).length === 0
      ? bd.select().from(usuarios).where(eq(usuarios.id, id)).get()
      : bd.update(usuarios).set(columnas).where(eq(usuarios.id, id)).returning().get();
    return f ? aDominio(f) : null;
  },

  /** @param {string} nivel */
  existeConNivel: (nivel) =>
    !!bd.select({ id: usuarios.id }).from(usuarios).where(sql`upper(${usuarios.nivelAcceso}) = ${nivel.toUpperCase()}`).get(),

  /** @param {string} nivel @returns {Usuario | null} */
  primeroConNivel: (nivel) => {
    const f = bd.select().from(usuarios).where(sql`upper(${usuarios.nivelAcceso}) = ${nivel.toUpperCase()}`).orderBy(asc(usuarios.id)).get();
    return f ? aDominio(f) : null;
  },

  /** @returns {number | null} */
  usuarioRaizId: () => {
    const f = bd.select({ id: nivelesAcceso.usuarioRaizId }).from(nivelesAcceso).where(sql`upper(${nivelesAcceso.codigo}) = 'ROOT'`).get();
    return f?.id ?? null;
  },

  /** @param {number} usuarioId */
  fijarUsuarioRaiz: (usuarioId) => {
    bd.update(nivelesAcceso).set({ usuarioRaizId: usuarioId }).where(sql`upper(${nivelesAcceso.codigo}) = 'ROOT'`).run();
    const f = bd.select().from(nivelesAcceso).where(sql`upper(${nivelesAcceso.codigo}) = 'ROOT'`).get();
    if (f) captura.registrar({ tabla: 'niveles_acceso', op: 'cambio', clave: { id: f.id }, fila: f });
  },
});

/** @typedef {ReturnType<typeof crearRepositorioUsuarios>} RepositorioUsuarios */
