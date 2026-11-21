// @ts-check
// Login, refresh rotation, logout, password changes. Port of Java AuthAplicacion with:
// persistent attempts (user delay + IP block), dummy-hash comparison for unknown users,
// rehash to cost 12 after a successful login, refresh rotation with reuse detection.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { cumpleMinimo, bytesUtf8 } from '#nucleo/contrasenas.js';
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
 * @typedef {{
 *   usuarios: {
 *     porId: (id: number) => Usuario | null,
 *     porUsername: (u: string) => Usuario | null,
 *     actualizar: (u: Usuario) => Usuario,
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

/** @param {Puertos} p */
export const crearCasosAuth = (p) => {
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

  return {
    /**
     * @param {{ username?: string | null, password?: string | null }} cmd
     * @param {Solicitante} sol
     */
    async login(cmd, sol) {
      const nombre = normalizarUsername(cmd.username);
      const password = cmd.password ?? '';
      if (nombre === '' || password.trim() === '') throw invalido(CREDENCIALES_INVALIDAS);
      if (!p.intentos.permitido(nombre, sol.ip)) {
        // Audited once per IP and window: the trail is permanent, so it must not grow per request.
        if (p.intentos.primerRechazo(sol.ip)) {
          evento(sol.auditoria, 'auth.login_fallido', { username: nombre, motivo: 'Demasiados intentos', resultado: 'FALLIDO' });
        }
        throw invalido(DEMASIADOS_INTENTOS);
      }
      const u = p.usuarios.porUsername(nombre);
      // Always run bcrypt (dummy hash for unknown users) so timing does not reveal existence.
      const hash = u?.passwordHash ?? (await p.hashFicticio());
      const coincide = bytesUtf8(password) <= 72 && (await p.hasher.comparar(password, hash));

      /** @param {string} motivo */
      const fallar = (motivo) => {
        p.intentos.registrarFallo(nombre, sol.ip);
        evento(sol.auditoria, 'auth.login_fallido', { username: nombre, nivel: u?.nivel ?? null, entidadId: u?.id ?? null, motivo, resultado: 'FALLIDO' });
        return invalido(CREDENCIALES_INVALIDAS);
      };
      if (!u) throw fallar('Usuario inexistente');
      if (esRaiz(u.id)) throw fallar('La cuenta raíz no inicia sesión');
      if (u.activo !== true) throw fallar('Cuenta inactiva o bloqueada');
      if (!coincide) throw fallar('Contraseña incorrecta');

      const nuevoHash = p.hasher.necesitaRehash(u.passwordHash) ? await p.hasher.hash(password) : u.passwordHash;
      p.intentos.limpiar(nombre);
      const { guardado, emitida } = p.transaccion(() => {
        const g = p.usuarios.actualizar({ ...u, passwordHash: nuevoHash, ultimoAcceso: p.ahoraLocal() });
        const e = p.sesiones.crear({ id: g.id, username: g.username, nivel: g.nivel ?? '' });
        p.auditor.registrar(
          { ...sol.auditoria, actor: { usuarioId: g.id, username: g.username, nivel: g.nivel, sesionId: e.sesion.id } },
          {
            accion: 'auth.login_ok',
            entidad: { tipo: 'usuarios', id: g.id },
            motivo: nuevoHash !== u.passwordHash ? 'Hash de contraseña actualizado a costo 12' : null,
          },
        );
        return { guardado: g, emitida: e };
      });
      return { accessToken: emitida.access, usuario: aRespuesta(guardado), refresh: emitida.refresh, sse: emitida.sse };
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
      if (bytesUtf8(/** @type {string} */ (cmd.nueva)) > 72) throw invalido('La contraseña no puede superar 72 bytes');
      const nombre = sol.username ?? cmd.username ?? '';
      const u = p.usuarios.porUsername(nombre);
      if (!u) throw noEncontrado('Usuario no encontrado');
      if (esRaiz(u.id)) throw invalido('La cuenta raíz no puede cambiar su contraseña por aquí');
      if (!p.intentos.permitido(nombre, sol.ip)) throw invalido(DEMASIADOS_INTENTOS);
      if (!(await p.hasher.comparar(cmd.actual ?? '', u.passwordHash))) {
        p.intentos.registrarFallo(nombre, sol.ip);
        throw invalido('La contraseña actual no es correcta');
      }
      p.intentos.limpiar(nombre);
      const hash = await p.hasher.hash(/** @type {string} */ (cmd.nueva));
      p.transaccion(() => {
        p.usuarios.actualizar({ ...u, passwordHash: hash });
        p.auditor.registrar(sol.auditoria, { accion: 'auth.cambiar_contrasena', entidad: { tipo: 'usuarios', id: u.id }, motivo: 'Cambio de contraseña propia' });
      });
      p.sesiones.bloquearOtras(u.id, sol.sesionId);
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
        if (!p.intentos.recuperacionPermitida(sol.ip)) throw invalido('Demasiados intentos. Espere unos minutos');
        if (!(await p.secreto.valida(cmd.secretoRoot))) {
          p.intentos.registrarFalloRecuperacion(sol.ip);
          evento(sol.auditoria, 'auth.recuperar_admin', { username: 'root', nivel: 'ROOT', motivo: 'Secreto raíz inválido', resultado: 'FALLIDO' });
          throw invalido('Secreto raíz inválido');
        }
        porRaiz = true;
      }

      /** @type {Usuario} */
      let objetivo;
      if (porRaiz) {
        const o = cmd.usuarioId != null ? p.usuarios.porId(cmd.usuarioId) : p.usuarios.primeroConNivel('ADMIN');
        if (!o) throw noEncontrado(cmd.usuarioId != null ? 'Usuario no encontrado' : 'No existe una cuenta de administrador');
        if (esRaiz(o.id)) throw invalido('No es posible cambiar la contraseña de root');
        if (!esNivel(o.nivel, 'ADMIN')) throw invalido('ROOT solo puede restablecer la contraseña del admin');
        objetivo = o;
      } else {
        if (sol.usuarioId == null || !esNivel(sol.nivel, 'ADMIN')) throw invalido('Acción permitida solo para administrador o root');
        if (cmd.usuarioId == null) throw invalido('Debe indicar el usuario de destino');
        const o = p.usuarios.porId(cmd.usuarioId);
        if (!o) throw noEncontrado('Usuario no encontrado');
        if (esRaiz(o.id)) throw invalido('No es posible cambiar la contraseña de root');
        if (o.id === sol.usuarioId) throw invalido('Use Mi cuenta para cambiar su propia contraseña');
        if (!esNivel(o.nivel, 'USUARIO') && !esNivel(o.nivel, 'LECTOR')) {
          throw invalido('Solo es posible cambiar la contraseña de usuarios USUARIO o LECTOR');
        }
        objetivo = o;
      }

      const hash = await p.hasher.hash(/** @type {string} */ (cmd.contrasena));
      const ctx = porRaiz
        ? { ...sol.auditoria, actor: { usuarioId: null, username: 'root', nivel: 'ROOT', sesionId: null } }
        : sol.auditoria;
      p.transaccion(() => {
        p.usuarios.actualizar({ ...objetivo, passwordHash: hash });
        p.auditor.registrar(ctx, {
          accion: 'auth.restablecer_contrasena',
          entidad: { tipo: 'usuarios', id: objetivo.id },
          motivo: `Contraseña restablecida para ${objetivo.username}`,
        });
      });
      p.sesiones.bloquearPorUsuario(objetivo.id);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosAuth>} CasosAuth */
