// @ts-check
// Read-only adapter over the `auditoria` table (writes only go through plataforma/auditoria/bitacora.js).
import { and, asc, count, eq, gt, sql } from 'drizzle-orm';
import { auditoria } from '#plataforma/db/esquema/index.js';

/** @typedef {import('./dominio.js').EventoVista} EventoVista */

/** @param {typeof auditoria.$inferSelect} f @returns {EventoVista} */
const aVista = (f) => {
  const [metodo, ...resto] = (f.origenRuta ?? '').split(' ');
  return {
    seq: f.seq,
    fecha: f.fecha,
    usuario: f.actorUsername,
    rol: f.actorNivel,
    ip: f.origenIp,
    metodo: f.origenRuta ? metodo : null,
    ruta: f.origenRuta ? resto.join(' ') : null,
    recurso: f.entidadTipo,
    accion: f.accion,
    resultado: f.resultado,
    duracionMs: null,
    detalle: f.motivo,
    entidadId: f.entidadId,
    cambios: JSON.parse(f.cambios),
    hash: f.hash,
  };
};

/** Local day (container TZ) of a UTC ISO instant, computed by SQLite. */
const diaLocal = sql`date(${auditoria.fecha}, 'localtime')`;

/** @param {import('#plataforma/db/conexion.js').Bd} bd */
export const crearRepositorioAuditoria = (bd) => ({
  /**
   * @param {import('./dominio.js').FiltrosAuditoria} f
   * @param {number} pagina
   * @param {number} tamano
   */
  paginar(f, pagina, tamano) {
    const where = and(
      f.fecha ? sql`${diaLocal} = ${f.fecha}` : undefined,
      f.usuario ? sql`lower(${auditoria.actorUsername}) = ${f.usuario.toLowerCase()}` : undefined,
      f.accion ? sql`lower(${auditoria.accion}) = ${f.accion.toLowerCase()}` : undefined,
      f.resultado ? sql`lower(${auditoria.resultado}) = ${f.resultado.toLowerCase()}` : undefined,
    );
    const total = bd.select({ n: count() }).from(auditoria).where(where).get()?.n ?? 0;
    const contenido = bd.select().from(auditoria).where(where).orderBy(asc(auditoria.seq))
      .limit(tamano).offset(pagina * tamano).all().map(aVista);
    return { contenido, pagina, tamano, total, totalPaginas: Math.ceil(total / tamano) };
  },

  /** @returns {string[]} local days YYYY-MM-DD */
  dias: () => bd.selectDistinct({ d: diaLocal }).from(auditoria).all().map((r) => String(r.d)),

  /** @param {string} tipo @param {string} id */
  historia: (tipo, id) =>
    bd.select().from(auditoria).where(and(eq(auditoria.entidadTipo, tipo), eq(auditoria.entidadId, id)))
      .orderBy(asc(auditoria.seq)).all().map(aVista),

  /** @param {number} desdeSeq @param {number} limite */
  todos: (desdeSeq, limite) =>
    bd.select().from(auditoria).where(gt(auditoria.seq, desdeSeq)).orderBy(asc(auditoria.seq)).limit(limite).all().map(aVista),
});
