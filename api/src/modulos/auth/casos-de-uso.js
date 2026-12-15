// @ts-check
// Login, refresh rotation, logout, password changes. Port of Java AuthAplicacion with:
// persistent attempts (user delay + IP block), dummy-hash comparison for unknown users,
// rehash to cost 12 after a successful login, refresh rotation with reuse detection.
// C06: bcrypt is awaited outside the transaction, so the user is re-read and re-checked inside
// it and only the credential columns are written: a block, level change or password reset made
// by an admin while bcrypt ran is never undone and never lets a blocked user in.
// D15: attempts of the same username (login and own password change) and root-secret attempts
// of the same IP are serialized in memory, so the persistent attempt counters are read and
// written as if the requests arrived one by one.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { cumpleMinimo, bytesUtf8 } from '#nucleo/contrasenas.js';
import { crearColaPorClave } from '#nucleo/cola-por-clave.js';
import {
  CREDENCIALES_INVALIDAS, DEMASIADOS_INTENTOS, SESION_INVALIDA, aRespuesta, esNivel, normalizarUsername,
} from './dominio.js';

/** @typedef {import('./dominio.js').Usuario} Usuario */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * @typedef {{ id: number, usuarioId: number, username: string, nivel: string, accessVence: string, fechaCreacion: string, fechaFin: string, bloqueada: boolean }} Sesion
 * @typedef {{ sesion: Sesion, access: string, refresh: string, sse: string }} SesionEmitida
 */

/**
 * Only the credential columns; anything else of the user row is left as it is.
 * @typedef {{ passwordHash?: string, ultimoAcceso?: string }} CambiosCredenciales
 */

/**
 * @typedef {{
 *   usuarios: {
 *     porId: (id: number) => Usuario | null,
 *     porUsername: (u: string) => Usuario | null,
 *     actualizarCredenciales: (id: number, cambios: CambiosCredenciales) => Usuario | null,
 *     usuarioRaizId: () => number | null,
 *     primeroConNivel: (nivel: string) => Usuario | null,
 *   },
 *   sesiones: {
 *     crear: (u: { id: number, username: string, nivel: string }) => SesionEmitida,
 *     porRefresh: (refresh: string) => { sesion: Sesion | null, reutilizado: boolean, sesionReutilizadaId: number | null },
 *     rotar: (s: Sesion) => SesionEmitida,
 *     terminar: (id: number) => void,
 *     bloquear: (id: number) => void,
 *     bloquearPorUsuario: (usuarioId: number) => void,
 *     bloquearOtras: (usuarioId: number, excepto: number | null) => void,
 *   },
 *   intentos: {
 *     permitido: (username: string, ip: string) => boolean,
 *     registrarFallo: (username: string, ip: string) => void,
 *     primerRechazo: (ip: string) => boolean,
 *     limpiar: (username: string) => void,
 *     recuperacionPermitida: (ip: string) => boolean,
 *     registrarFalloRecuperacion: (ip: string) => void,
 *   },
 *   hasher: {
 *     hash: (t: string) => Promise<string>,
 *     comparar: (t: string, h: string) => Promise<boolean>,
 *     necesitaRehash: (h: string) => boolean,
 *   },
 *   secreto: { valida: (s: string | null | undefined) => Promise<boolean> },
 *   hashFicticio: () => Promise<string>,
 *   ahora: () => Date,
 *   ahoraLocal: () => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   passwordMin: number,
 * }} Puertos
 */

/**
 * @typedef {{
 *   usuarioId: number | null,
 *   username: string | null,
 *   nivel: string | null,
 *   sesionId: number | null,
 *   ip: string,
 *   auditoria: ContextoAuditoria,
 * }} Solicitante
 */

/**
 * Outcome of the login transaction: an audit reason to reject, or the saved user and session.
 * @typedef {{ rechazo: string, usuario: Usuario | null } | { rechazo: null, usuario: Usuario, emitida: SesionEmitida }} ResultadoLogin
 */

/** @param {Puertos} p */
export const crearCasosAuth = (p) => {
  // D15: one chain per normalized username, one per IP for the root-secret recovery.
  const colaUsuarios = crearColaPorClave();
  const colaRecuperacion = crearColaPorClave();

  /** @param {number} id */
  const esRaiz = (id) => {
    const raiz = p.usuarios.usuarioRaizId();
    return raiz != null && raiz === id;
  };

  /**
   * Security event in its own transaction (no data change attached).
   * @param {ContextoAuditoria} ctx
   * @param {string} accion
   * @param {{ entidadId?: number | null, motivo?: string | null, resultado?: string, despues?: unknown, username?: string | null, nivel?: string | null }} [extra]
   */
  const evento = (ctx, accion, extra = {}) => {
    const conActor = extra.username !== undefined
      ? { ...ctx, actor: { ...ctx.actor, username: extra.username, nivel: extra.nivel ?? ctx.actor.nivel } }
      : ctx;
    p.transaccion(() =>
      p.auditor.registrar(conActor, {
        accion,
        entidad: extra.entidadId != null ? { tipo: 'usuarios', id: extra.entidadId } : null,
        motivo: extra.motivo ?? null,
        resultado: extra.resultado ?? 'OK',
        despues: extra.despues,
      }),
    );
  };

  /**
   * Audit reason why a user cannot log in, or null when the account may log in.
   * @param {Usuario | null} u
   */
  const motivoSinAcceso = (u) => {
    if (!u) return 'Usuario inexistente';
    if (esRaiz(u.id)) return 'La cuenta raíz no inicia sesión';
    if (u.activo !== true) return 'Cuenta inactiva o bloqueada';
    return null;
  };

  /**
   * One login attempt. Runs serialized per normalized username (D15).
   * @param {string} nombre normalized username
   * @param {string} password
   * @param {Solicitante} sol
   */
  const intentarLogin = async (nombre, password, sol) => {
    if (!p.intentos.permitido(nombre, sol.ip)) {
      // S4: audited once per IP and window; the trail is permanent, so it must not grow per request.
      if (p.intentos.primerRechazo(sol.ip)) {
        evento(sol.auditoria, 'auth.login_fallido', { username: nombre, motivo: 'Demasiados intentos', resultado: 'FALLIDO' });
      }
      throw invalido(DEMASIADOS_INTENTOS);
    }
    const u = p.usuarios.porUsername(nombre);
    // Always run bcrypt (dummy hash for unknown users) so timing does not reveal existence.
    const hash = u?.passwordHash ?? (await p.hashFicticio());
    const coincide = bytesUtf8(password) <= 72 && (await p.hasher.comparar(password, hash));

    /**
     * @param {string} motivo
     * @param {Usuario | null} usuario the user as last read
     */
    const fallar = (motivo, usuario) => {
      p.intentos.registrarFallo(nombre, sol.ip);
      evento(sol.auditoria, 'auth.login_fallido', { username: nombre, nivel: usuario?.nivel ?? null, entidadId: usuario?.id ?? null, motivo, resultado: 'FALLIDO' });
      return invalido(CREDENCIALES_INVALIDAS);
    };
    if (!u) throw fallar('Usuario inexistente', null);
    const motivo = motivoSinAcceso(u) ?? (coincide ? null : 'Contraseña incorrecta');
    if (motivo) throw fallar(motivo, u);

    const nuevoHash = p.hasher.necesitaRehash(u.passwordHash) ? await p.hasher.hash(password) : null;
    // C06: the user is re-read inside the synchronous transaction. A block, a root change or a
    // password reset made while bcrypt ran rejects the login; a level change is kept and the
    // session takes the current level. Only password_hash (rehash) and ultimo_acceso are written.
    const r = p.transaccion(/** @returns {ResultadoLogin} */ () => {
      const actual = p.usuarios.porId(u.id);
      const rechazo = motivoSinAcceso(actual)
        ?? (actual?.passwordHash === u.passwordHash ? null : 'Contraseña incorrecta');
      if (rechazo !== null || actual === null) return { rechazo: rechazo ?? 'Usuario inexistente', usuario: actual };
      const ultimoAcceso = p.ahoraLocal();
      // N13: a successful login is never captured for sync; actualizarCredenciales registers no
      // change (the password hash stays local and ultimo_acceso is not replicated).
      const g = p.usuarios.actualizarCredenciales(actual.id, nuevoHash === null ? { ultimoAcceso } : { passwordHash: nuevoHash, ultimoAcceso });
      if (!g) return { rechazo: 'Usuario inexistente', usuario: null };
      p.intentos.limpiar(nombre);
      const e = p.sesiones.crear({ id: g.id, username: g.username, nivel: g.nivel ?? '' });
      p.auditor.registrar(
        { ...sol.auditoria, actor: { usuarioId: g.id, username: g.username, nivel: g.nivel, sesionId: e.sesion.id } },
        {
          accion: 'auth.login_ok',
          entidad: { tipo: 'usuarios', id: g.id },
          motivo: nuevoHash !== null ? 'Hash de contraseña actualizado a costo 12' : null,
        },
      );
      return { rechazo: null, usuario: g, emitida: e };
    });
    if (r.rechazo !== null) throw fallar(r.rechazo, r.usuario);
    return { accessToken: r.emitida.access, usuario: aRespuesta(r.usuario), refresh: r.emitida.refresh, sse: r.emitida.sse };
  };

  /**
   * Own password change. Runs serialized per username (D15): it shares the attempt counter.
   * @param {string} nombre username of the session (or of the command)
   * @param {{ actual?: string | null, nueva: string }} cmd
   * @param {Solicitante} sol
   */
  const cambiarPropia = async (nombre, cmd, sol) => {
    const u = p.usuarios.porUsername(nombre);
    if (!u) throw noEncontrado('Usuario no encontrado');
    if (esRaiz(u.id)) throw invalido('La cuenta raíz no puede cambiar su contraseña por aquí');
    if (!p.intentos.permitido(nombre, sol.ip)) throw invalido(DEMASIADOS_INTENTOS);
    if (!(await p.hasher.comparar(cmd.actual ?? '', u.passwordHash))) {
      p.intentos.registrarFallo(nombre, sol.ip);
      throw invalido('La contraseña actual no es correcta');
    }
    p.intentos.limpiar(nombre);
    const hash = await p.hasher.hash(cmd.nueva);
    // C06: re-read inside the transaction and write only password_hash, so a block or a level
    // change made while bcrypt ran stays. If the password itself changed meanwhile, the check of
    // the current password above no longer holds.
    p.transaccion(() => {
      const actual = p.usuarios.porId(u.id);
      if (!actual) throw noEncontrado('Usuario no encontrado');
      if (esRaiz(actual.id)) throw invalido('La cuenta raíz no puede cambiar su contraseña por aquí');
      if (actual.passwordHash !== u.passwordHash) throw invalido('La contraseña actual no es correcta');
      p.usuarios.actualizarCredenciales(actual.id, { passwordHash: hash });
      p.auditor.registrar(sol.auditoria, { accion: 'auth.cambiar_contrasena', entidad: { tipo: 'usuarios', id: actual.id }, motivo: 'Cambio de contraseña propia' });
    });
    p.sesiones.bloquearOtras(u.id, sol.sesionId);
  };

  return {
    /**
     * @param {{ username?: string | null, password?: string | null }} cmd
     * @param {Solicitante} sol
     */
    async login(cmd, sol) {
      const nombre = normalizarUsername(cmd.username);
      const password = cmd.password ?? '';
      if (nombre === '' || password.trim() === '') throw invalido(CREDENCIALES_INVALIDAS);
      return colaUsuarios.ejecutar(nombre, () => intentarLogin(nombre, password, sol));
    },

    /**
     * Rotates the refresh token. Presenting an already-rotated token revokes its session.
     * @param {string | null | undefined} refresh
     * @param {Solicitante} sol
     */
    renovar(refresh, sol) {
      if (!refresh || refresh.trim() === '') throw invalido(SESION_INVALIDA);
      const r = p.sesiones.porRefresh(refresh);
      if (r.reutilizado && r.sesionReutilizadaId != null) {
        p.sesiones.bloquear(r.sesionReutilizadaId);
        evento(sol.auditoria, 'auth.reutilizacion_token', { motivo: `Refresh rotado reutilizado; sesión ${r.sesionReutilizadaId} revocada`, resultado: 'FALLIDO' });
        throw invalido(SESION_INVALIDA);
      }
      const s = r.sesion;
      if (!s || s.bloqueada) throw invalido(SESION_INVALIDA);
      if (Date.parse(s.fechaFin) < p.ahora().getTime()) throw invalido('Sesión expirada');
      const u = p.usuarios.porUsername(s.username);
      if (!u || u.activo !== true) throw invalido(SESION_INVALIDA);
      const e = p.sesiones.rotar(s);
      return { accessToken: e.access, usuario: aRespuesta(u), refresh: e.refresh, sse: e.sse };
    },

    /**
     * @param {string | null | undefined} refresh
     * @param {Solicitante} sol
     */
    logout(refresh, sol) {
      if (refresh && refresh.trim() !== '') {
        const { sesion } = p.sesiones.porRefresh(refresh);
        if (sesion && (sol.usuarioId == null || sol.usuarioId === sesion.usuarioId)) p.sesiones.terminar(sesion.id);
      }
      evento(sol.auditoria, 'auth.logout');
    },

    /** @param {Solicitante} sol */
    me(sol) {
      if (!sol.username) throw noEncontrado(SESION_INVALIDA);
      const u = p.usuarios.porUsername(sol.username);
      if (!u) throw noEncontrado('Usuario no encontrado');
      return aRespuesta(u);
    },

    /**
     * Own password change. Other sessions of the user are revoked; the current one survives.
     * @param {{ username?: string | null, actual?: string | null, nueva?: string | null }} cmd
     * @param {Solicitante} sol
     */
    async cambiarContrasena(cmd, sol) {
      if (!cumpleMinimo(cmd.nueva, p.passwordMin)) {
        throw invalido(`La nueva contraseña debe tener al menos ${p.passwordMin} caracteres`);
      }
      const nueva = /** @type {string} */ (cmd.nueva);
      if (bytesUtf8(nueva) > 72) throw invalido('La contraseña no puede superar 72 bytes');
      const nombre = sol.username ?? cmd.username ?? '';
      await colaUsuarios.ejecutar(normalizarUsername(nombre), () => cambiarPropia(nombre, { actual: cmd.actual, nueva }, sol));
    },

    /**
     * Password reset of a third party: by ADMIN (USUARIO/LECTOR targets) or by ROOT via the
     * recovery secret (only the admin account).
     * @param {{ usuarioId: number | null, contrasena?: string | null, secretoRoot?: string | null }} cmd
     * @param {Solicitante} sol
     */
    async cambiarContrasenaTercero(cmd, sol) {
      if (!cumpleMinimo(cmd.contrasena, p.passwordMin)) {
        throw invalido(`La nueva contraseña debe tener al menos ${p.passwordMin} caracteres`);
      }
      if (bytesUtf8(/** @type {string} */ (cmd.contrasena)) > 72) throw invalido('La contraseña no puede superar 72 bytes');
      let porRaiz = false;
      if (cmd.secretoRoot && cmd.secretoRoot.trim() !== '') {
        const secretoRoot = cmd.secretoRoot;
        // D15: root-secret attempts of the same IP are checked one after another.
        await colaRecuperacion.ejecutar(sol.ip, async () => {
          if (!p.intentos.recuperacionPermitida(sol.ip)) throw invalido('Demasiados intentos. Espere unos minutos');
          if (!(await p.secreto.valida(secretoRoot))) {
            p.intentos.registrarFalloRecuperacion(sol.ip);
            evento(sol.auditoria, 'auth.recuperar_admin', { username: 'root', nivel: 'ROOT', motivo: 'Secreto raíz inválido', resultado: 'FALLIDO' });
            throw invalido('Secreto raíz inválido');
          }
        });
        porRaiz = true;
      }

      /**
       * Rules on the target, checked before bcrypt and again inside the transaction (C06).
       * @param {Usuario} o
       */
      const exigirObjetivoValido = (o) => {
        if (esRaiz(o.id)) throw invalido('No es posible cambiar la contraseña de root');
        if (porRaiz) {
          if (!esNivel(o.nivel, 'ADMIN')) throw invalido('ROOT solo puede restablecer la contraseña del admin');
          return;
        }
        if (o.id === sol.usuarioId) throw invalido('Use Mi cuenta para cambiar su propia contraseña');
        if (!esNivel(o.nivel, 'USUARIO') && !esNivel(o.nivel, 'LECTOR')) {
          throw invalido('Solo es posible cambiar la contraseña de usuarios USUARIO o LECTOR');
        }
      };

      /** @type {Usuario} */
      let objetivo;
      if (porRaiz) {
        const o = cmd.usuarioId != null ? p.usuarios.porId(cmd.usuarioId) : p.usuarios.primeroConNivel('ADMIN');
        if (!o) throw noEncontrado(cmd.usuarioId != null ? 'Usuario no encontrado' : 'No existe una cuenta de administrador');
        objetivo = o;
      } else {
        if (sol.usuarioId == null || !esNivel(sol.nivel, 'ADMIN')) throw invalido('Acción permitida solo para administrador o root');
        if (cmd.usuarioId == null) throw invalido('Debe indicar el usuario de destino');
        const o = p.usuarios.porId(cmd.usuarioId);
        if (!o) throw noEncontrado('Usuario no encontrado');
        objetivo = o;
      }
      exigirObjetivoValido(objetivo);

      const hash = await p.hasher.hash(/** @type {string} */ (cmd.contrasena));
      const ctx = porRaiz
        ? { ...sol.auditoria, actor: { usuarioId: null, username: 'root', nivel: 'ROOT', sesionId: null } }
        : sol.auditoria;
      // C06: the target may have changed (e.g. promoted to SUPERVISOR) while bcrypt ran: re-check
      // it inside the transaction and write only password_hash (a block made meanwhile stays).
      p.transaccion(() => {
        const actual = p.usuarios.porId(objetivo.id);
        if (!actual) throw noEncontrado('Usuario no encontrado');
        exigirObjetivoValido(actual);
        p.usuarios.actualizarCredenciales(actual.id, { passwordHash: hash });
        p.auditor.registrar(ctx, {
          accion: 'auth.restablecer_contrasena',
          entidad: { tipo: 'usuarios', id: actual.id },
          motivo: `Contraseña restablecida para ${actual.username}`,
        });
      });
      p.sesiones.bloquearPorUsuario(objetivo.id);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosAuth>} CasosAuth */
