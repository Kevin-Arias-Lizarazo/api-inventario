// @ts-check
// Hash-chained, append-only audit trail stored in `auditoria` (same file as the data).
// Must be called INSIDE the transaction of the change: if the insert fails, the change rolls back.
// The link formula and legacy canonicalization live in the shared chain core (MODO_AUDITORIA_LEGADO).
import { asc, desc, eq, sql } from 'drizzle-orm';
import { auditoria } from '../db/esquema/index.js';
import { diff, redactar } from '#nucleo/diff.js';
import { calcularHash, verificarEslabon, HASH_GENESIS, MODO_AUDITORIA_LEGADO } from '#modulos/sincronizacion-nube/nucleo/cadena.js';

export { HASH_GENESIS };

/**
 * Who and from where. Built by ruta() for every request (ctx.auditoria).
 * @typedef {{
 *   actor: { usuarioId: number | null, username: string | null, nivel: string | null, sesionId: number | null },
 *   origen: { ip: string | null, requestId: string | null, ruta: string | null },
 * }} ContextoAuditoria
 */

/**
 * @typedef {{
 *   accion: string,
 *   entidad?: { tipo: string, id: string | number | null } | null,
 *   cambios?: import('#nucleo/diff.js').Cambio[],
 *   antes?: unknown,
 *   despues?: unknown,
 *   motivo?: string | null,
 *   resultado?: string,
 * }} EventoNuevo
 * Provide either `cambios` or `antes`/`despues` (the diff is computed and redacted).
 */

/**
 * @typedef {{
 *   seq: number, id: string, fecha: string,
 *   actor: ContextoAuditoria['actor'], origen: ContextoAuditoria['origen'],
 *   accion: string, entidad: { tipo: string | null, id: string | null },
 *   cambios: import('#nucleo/diff.js').Cambio[], motivo: string | null, resultado: string,
 *   hashPrevio: string, hash: string,
 * }} EventoAuditoria
 */

const ACCION_VALIDA = /^[a-z0-9-]+\.[a-z0-9_-]+$/;

/** @type {ContextoAuditoria} */
export const CONTEXTO_SISTEMA = {
  actor: { usuarioId: null, username: 'sistema', nivel: null, sesionId: null },
  origen: { ip: null, requestId: null, ruta: null },
};

/**
 * @param {typeof auditoria.$inferSelect} f
 * @returns {EventoAuditoria}
 */
const aEvento = (f) => ({
  seq: f.seq,
  id: f.id,
  fecha: f.fecha,
  actor: { usuarioId: f.actorUsuarioId, username: f.actorUsername, nivel: f.actorNivel, sesionId: f.actorSesionId },
  origen: { ip: f.origenIp, requestId: f.origenRequestId, ruta: f.origenRuta },
  accion: f.accion,
  entidad: { tipo: f.entidadTipo, id: f.entidadId },
  cambios: JSON.parse(f.cambios),
  motivo: f.motivo,
  resultado: f.resultado,
  hashPrevio: f.hashPrevio,
  hash: f.hash,
});

/**
 * Recomputes the whole chain of any database with the `auditoria` table (the live one or a
 * backup being inspected, C03), in batches of 1000 by `seq`, and reports the first broken event.
 * @param {import('../db/conexion.js').Bd} bd
 * @param {(s: string) => string} sha256
 * @returns {{ valida: boolean, total: number, primerRoto: number | null, ultimoHash: string }}
 */
export const verificarCadena = (bd, sha256) => {
  let previo = HASH_GENESIS;
  let total = 0;
  const lote = 1000;
  let desde = 0;
  for (;;) {
    const filas = bd.select().from(auditoria).where(sql`${auditoria.seq} > ${desde}`).orderBy(asc(auditoria.seq)).limit(lote).all();
    if (filas.length === 0) break;
    for (const f of filas) {
      const evento = aEvento(f);
      if (!verificarEslabon(evento, previo, sha256, MODO_AUDITORIA_LEGADO).valido) {
        return { valida: false, total, primerRoto: f.seq, ultimoHash: previo };
      }
      previo = evento.hash;
      total++;
      desde = f.seq;
    }
  }
  return { valida: true, total, primerRoto: null, ultimoHash: previo };
};

/**
 * @param {{
 *   bd: import('../db/conexion.js').Bd,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   reloj: import('#dependencias/contratos.js').Reloj,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 * }} deps
 */
export const crearBitacora = ({ bd, resumen, reloj, aleatorio }) => {
  /**
   * Inserts one event. Call inside the transaction of the change.
   * @param {ContextoAuditoria} ctx
   * @param {EventoNuevo} ev
   * @returns {EventoAuditoria}
   */
  const registrar = (ctx, ev) => {
    if (!ACCION_VALIDA.test(ev.accion)) throw new Error(`Invalid audit action: ${ev.accion}`);
    const ultimo = bd.select({ seq: auditoria.seq, hash: auditoria.hash }).from(auditoria).orderBy(desc(auditoria.seq)).limit(1).get();
    // JSON round-trip first so the hashed value is exactly what verificar() will read back.
    /** @param {unknown} v */
    const json = (v) => (v === undefined || v === null ? undefined : JSON.parse(JSON.stringify(v)));
    const cambios = ev.cambios
      ? /** @type {import('#nucleo/diff.js').Cambio[]} */ (redactar(json(ev.cambios)))
      : /** @type {import('#nucleo/diff.js').Cambio[]} */ (json(diff(redactar(json(ev.antes)), redactar(json(ev.despues))))) ?? [];
    /** @type {Omit<EventoAuditoria, 'hash'>} */
    const base = {
      seq: (ultimo?.seq ?? 0) + 1,
      id: aleatorio.uuid(),
      fecha: reloj.ahoraIso(),
      actor: { ...ctx.actor },
      origen: { ...ctx.origen },
      accion: ev.accion,
      entidad: { tipo: ev.entidad?.tipo ?? null, id: ev.entidad?.id == null ? null : String(ev.entidad.id) },
      cambios,
      motivo: ev.motivo ?? null,
      resultado: ev.resultado ?? 'OK',
      hashPrevio: ultimo?.hash ?? HASH_GENESIS,
    };
    const evento = { ...base, hash: calcularHash(base, base.hashPrevio, resumen.sha256, MODO_AUDITORIA_LEGADO) };
    bd.insert(auditoria).values({
      seq: evento.seq,
      id: evento.id,
      fecha: evento.fecha,
      actorUsuarioId: evento.actor.usuarioId,
      actorUsername: evento.actor.username,
      actorNivel: evento.actor.nivel,
      actorSesionId: evento.actor.sesionId,
      origenIp: evento.origen.ip,
      origenRequestId: evento.origen.requestId,
      origenRuta: evento.origen.ruta,
      accion: evento.accion,
      entidadTipo: evento.entidad.tipo,
      entidadId: evento.entidad.id,
      cambios: JSON.stringify(evento.cambios),
      motivo: evento.motivo,
      resultado: evento.resultado,
      hashPrevio: evento.hashPrevio,
      hash: evento.hash,
    }).run();
    return evento;
  };

  /**
   * Recomputes the whole chain and reports the first broken event.
   * @returns {{ valida: boolean, total: number, primerRoto: number | null, ultimoHash: string }}
   */
  const verificar = () => verificarCadena(bd, resumen.sha256);

  /** @param {number} seq */
  const porSeq = (seq) => {
    const f = bd.select().from(auditoria).where(eq(auditoria.seq, seq)).get();
    return f ? aEvento(f) : null;
  };

  return { registrar, verificar, porSeq, aEvento };
};

/** @typedef {ReturnType<typeof crearBitacora>} Bitacora */
