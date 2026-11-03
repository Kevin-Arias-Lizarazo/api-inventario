// @ts-check
// Assignments (tools to employees, materials and consumables to projects) and purchase returns.
// Column names match Hibernate (snake_case; @ManyToOne x -> x_id). Assignments and returns carry
// the C4 void columns (anulado_en, anulado_por, motivo_anulacion).
// Hibernate types: Integer/Long -> INTEGER, Boolean -> INTEGER (0/1), BigDecimal -> NUMERIC.
import { sqliteTable, integer, text, real, index } from 'drizzle-orm/sqlite-core';

/** C4 void columns; a fresh builder set per table. */
const anulacion = () => ({
  anuladoEn: text('anulado_en'),
  anuladoPor: text('anulado_por'),
  motivoAnulacion: text('motivo_anulacion'),
});

export const asignacionesHerramientas = sqliteTable(
  'asignaciones_herramientas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    lugar: text('lugar'),
    fecha: text('fecha'),
    devuelta: integer('devuelta', { mode: 'boolean' }),
    fechaDevolucion: text('fecha_devolucion'),
    cantidad: integer('cantidad'),
    empleadoId: integer('empleado_id'),
    herramientaId: integer('herramienta_id'),
    ...anulacion(),
  },
  (t) => [
    index('asignaciones_herramientas_herramienta_idx').on(t.herramientaId),
    index('asignaciones_herramientas_empleado_idx').on(t.empleadoId),
    index('asignaciones_herramientas_fecha_idx').on(t.fecha),
  ],
);

export const asignacionesMateriales = sqliteTable(
  'asignaciones_materiales',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cantidad: integer('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    movimientoId: integer('movimiento_id'),
    materialId: integer('material_id'),
    proyectoId: integer('proyecto_id'),
    /** Weighted average cost at assignment time (0008); NULL on legacy rows. */
    costoUnitarioCentavos: integer('costo_unitario_centavos'),
    ...anulacion(),
  },
  (t) => [
    index('asignaciones_materiales_material_idx').on(t.materialId),
    index('asignaciones_materiales_proyecto_idx').on(t.proyectoId),
    index('asignaciones_materiales_fecha_idx').on(t.fecha),
  ],
);

// cantidad is BigDecimal in Java (NUMERIC column); Drizzle reads it as a number.
export const asignacionesConsumibles = sqliteTable(
  'asignaciones_consumibles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cantidad: real('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    consumibleId: integer('consumible_id'),
    proyectoId: integer('proyecto_id'),
    /** Weighted average cost at assignment time (0008); NULL on legacy rows. */
    costoUnitarioCentavos: integer('costo_unitario_centavos'),
    ...anulacion(),
  },
  (t) => [
    index('asignaciones_consumibles_consumible_idx').on(t.consumibleId),
    index('asignaciones_consumibles_proyecto_idx').on(t.proyectoId),
    index('asignaciones_consumibles_fecha_idx').on(t.fecha),
  ],
);

export const devoluciones = sqliteTable(
  'devoluciones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fecha: text('fecha'),
    observacion: text('observacion'),
    compraId: integer('compra_id'),
    ...anulacion(),
  },
  (t) => [
    index('devoluciones_compra_idx').on(t.compraId),
    index('devoluciones_fecha_idx').on(t.fecha),
  ],
);

export const lineasDevoluciones = sqliteTable(
  'lineas_devoluciones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    devolucionId: integer('devolucion_id'),
    tipo: text('tipo'),
    productoId: integer('producto_id'),
    descripcion: text('descripcion'),
    cantidad: integer('cantidad'),
  },
  (t) => [
    index('lineas_devoluciones_devolucion_idx').on(t.devolucionId),
    index('lineas_devoluciones_producto_idx').on(t.tipo, t.productoId),
  ],
);
