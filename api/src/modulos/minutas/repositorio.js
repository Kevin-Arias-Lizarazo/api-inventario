// @ts-check
// Drizzle adapter for minutas, joined with their employee and project (Java Mapeador). Paged
// listing uses the Java MinutaPersistenciaJpa whitelists. Voided rows (C4) never leave this
// adapter, except where a function says so.
import { and, asc, between, count, desc, eq, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { minutas, empleados, proyectos } from '#plataforma/db/esquema/index.js';
import { paginar, validarRangoFechas } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').Minuta} Minuta */

const mn = minutas;

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {
    empleadoId: { columna: mn.empleadoId, tipo: 'ID' },
    proyectoId: { columna: mn.proyectoId, tipo: 'ID' },
    fecha: { columna: mn.fecha, tipo: 'FECHA' },
    fechaDesde: { tipo: 'FECHA', predicado: (v) => gte(mn.fecha, v.trim()) },
    fechaHasta: { tipo: 'FECHA', predicado: (v) => lte(mn.fecha, v.trim()) },
  },
  buscables: [empleados.nombre],
  ordenables: { id: mn.id, fecha: mn.fecha, hora: mn.hora, 'empleado.nombre': empleados.nombre },
  ordenPorDefecto: 'id',
  id: mn.id,
};

/**
 * @param {{ m: typeof mn.$inferSelect, e: typeof empleados.$inferSelect | null, p: typeof proyectos.$inferSelect | null }} f
 * @returns {Minuta}
 */
const aDominio = ({ m, e, p }) => ({
  id: m.id,
  hora: m.hora,
  fecha: m.fecha,
  empleadoId: m.empleadoId,
  proyectoId: m.proyectoId,
  empleado: e ? {
    id: e.id, codigo: e.codigo, nombre: e.nombre, documento: e.documento, cargo: e.cargo, telefono: e.telefono,
    correo: e.correo, direccion: e.direccion, fechaIngreso: e.fechaIngreso, hojaVida: e.hojaVida, fotoUrl: e.fotoUrl,
  } : null,
  proyecto: p ? {
    id: p.id, codigo: p.codigo, nombre: p.nombre, cliente: p.cliente, ubicacion: p.ubicacion,
    descripcion: p.descripcion, fechaInicio: p.fechaInicio, fechaFin: p.fechaFin, estado: p.estado,
  } : null,
});

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioMinutas}
 */
export const crearRepositorioMinutas = (bd, captura = CAPTURA_NULA) => {
  const vigente = isNull(mn.anuladoEn);

  const consulta = () => bd.select({ m: mn, e: empleados, p: proyectos }).from(mn)
    .leftJoin(empleados, eq(mn.empleadoId, empleados.id))
    .leftJoin(proyectos, eq(mn.proyectoId, proyectos.id));

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(mn.id, id), vigente)).get();
    return f ? aDominio(f) : null;
  };

  return {
    todos: () => consulta().where(vigente).orderBy(asc(mn.id)).all().map(aDominio),

    /** Java validarRangoFechas runs before the field whitelist. */
    paginar: (c) => {
      validarRangoFechas(c);
      return paginar(c, LISTADO, {
        base: vigente,
        contar: (where) => bd.select({ n: count() }).from(mn).leftJoin(empleados, eq(mn.empleadoId, empleados.id))
          .where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
      });
    },

    /** Java listarPaginaRecientes: fecha desc, hora desc, id desc. */
    recientes: (pagina, tamano) => {
      const total = bd.select({ n: count() }).from(mn).where(vigente).get()?.n ?? 0;
      const contenido = consulta().where(vigente).orderBy(desc(mn.fecha), desc(mn.hora), desc(mn.id))
        .limit(tamano).offset(pagina * tamano).all().map(aDominio);
      return { contenido, pagina, tamano, total, totalPaginas: Math.ceil(total / tamano) };
    },

    porId,

    insertar: (d) => {
      const f = bd.insert(mn).values(d).returning().get();
      captura.registrar({ tabla: 'minutas', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {Minuta} */ (porId(f.id));
    },

    actualizar: (id, d) => {
      const f = bd.update(mn).set(d).where(eq(mn.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'minutas', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {Minuta} */ (porId(id));
    },

    anular: (id, a) => {
      const f = bd.update(mn).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(eq(mn.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'minutas', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    /** Java empleadoFechasEnRango: distinct (empleado, fecha) inside [desde, hasta]; voided ones do not count. */
    empleadoFechasEnRango: (desde, hasta, empleadoId) =>
      bd.selectDistinct({ empleadoId: mn.empleadoId, fecha: mn.fecha }).from(mn)
        .where(and(
          isNotNull(mn.empleadoId), between(mn.fecha, desde, hasta), vigente,
          empleadoId == null ? undefined : eq(mn.empleadoId, empleadoId),
        ))
        .all()
        .map((f) => ({ empleadoId: /** @type {number} */ (f.empleadoId), fecha: String(f.fecha) })),

    // ---- Cross-module reads: voided minutas still count as references (they keep history) ----

    tieneProyecto: (proyectoId) => !!bd.select({ id: mn.id }).from(mn).where(and(eq(mn.proyectoId, proyectoId), vigente)).get(),

    tieneEmpleado: (empleadoId) => !!bd.select({ id: mn.id }).from(mn).where(and(eq(mn.empleadoId, empleadoId), vigente)).get(),
  };
};
