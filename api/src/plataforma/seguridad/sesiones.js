// @ts-check
// Session store in sesiones.db. Only SHA-256 hashes of the opaque tokens are stored.
// Access 10 min (Bearer), refresh 12 h (cookie) rotated on every renewal, sse token for C2.
import { and, eq, lt, or } from 'drizzle-orm';
import { sesiones, refreshRotados } from '../db/esquema-sesiones.js';

export const DURACION_SESION_MS = 12 * 60 * 60 * 1000;
export const DURACION_ACCESS_MS = 10 * 60 * 1000;

/**
 * @typedef {{
 *   id: number, usuarioId: number, username: string, nivel: string,
 *   accessVence: string, fechaCreacion: string, fechaFin: string, bloqueada: boolean,
 * }} Sesion
 */

/**
 * @typedef {{ sesion: Sesion, access: string, refresh: string, sse: string }} SesionEmitida
 */

/** @param {typeof sesiones.$inferSelect} f @returns {Sesion} */
const aSesion = (f) => ({
  id: f.id,
  usuarioId: f.usuarioId,
  username: f.username,
  nivel: f.rol,
  accessVence: f.accessVence,
  fechaCreacion: f.fechaCreacion,
  fechaFin: f.fechaFin,
  bloqueada: f.bloqueada,
});

/**
 * @param {{
 *   bdSesiones: import('../db/conexion.js').BdSesiones,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 *   reloj: import('#dependencias/contratos.js').Reloj,
 * }} deps
 */
export const crearSesiones = ({ bdSesiones: bd, resumen, aleatorio, reloj }) => {
  const h = (/** @type {string} */ t) => resumen.sha256(t);

  /** @param {Sesion} s */
  const vigente = (s) => {
    const ahora = reloj.ahora().getTime();
    return !s.bloqueada && Date.parse(s.fechaFin) > ahora;
  };

  return {
    /**
     * @param {{ id: number, username: string, nivel: string }} usuario
     * @returns {SesionEmitida}
     */
    crear(usuario) {
      const ahora = reloj.ahora();
      const access = aleatorio.token(32);
      const refresh = aleatorio.token(32);
      const sse = aleatorio.token(32);
      const fila = bd.insert(sesiones).values({
        accessHash: h(access),
        refreshHash: h(refresh),
        sseHash: h(sse),
        accessVence: new Date(ahora.getTime() + DURACION_ACCESS_MS).toISOString(),
        usuarioId: usuario.id,
        username: usuario.username,
        rol: usuario.nivel,
        permisos: usuario.nivel,
        fechaCreacion: ahora.toISOString(),
        fechaFin: new Date(ahora.getTime() + DURACION_SESION_MS).toISOString(),
        bloqueada: false,
      }).returning().get();
      return { sesion: aSesion(fila), access, refresh, sse };
    },

    /**
     * Valid session for a Bearer access token, or null.
     * @param {string} access
     * @returns {Sesion | null}
     */
    porAccess(access) {
      const f = bd.select().from(sesiones).where(eq(sesiones.accessHash, h(access))).get();
      if (!f) return null;
      const s = aSesion(f);
      return vigente(s) && Date.parse(s.accessVence) > reloj.ahora().getTime() ? s : null;
    },

    /** @param {string} sse @returns {Sesion | null} */
    porSse(sse) {
      const f = bd.select().from(sesiones).where(eq(sesiones.sseHash, h(sse))).get();
      if (!f) return null;
      const s = aSesion(f);
      return vigente(s) ? s : null;
    },

    /**
     * Looks a refresh token up. `reutilizado` = it was already rotated (theft signal).
     * @param {string} refresh
     * @returns {{ sesion: Sesion | null, reutilizado: boolean, sesionReutilizadaId: number | null }}
     */
    porRefresh(refresh) {
      const hash = h(refresh);
      const f = bd.select().from(sesiones).where(eq(sesiones.refreshHash, hash)).get();
      if (f) return { sesion: aSesion(f), reutilizado: false, sesionReutilizadaId: null };
      const rot = bd.select().from(refreshRotados).where(eq(refreshRotados.hash, hash)).get();
      return { sesion: null, reutilizado: !!rot, sesionReutilizadaId: rot?.sesionId ?? null };
    },

    vigente,

    /** @param {number} id @returns {boolean} the session exists and is neither blocked nor expired */
    vigentePorId(id) {
      const f = bd.select().from(sesiones).where(eq(sesiones.id, id)).get();
      return !!f && vigente(aSesion(f));
    },

    /**
     * Rotates access, refresh and sse tokens of a session.
     * @param {Sesion} s
     * @returns {SesionEmitida}
     */
    rotar(s) {
      const ahora = reloj.ahora();
      const access = aleatorio.token(32);
      const refresh = aleatorio.token(32);
      const sse = aleatorio.token(32);
      const previa = bd.select({ refreshHash: sesiones.refreshHash }).from(sesiones).where(eq(sesiones.id, s.id)).get();
      bd.transaction((tx) => {
        if (previa) tx.insert(refreshRotados).values({ hash: previa.refreshHash, sesionId: s.id, fecha: ahora.toISOString() }).onConflictDoNothing().run();
        tx.update(sesiones).set({
          accessHash: h(access),
          refreshHash: h(refresh),
          sseHash: h(sse),
          accessVence: new Date(ahora.getTime() + DURACION_ACCESS_MS).toISOString(),
        }).where(eq(sesiones.id, s.id)).run();
      });
      return { sesion: { ...s, accessVence: new Date(ahora.getTime() + DURACION_ACCESS_MS).toISOString() }, access, refresh, sse };
    },

    /** @param {number} id */
    terminar(id) {
      bd.delete(sesiones).where(eq(sesiones.id, id)).run();
    },

    /** @param {number} id */
    bloquear(id) {
      bd.update(sesiones).set({ bloqueada: true }).where(eq(sesiones.id, id)).run();
    },

    /** @param {number} usuarioId */
    bloquearPorUsuario(usuarioId) {
      bd.update(sesiones).set({ bloqueada: true }).where(eq(sesiones.usuarioId, usuarioId)).run();
    },

    /** @param {number} usuarioId @param {number | null} exceptoSesionId */
    bloquearOtras(usuarioId, exceptoSesionId) {
      const lista = bd.select({ id: sesiones.id }).from(sesiones).where(eq(sesiones.usuarioId, usuarioId)).all();
      for (const s of lista) if (s.id !== exceptoSesionId) bd.update(sesiones).set({ bloqueada: true }).where(eq(sesiones.id, s.id)).run();
    },

    bloquearTodas() {
      bd.update(sesiones).set({ bloqueada: true }).run();
    },

    /**
     * Daily sweep: expired or blocked sessions (Java BarridoSesionesDiario).
     * @returns {Sesion[]} removed sessions
     */
    barrer() {
      const ahora = reloj.ahora().toISOString();
      const vencidas = bd.select().from(sesiones).where(or(lt(sesiones.fechaFin, ahora), eq(sesiones.bloqueada, true))).all().map(aSesion);
      for (const s of vencidas) bd.delete(sesiones).where(eq(sesiones.id, s.id)).run();
      const limite = new Date(reloj.ahora().getTime() - DURACION_SESION_MS).toISOString();
      bd.delete(refreshRotados).where(lt(refreshRotados.fecha, limite)).run();
      return vencidas;
    },

    /** @param {number} usuarioId */
    existeActiva(usuarioId) {
      return !!bd.select({ id: sesiones.id }).from(sesiones).where(and(eq(sesiones.usuarioId, usuarioId), eq(sesiones.bloqueada, false))).get();
    },
  };
};

/** @typedef {ReturnType<typeof crearSesiones>} Sesiones */
