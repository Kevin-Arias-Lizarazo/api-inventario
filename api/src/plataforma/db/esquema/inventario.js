// @ts-check
// Inventory tables: catalogs (herramientas, materiales, consumibles, epp), their stock movements
// and inventory adjustments. Column names match Hibernate (snake_case). Movements and adjustments
// carry the C4 void columns (anulado_en, anulado_por, motivo_anulacion).
// Hibernate types: Integer/Long -> INTEGER, Double -> REAL, BigDecimal -> NUMERIC (read as JS number).
// Money is INTEGER cents (ultimo_costo_centavos, migration 0009).
// *_nombre_lower_idx: expression indexes for the case-insensitive name checks (migration 0010).
import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, real, index } from 'drizzle-orm/sqlite-core';

/** C4 void columns; a fresh builder set per table. */
const anulacion = () => ({
  anuladoEn: text('anulado_en'),
  anuladoPor: text('anulado_por'),
  motivoAnulacion: text('motivo_anulacion'),
});

export const herramientas = sqliteTable(
  'herramientas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre'),
    marca: text('marca'),
    codigo: text('codigo'),
    descripcion: text('descripcion'),
    fotoUrl: text('foto_url'),
    cantidadTotal: integer('cantidad_total'),
    cantidadDanada: integer('cantidad_danada'),
    cantidadPerdida: integer('cantidad_perdida'),
    ultimoCostoCentavos: integer('ultimo_costo_centavos'),
    stockMinimo: integer('stock_minimo'),
  },
  (t) => [
    index('herramientas_nombre_idx').on(t.nombre),
    index('herramientas_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('herramientas_marca_idx').on(t.marca),
    index('herramientas_codigo_idx').on(t.codigo),
  ],
);

export const materiales = sqliteTable(
  'materiales',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre'),
    marca: text('marca'),
    unidad: text('unidad'),
    stock: integer('stock'),
    ultimoCostoCentavos: integer('ultimo_costo_centavos'),
    stockMinimo: integer('stock_minimo'),
    descripcion: text('descripcion'),
    fotoUrl: text('foto_url'),
  },
  (t) => [
    index('materiales_nombre_idx').on(t.nombre),
    index('materiales_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('materiales_marca_idx').on(t.marca),
    index('materiales_unidad_idx').on(t.unidad),
  ],
);

// stock / stock_minimo are BigDecimal in Java (NUMERIC column); Drizzle reads them as numbers.
export const consumibles = sqliteTable(
  'consumibles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    codigo: text('codigo'),
    nombre: text('nombre'),
    marca: text('marca'),
    unidad: text('unidad'),
    stock: real('stock'),
    ultimoCostoCentavos: integer('ultimo_costo_centavos'),
    stockMinimo: real('stock_minimo'),
    descripcion: text('descripcion'),
    fotoUrl: text('foto_url'),
  },
  (t) => [
    index('consumibles_nombre_idx').on(t.nombre),
    index('consumibles_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('consumibles_marca_idx').on(t.marca),
    index('consumibles_unidad_idx').on(t.unidad),
    index('consumibles_codigo_idx').on(t.codigo),
  ],
);

export const epp = sqliteTable(
  'epp',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre'),
    marca: text('marca'),
    descripcion: text('descripcion'),
    stock: integer('stock'),
    ultimoCostoCentavos: integer('ultimo_costo_centavos'),
    stockMinimo: integer('stock_minimo'),
    fechaVencimiento: text('fecha_vencimiento'),
    fotoUrl: text('foto_url'),
  },
  (t) => [
    index('epp_nombre_idx').on(t.nombre),
    index('epp_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('epp_marca_idx').on(t.marca),
  ],
);

export const movimientosHerramientas = sqliteTable(
  'movimientos_herramientas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo'),
    cantidad: integer('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    herramientaId: integer('herramienta_id'),
    ...anulacion(),
  },
  (t) => [
    index('movimientos_herramientas_herramienta_idx').on(t.herramientaId),
    index('movimientos_herramientas_fecha_idx').on(t.fecha),
  ],
);

export const movimientosMateriales = sqliteTable(
  'movimientos_materiales',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo'),
    cantidad: integer('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    materialId: integer('material_id'),
    ...anulacion(),
  },
  (t) => [
    index('movimientos_materiales_material_idx').on(t.materialId),
    index('movimientos_materiales_fecha_idx').on(t.fecha),
  ],
);

export const movimientosConsumibles = sqliteTable(
  'movimientos_consumibles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo'),
    cantidad: real('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    consumibleId: integer('consumible_id'),
    ...anulacion(),
  },
  (t) => [
    index('movimientos_consumibles_consumible_idx').on(t.consumibleId),
    index('movimientos_consumibles_fecha_idx').on(t.fecha),
  ],
);

export const movimientosEpp = sqliteTable(
  'movimientos_epp',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo'),
    cantidad: integer('cantidad'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    eppId: integer('epp_id'),
    ...anulacion(),
  },
  (t) => [
    index('movimientos_epp_epp_idx').on(t.eppId),
    index('movimientos_epp_fecha_idx').on(t.fecha),
  ],
);

export const ajustes = sqliteTable('ajustes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  fecha: text('fecha'),
  observacion: text('observacion'),
  motivo: text('motivo'),
  ...anulacion(),
});

export const lineasAjustes = sqliteTable(
  'lineas_ajustes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ajusteId: integer('ajuste_id'),
    tipoMovimiento: text('tipo_movimiento'),
    tipoProducto: text('tipo_producto'),
    productoId: integer('producto_id'),
    descripcion: text('descripcion'),
    cantidad: integer('cantidad'),
    cantidadDisponible: integer('cantidad_disponible'),
  },
  (t) => [
    index('lineas_ajustes_ajuste_idx').on(t.ajusteId),
    index('lineas_ajustes_producto_idx').on(t.tipoProducto, t.productoId),
  ],
);

// ---- Weighted average cost (0008), integer cents; one row per product ----
// The row is created when a product is created with a cost, or on its first recalculation.
// costoBaseCentavos: value of the opening balance of the replay (C07), written only when the row
// is created (0008 seed from ultimo_costo, product creation, or the last cost of a product that
// had no row yet), never rewritten.

export const costosHerramientas = sqliteTable('costos_herramientas', {
  herramientaId: integer('herramienta_id').primaryKey().references(() => herramientas.id, { onDelete: 'cascade' }),
  costoPromedioCentavos: integer('costo_promedio_centavos'),
  costoBaseCentavos: integer('costo_base_centavos'),
  actualizadoEn: text('actualizado_en'),
});

export const costosMateriales = sqliteTable('costos_materiales', {
  materialId: integer('material_id').primaryKey().references(() => materiales.id, { onDelete: 'cascade' }),
  costoPromedioCentavos: integer('costo_promedio_centavos'),
  costoBaseCentavos: integer('costo_base_centavos'),
  actualizadoEn: text('actualizado_en'),
});

export const costosConsumibles = sqliteTable('costos_consumibles', {
  consumibleId: integer('consumible_id').primaryKey().references(() => consumibles.id, { onDelete: 'cascade' }),
  costoPromedioCentavos: integer('costo_promedio_centavos'),
  costoBaseCentavos: integer('costo_base_centavos'),
  actualizadoEn: text('actualizado_en'),
});

export const costosEpp = sqliteTable('costos_epp', {
  eppId: integer('epp_id').primaryKey().references(() => epp.id, { onDelete: 'cascade' }),
  costoPromedioCentavos: integer('costo_promedio_centavos'),
  costoBaseCentavos: integer('costo_base_centavos'),
  actualizadoEn: text('actualizado_en'),
});
