// @ts-check
// Read-only Drizzle adapter for the project detail: project, non-voided material/consumable
// assignments (with their cost snapshot and the current average), non-voided minutas grouped by
// employee (with the salary of the current ACTIVO non-voided contract) and non-voided expenses.
// The optional date range compares the day part (substr(fecha, 1, 10)); values are bound params.
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  proyectos, asignacionesMateriales as am, asignacionesConsumibles as ac, materiales, consumibles,
  costosMateriales, costosConsumibles, minutas, empleados, contratos, gastosProyecto, categoriasGasto, proveedores,
} from '#plataforma/db/esquema/index.js';

/** @typedef {import('./dominio.js').FilaMaterial} FilaMaterial */
/** @typedef {{ desde: string | null, hasta: string | null }} Rango */

/**
 * @param {any} columnaFecha
 * @param {Rango} r
 */
const enRango = (columnaFecha, r) => and(
  r.desde == null ? undefined : sql`substr(${columnaFecha}, 1, 10) >= ${r.desde}`,
  r.hasta == null ? undefined : sql`substr(${columnaFecha}, 1, 10) <= ${r.hasta}`,
);

/** @param {unknown} v @returns {number | null} */
const numero = (v) => (v == null ? null : Number(v));

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioDetalle}
 */
export const crearRepositorioDetalleProyecto = (bd) => ({
  proyecto: (id) => {
    const p = bd.select({
      id: proyectos.id, codigo: proyectos.codigo, nombre: proyectos.nombre, cliente: proyectos.cliente,
      estado: proyectos.estado, fechaInicio: proyectos.fechaInicio, fechaFin: proyectos.fechaFin,
    }).from(proyectos).where(eq(proyectos.id, id)).get();
    return p ?? null;
  },

  materiales: (proyectoId, r) => {
    /** @type {FilaMaterial[]} */
    const mats = bd.select({
      asignacionId: am.id, productoId: am.materialId, nombre: materiales.nombre, unidad: materiales.unidad,
      cantidad: am.cantidad, fecha: am.fecha, snapshot: am.costoUnitarioCentavos, promedio: costosMateriales.costoPromedioCentavos,
    }).from(am)
      .leftJoin(materiales, eq(materiales.id, am.materialId))
      .leftJoin(costosMateriales, eq(costosMateriales.materialId, am.materialId))
      .where(and(eq(am.proyectoId, proyectoId), isNull(am.anuladoEn), enRango(am.fecha, r)))
      .all()
      .map((f) => ({
        asignacionId: f.asignacionId, tipo: /** @type {const} */ ('MATERIAL'), productoId: f.productoId, nombre: f.nombre, unidad: f.unidad,
        cantidad: f.cantidad, fecha: f.fecha, snapshotCentavos: f.snapshot, promedioActualCentavos: f.promedio,
      }));
    /** @type {FilaMaterial[]} */
    const cons = bd.select({
      asignacionId: ac.id, productoId: ac.consumibleId, nombre: consumibles.nombre, unidad: consumibles.unidad,
      cantidad: ac.cantidad, fecha: ac.fecha, snapshot: ac.costoUnitarioCentavos, promedio: costosConsumibles.costoPromedioCentavos,
    }).from(ac)
      .leftJoin(consumibles, eq(consumibles.id, ac.consumibleId))
      .leftJoin(costosConsumibles, eq(costosConsumibles.consumibleId, ac.consumibleId))
      .where(and(eq(ac.proyectoId, proyectoId), isNull(ac.anuladoEn), enRango(ac.fecha, r)))
      .all()
      .map((f) => ({
        asignacionId: f.asignacionId, tipo: /** @type {const} */ ('CONSUMIBLE'), productoId: f.productoId, nombre: f.nombre, unidad: f.unidad,
        cantidad: f.cantidad, fecha: f.fecha, snapshotCentavos: f.snapshot, promedioActualCentavos: f.promedio,
      }));
    // Newest first; ties by kind and id for a stable order.
    return [...mats, ...cons].sort((a, b) =>
      (b.fecha ?? '').localeCompare(a.fecha ?? '') || a.tipo.localeCompare(b.tipo) || a.asignacionId - b.asignacionId);
  },

  empleados: (proyectoId, r) => {
    const salario = sql`(SELECT ${contratos.remuneracionMensualCentavos} FROM ${contratos}
      WHERE ${contratos.empleadoId} = ${minutas.empleadoId} AND ${contratos.estado} = 'ACTIVO' AND ${contratos.anuladoEn} IS NULL
      ORDER BY ${contratos.fechaInicio} DESC, ${contratos.id} DESC LIMIT 1)`;
    return bd.select({
      empleadoId: minutas.empleadoId,
      nombre: empleados.nombre,
      dias: sql`COUNT(DISTINCT substr(${minutas.fecha}, 1, 10))`,
      salario,
    }).from(minutas)
      .leftJoin(empleados, eq(empleados.id, minutas.empleadoId))
      .where(and(eq(minutas.proyectoId, proyectoId), isNull(minutas.anuladoEn), sql`${minutas.empleadoId} IS NOT NULL`, enRango(minutas.fecha, r)))
      .groupBy(minutas.empleadoId)
      .orderBy(empleados.nombre, minutas.empleadoId)
      .all()
      .map((f) => ({
        empleadoId: /** @type {number} */ (f.empleadoId), nombre: f.nombre, diasAsignados: Number(f.dias), salarioMensualCentavos: numero(f.salario),
      }));
  },

  otrosGastos: (proyectoId, r) =>
    bd.select({
      id: gastosProyecto.id, fecha: gastosProyecto.fecha, descripcion: gastosProyecto.descripcion, montoCentavos: gastosProyecto.montoCentavos,
      categoriaId: categoriasGasto.id, categoriaNombre: categoriasGasto.nombre, proveedorId: proveedores.id, proveedorNombre: proveedores.nombre,
    }).from(gastosProyecto)
      .leftJoin(categoriasGasto, eq(categoriasGasto.id, gastosProyecto.categoriaId))
      .leftJoin(proveedores, eq(proveedores.id, gastosProyecto.proveedorId))
      .where(and(eq(gastosProyecto.proyectoId, proyectoId), isNull(gastosProyecto.anuladoEn), enRango(gastosProyecto.fecha, r)))
      .orderBy(desc(gastosProyecto.fecha), desc(gastosProyecto.id))
      .all()
      .map((g) => ({
        id: g.id, fecha: g.fecha, descripcion: g.descripcion, montoCentavos: g.montoCentavos,
        categoria: g.categoriaId == null ? null : { id: g.categoriaId, nombre: /** @type {string} */ (g.categoriaNombre) },
        proveedor: g.proveedorId == null ? null : { id: g.proveedorId, nombre: g.proveedorNombre },
      })),
});
