// @ts-check
// Read-only Drizzle adapter for the unified history: one UNION ALL subquery normalizes tool,
// material and consumable assignments plus PPE deliveries; filters, order and paging run over it
// through the shared listing helpers (same whitelist/order/date messages as every listing).
// Every user value is a bound parameter; only fixed SQL text is written inline.
import { asc, sql } from 'drizzle-orm';
import {
  asignacionesHerramientas as ah, asignacionesMateriales as am, asignacionesConsumibles as ac, entregasEpp as ee,
  herramientas, materiales, consumibles, epp, empleados, proyectos,
} from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { normalizarTipo } from './dominio.js';

/** @typedef {import('./dominio.js').RegistroHistorial} RegistroHistorial */
/** @typedef {import('drizzle-orm').SQL} SQL */

/**
 * Raw row of the normalized subquery.
 * @typedef {{
 *   tipo: string,
 *   id: number,
 *   fecha: string | null,
 *   producto_id: number | null,
 *   producto_nombre: string | null,
 *   producto_codigo: string | null,
 *   cantidad: number | null,
 *   destinatario_tipo: string,
 *   destinatario_id: number | null,
 *   destinatario_nombre: string | null,
 *   detalle: string | null,
 *   devuelta: number | null,
 *   fecha_devolucion: string | null,
 *   fecha_vencimiento: string | null,
 *   anulado_en: string | null,
 *   motivo_anulacion: string | null,
 * }} FilaHistorial
 */

// Column order must be identical in every branch (UNION ALL matches by position).
const HISTORIAL = sql`
  SELECT 'HERRAMIENTA' AS tipo, ${ah.id} AS id, ${ah.fecha} AS fecha,
    ${ah.herramientaId} AS producto_id, ${herramientas.nombre} AS producto_nombre, ${herramientas.codigo} AS producto_codigo,
    ${ah.cantidad} AS cantidad,
    'EMPLEADO' AS destinatario_tipo, ${ah.empleadoId} AS destinatario_id, ${empleados.nombre} AS destinatario_nombre,
    ${ah.lugar} AS detalle, ${ah.devuelta} AS devuelta, ${ah.fechaDevolucion} AS fecha_devolucion,
    NULL AS fecha_vencimiento, ${ah.anuladoEn} AS anulado_en, ${ah.motivoAnulacion} AS motivo_anulacion
  FROM ${ah}
  LEFT JOIN ${herramientas} ON ${herramientas.id} = ${ah.herramientaId}
  LEFT JOIN ${empleados} ON ${empleados.id} = ${ah.empleadoId}
  UNION ALL
  SELECT 'MATERIAL', ${am.id}, ${am.fecha},
    ${am.materialId}, ${materiales.nombre}, NULL,
    ${am.cantidad},
    'PROYECTO', ${am.proyectoId}, ${proyectos.nombre},
    ${am.observacion}, NULL, NULL,
    NULL, ${am.anuladoEn}, ${am.motivoAnulacion}
  FROM ${am}
  LEFT JOIN ${materiales} ON ${materiales.id} = ${am.materialId}
  LEFT JOIN ${proyectos} ON ${proyectos.id} = ${am.proyectoId}
  UNION ALL
  SELECT 'CONSUMIBLE', ${ac.id}, ${ac.fecha},
    ${ac.consumibleId}, ${consumibles.nombre}, ${consumibles.codigo},
    ${ac.cantidad},
    'PROYECTO', ${ac.proyectoId}, ${proyectos.nombre},
    ${ac.observacion}, NULL, NULL,
    NULL, ${ac.anuladoEn}, ${ac.motivoAnulacion}
  FROM ${ac}
  LEFT JOIN ${consumibles} ON ${consumibles.id} = ${ac.consumibleId}
  LEFT JOIN ${proyectos} ON ${proyectos.id} = ${ac.proyectoId}
  UNION ALL
  SELECT 'EPP', ${ee.id}, ${ee.fecha},
    ${ee.eppId}, ${epp.nombre}, NULL,
    1,
    'EMPLEADO', ${ee.empleadoId}, ${empleados.nombre},
    ${ee.observacion}, NULL, NULL,
    ${ee.fechaVencimiento}, ${ee.anuladoEn}, ${ee.motivoAnulacion}
  FROM ${ee}
  LEFT JOIN ${epp} ON ${epp.id} = ${ee.eppId}
  LEFT JOIN ${empleados} ON ${empleados.id} = ${ee.empleadoId}
`;

/** @param {string} v */
const entero = (v) => Number.parseInt(v.trim(), 10);

/**
 * @param {'EMPLEADO' | 'PROYECTO'} tipo
 * @returns {(v: string) => SQL}
 */
const destinatario = (tipo) => (v) => sql`(h.destinatario_tipo = ${tipo} AND h.destinatario_id = ${entero(v)})`;

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {
    // Value checked by the use case (validarFiltrosHistorial) before reaching here.
    tipo: { predicado: (v) => sql`h.tipo = ${normalizarTipo(v)}` },
    productoId: { tipo: 'ID', predicado: (v) => sql`h.producto_id = ${entero(v)}` },
    empleadoId: { tipo: 'ID', predicado: destinatario('EMPLEADO') },
    proyectoId: { tipo: 'ID', predicado: destinatario('PROYECTO') },
    // Inclusive day range; format and order validated by listados (movimientos = true).
    fechaDesde: { predicado: (v) => sql`substr(h.fecha, 1, 10) >= ${v.trim()}` },
    fechaHasta: { predicado: (v) => sql`substr(h.fecha, 1, 10) <= ${v.trim()}` },
    // Handled as the base condition (see baseAnuladas); only validated as boolean here.
    incluirAnuladas: { tipo: 'BOOLEANO', predicado: () => undefined },
  },
  buscables: [sql`h.producto_nombre`, sql`h.producto_codigo`, sql`h.destinatario_nombre`, sql`h.detalle`],
  ordenables: {
    fecha: sql`h.fecha`,
    tipo: sql`h.tipo`,
    'producto.nombre': sql`h.producto_nombre`,
    'destinatario.nombre': sql`h.destinatario_nombre`,
  },
  id: sql`h.id`,
  movimientos: true,
  fechaMovimiento: sql`h.fecha`,
};

/**
 * Voided rows (C4) are excluded unless incluirAnuladas=true.
 * @param {Record<string, string>} filtros
 * @returns {SQL | undefined}
 */
const baseAnuladas = (filtros) =>
  filtros.incluirAnuladas?.trim().toLowerCase() === 'true' ? undefined : sql`h.anulado_en IS NULL`;

/** @param {SQL | undefined} where */
const filtro = (where) => (where ? sql`WHERE ${where}` : sql``);

/** @param {FilaHistorial} f @returns {RegistroHistorial} */
const aDominio = (f) => ({
  tipo: /** @type {RegistroHistorial['tipo']} */ (f.tipo),
  id: f.id,
  fecha: f.fecha,
  cantidad: f.cantidad,
  producto: f.producto_id == null ? null : { id: f.producto_id, nombre: f.producto_nombre, codigo: f.producto_codigo },
  destinatario: f.destinatario_id == null
    ? null
    : { tipo: /** @type {'EMPLEADO' | 'PROYECTO'} */ (f.destinatario_tipo), id: f.destinatario_id, nombre: f.destinatario_nombre },
  detalle: f.detalle,
  devuelta: f.devuelta === 1,
  fechaDevolucion: f.fecha_devolucion,
  fechaVencimiento: f.fecha_vencimiento,
  anuladoEn: f.anulado_en,
  motivoAnulacion: f.motivo_anulacion,
});

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioHistorial}
 */
export const crearRepositorioHistorial = (bd) => ({
  paginar: (c) =>
    paginar(c, LISTADO, {
      base: baseAnuladas(c.filtros),
      contar: (where) => {
        const r = /** @type {{ n: number } | undefined} */ (
          bd.get(sql`SELECT count(*) AS n FROM (${HISTORIAL}) AS h ${filtro(where)}`)
        );
        return r?.n ?? 0;
      },
      listar: (where, orderBy, limit, offset) => {
        // ids collide across the four sources: tipo makes the order total (stable pages).
        const orden = sql.join([...orderBy, asc(sql`h.tipo`)], sql`, `);
        const filas = /** @type {FilaHistorial[]} */ (
          bd.all(sql`SELECT * FROM (${HISTORIAL}) AS h ${filtro(where)} ORDER BY ${orden} LIMIT ${limit} OFFSET ${offset}`)
        );
        return filas.map(aDominio);
      },
    }),
});
