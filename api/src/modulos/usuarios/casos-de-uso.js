// @ts-check
// User administration (ADMIN only). Port of Java UsuarioAplicacion with audit events and
// session revocation on level change / block.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import { cumpleMinimo, validarLongitudMaxima } from '#nucleo/contrasenas.js';
import { nivelGestionable, normalizarUsername, vistaPublica } from './dominio.js';

/** @typedef {import('./dominio.js').Usuario} Usuario */
/** @typedef {ReturnType<typeof vistaPublica>} UsuarioPublico */

/**
 * @typedef {{
 *   todos: () => Usuario[],
 *   porId: (id: number) => Usuario | null,
 *   porUsername: (username: string) => Usuario | null,
 *   insertar: (u: import('./dominio.js').UsuarioNuevo) => Usuario,
 *   actualizar: (u: Usuario) => Usuario,
 *   usuarioRaizId: () => number | null,
 * }} PuertoUsuarios
 */

/**
 * @typedef {{
 *   usuarios: PuertoUsuarios,
 *   revocarSesiones: (usuarioId: number) => void,
 *   hashear: (texto: string) => Promise<string>,
 *   ahoraLocal: () => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   passwordMin: number,
 * }} Puertos
 */

/** @typedef {{ usuarioId: number, auditoria: import('../../nucleo/puertos.js').ContextoAuditoria }} Actor */

/** @param {Puertos} p */
export const crearCasosUsuarios = (p) => {
  /** @param {number} id @param {Actor} actor */
  const obtenerGestionable = (id, actor) => {
    const u = p.usuarios.porId(id);
    if (!u) throw noEncontrado('Usuario no encontrado');
    const raiz = p.usuarios.usuarioRaizId();
    if (raiz != null && raiz === u.id) throw conflicto('La cuenta root no se puede modificar');
    if (u.id === actor.usuarioId) throw conflicto('No puede modificar su propia cuenta desde administración');
    return u;
  };

  /**
   * @param {Usuario} antes
   * @param {Usuario} cambio
   * @param {Actor} actor
   * @param {string} accion
   * @param {boolean} revocar
   */
  const guardarAuditado = (antes, cambio, actor, accion, revocar) => {
    const guardado = p.transaccion(() => {
      const g = p.usuarios.actualizar(cambio);
      p.auditor.registrar(actor.auditoria, {
        accion,
        entidad: { tipo: 'usuarios', id: g.id },
        antes: vistaPublica(antes),
        despues: vistaPublica(g),
      });
      return g;
    });
    if (revocar) p.revocarSesiones(guardado.id);
    return vistaPublica(guardado);
  };

  return {
    /** @returns {UsuarioPublico[]} */
    listar() {
      const raiz = p.usuarios.usuarioRaizId();
      return p.usuarios.todos().filter((u) => raiz == null || u.id !== raiz).map(vistaPublica);
    },

    /**
     * @param {{ username?: string | null, nombre?: string | null, contrasena?: string | null, nivel?: string | null }} cmd
     * @param {Actor} actor
     */
    async crear(cmd, actor) {
      const username = normalizarUsername(cmd.username);
      if (username === '' || !cumpleMinimo(cmd.contrasena, p.passwordMin)) {
        throw invalido(`El usuario es obligatorio y la contraseña debe tener al menos ${p.passwordMin} caracteres`);
      }
      validarLongitudMaxima(cmd.contrasena);
      if (!nivelGestionable(cmd.nivel)) throw invalido('Solo se pueden crear usuarios con nivel SUPERVISOR, USUARIO o LECTOR');
      if (p.usuarios.porUsername(username)) throw conflicto('Ya existe un usuario con ese nombre');
      const passwordHash = await p.hashear(/** @type {string} */ (cmd.contrasena));
      const creado = p.transaccion(() => {
        if (p.usuarios.porUsername(username)) throw conflicto('Ya existe un usuario con ese nombre');
        const u = p.usuarios.insertar({
          username,
          passwordHash,
          nombre: cmd.nombre ?? null,
          nivel: /** @type {string} */ (cmd.nivel),
          activo: true,
          fechaCreacion: p.ahoraLocal(),
          ultimoAcceso: null,
          fechaBloqueo: null,
          motivoBloqueo: null,
        });
        p.auditor.registrar(actor.auditoria, {
          accion: 'usuarios.crear',
          entidad: { tipo: 'usuarios', id: u.id },
          despues: vistaPublica(u),
        });
        return u;
      });
      return vistaPublica(creado);
    },

    /** @param {number} id @param {string | null | undefined} nivel @param {Actor} actor */
    cambiarNivel(id, nivel, actor) {
      if (!nivelGestionable(nivel)) throw invalido('Solo se puede asignar el nivel SUPERVISOR, USUARIO o LECTOR');
      const u = obtenerGestionable(id, actor);
      return guardarAuditado(u, { ...u, nivel: /** @type {string} */ (nivel) }, actor, 'usuarios.cambiar_nivel', true);
    },

    /** @param {number} id @param {Actor} actor */
    bloquear(id, actor) {
      const u = obtenerGestionable(id, actor);
      return guardarAuditado(
        u,
        { ...u, activo: false, fechaBloqueo: p.ahoraLocal(), motivoBloqueo: 'Bloqueado por el administrador' },
        actor,
        'usuarios.bloquear',
        true,
      );
    },

    /** @param {number} id @param {Actor} actor */
    desbloquear(id, actor) {
      const u = obtenerGestionable(id, actor);
      return guardarAuditado(u, { ...u, activo: true, fechaBloqueo: null, motivoBloqueo: null }, actor, 'usuarios.desbloquear', false);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosUsuarios>} CasosUsuarios */
