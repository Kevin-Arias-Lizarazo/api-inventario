// @ts-check
// Drizzle adapter for `proyectos`. Paged listing uses the same whitelists as Java ProyectoPersistenciaJpa.
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { proyectos } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('./dominio.js').Proyecto} Proyecto */

/** @param {typeof proyectos.$inferSelect} f @returns {Proyecto} */
const aDominio = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  cliente: f.cliente,
  ubicacion: f.ubicacion,
  descripcion: f.descripcion,
  fechaInicio: f.fechaInicio,
  fechaFin: f.fechaFin,
  estado: f.estado,
});

/** @param {import('./dominio.js').DatosProyecto} d */
const aFila = (d) => ({
  codigo: d.codigo,
  nombre: d.nombre,
  cliente: d.cliente,
  ubicacion: d.ubicacion,
  descripcion: d.descripcion,
  fechaInicio: d.fechaInicio,
  fechaFin: d.fechaFin,
  estado: d.estado,
});

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {
    estado: { columna: proyectos.estado, tipo: 'TEXTO_EXACTO' },
    cliente: { columna: proyectos.cliente, tipo: 'TEXTO_EXACTO' },
  },
  buscables: [proyectos.codigo, proyectos.nombre, proyectos.cliente, proyectos.ubicacion, proyectos.descripcion],
  ordenables: {
    id: proyectos.id,
    codigo: proyectos.codigo,
    nombre: proyectos.nombre,
    cliente: proyectos.cliente,
    estado: proyectos.estado,
    fechaInicio: proyectos.fechaInicio,
    fechaFin: proyectos.fechaFin,
  },
  ordenPorDefecto: 'id',
  id: proyectos.id,
};

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioProyectos}
 */
export const crearRepositorioProyectos = (bd, captura = CAPTURA_NULA) => ({
  listar: () => bd.select().from(proyectos).orderBy(asc(proyectos.id)).all().map(aDominio),

  paginar: (c) =>
    paginar(c, LISTADO, {
      contar: (where) => bd.select({ n: count() }).from(proyectos).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        bd.select().from(proyectos).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

  porId: (id) => {
    const f = bd.select().from(proyectos).where(eq(proyectos.id, id)).get();
    return f ? aDominio(f) : null;
  },

  // Java contarPorNombre: case-insensitive match, excluding the given id.
  existeNombre: (nombre, excluirId) =>
    !!bd.select({ id: proyectos.id }).from(proyectos)
      .where(and(sql`lower(${proyectos.nombre}) = lower(${nombre})`, excluirId == null ? undefined : ne(proyectos.id, excluirId)))
      .get(),

  insertar: (d) => {
    const f = bd.insert(proyectos).values(aFila(d)).returning().get();
    captura.registrar({ tabla: 'proyectos', op: 'alta', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  actualizar: (id, d) => {
    const f = bd.update(proyectos).set(aFila(d)).where(eq(proyectos.id, id)).returning().get();
    captura.registrar({ tabla: 'proyectos', op: 'cambio', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  eliminar: (id) => {
    bd.delete(proyectos).where(eq(proyectos.id, id)).run();
    captura.registrar({ tabla: 'proyectos', op: 'baja', clave: { id }, fila: null });
  },
});
