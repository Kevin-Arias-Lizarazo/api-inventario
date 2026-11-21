// @ts-check
// Purchasing tables: proveedores, compras (+lines, +pagos_compra), ordenes_compra (+lines) and
// the read-only legacy facturas (+lines) and pagos_factura. Column names match Hibernate
// (snake_case; @ManyToOne x -> x_id). Business documents carry the C4 void columns
// (anulado_en, anulado_por, motivo_anulacion).
// C6: the purchase is the supplier invoice; its money lives in INTEGER cents columns
// (*_centavos), like purchase orders (0009). Legacy REAL facturas columns stay as they were.
import { sqliteTable, integer, text, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** C4 void columns; a fresh builder set per table. */
const anulacion = () => ({
  anuladoEn: text('anulado_en'),
  anuladoPor: text('anulado_por'),
  motivoAnulacion: text('motivo_anulacion'),
});

export const proveedores = sqliteTable('proveedores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nombre: text('nombre'),
  telefono: text('telefono'),
  correo: text('correo'),
  direccion: text('direccion'),
});

export const compras = sqliteTable(
  'compras',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fecha: text('fecha'),
    observacion: text('observacion'),
    /** Legacy link to the old facturas table (read-only since C6). */
    facturaId: integer('factura_id'),
    proveedorId: integer('proveedor_id'),
    numeroFactura: text('numero_factura'),
    totalCentavos: integer('total_centavos'),
    comprobanteUrl: text('comprobante_url'),
    /** 1 = purchase that never had an invoice (prices pending). */
    sinPrecio: integer('sin_precio').notNull().default(0),
    migradaDeFacturaId: integer('migrada_de_factura_id'),
    ...anulacion(),
  },
  (t) => [
    index('compras_proveedor_idx').on(t.proveedorId),
    index('compras_factura_idx').on(t.facturaId),
    index('compras_fecha_idx').on(t.fecha),
    index('compras_numero_factura_idx').on(t.numeroFactura),
    index('compras_migrada_idx').on(t.migradaDeFacturaId),
  ],
);

export const lineasCompras = sqliteTable(
  'lineas_compras',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    compraId: integer('compra_id'),
    tipo: text('tipo'),
    productoId: integer('producto_id'),
    descripcion: text('descripcion'),
    cantidad: integer('cantidad'),
    costoUnitarioCentavos: integer('costo_unitario_centavos'),
    subtotalCentavos: integer('subtotal_centavos'),
  },
  (t) => [
    index('lineas_compras_compra_idx').on(t.compraId),
    index('lineas_compras_producto_idx').on(t.tipo, t.productoId),
  ],
);

export const pagosCompra = sqliteTable(
  'pagos_compra',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    compraId: integer('compra_id').notNull(),
    fecha: text('fecha'),
    montoCentavos: integer('monto_centavos').notNull(),
    observacion: text('observacion'),
    /** pagos_factura row this payment was migrated from (0007). */
    migradoDePagoId: integer('migrado_de_pago_id'),
    ...anulacion(),
  },
  (t) => [
    index('pagos_compra_compra_idx').on(t.compraId),
    uniqueIndex('pagos_compra_migrado_idx').on(t.migradoDePagoId),
  ],
);

/** Anomalies found while merging facturas into compras (0007); shown inside the purchase. */
export const migracionComprasNotas = sqliteTable(
  'migracion_compras_notas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    compraId: integer('compra_id').notNull(),
    facturaId: integer('factura_id'),
    nota: text('nota').notNull(),
  },
  (t) => [index('migracion_compras_notas_compra_idx').on(t.compraId)],
);

/** Legacy (read-only since C6): merged into compras by 0007. */
export const facturas = sqliteTable(
  'facturas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    numero: text('numero'),
    fecha: text('fecha'),
    observacion: text('observacion'),
    compraId: integer('compra_id'),
    total: real('total'),
    proveedorId: integer('proveedor_id'),
    ...anulacion(),
  },
  (t) => [
    index('facturas_proveedor_idx').on(t.proveedorId),
    index('facturas_compra_idx').on(t.compraId),
    index('facturas_fecha_idx').on(t.fecha),
  ],
);

export const lineasFacturas = sqliteTable(
  'lineas_facturas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    facturaId: integer('factura_id'),
    tipo: text('tipo'),
    productoId: integer('producto_id'),
    descripcion: text('descripcion'),
    cantidad: integer('cantidad'),
    costoUnitario: real('costo_unitario'),
    subtotal: real('subtotal'),
  },
  (t) => [
    index('lineas_facturas_factura_idx').on(t.facturaId),
    index('lineas_facturas_producto_idx').on(t.tipo, t.productoId),
  ],
);

export const pagosFactura = sqliteTable(
  'pagos_factura',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    facturaId: integer('factura_id'),
    fecha: text('fecha'),
    monto: real('monto'),
    observacion: text('observacion'),
    ...anulacion(),
  },
  (t) => [index('pagos_factura_factura_idx').on(t.facturaId)],
);

export const ordenesCompra = sqliteTable(
  'ordenes_compra',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fecha: text('fecha'),
    observacion: text('observacion'),
    totalCentavos: integer('total_centavos'),
    proveedorId: integer('proveedor_id'),
    ...anulacion(),
  },
  (t) => [
    index('ordenes_compra_proveedor_idx').on(t.proveedorId),
    index('ordenes_compra_fecha_idx').on(t.fecha),
  ],
);

export const lineasOrdenesCompra = sqliteTable(
  'lineas_ordenes_compra',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ordenId: integer('orden_id'),
    tipo: text('tipo'),
    productoId: integer('producto_id'),
    descripcion: text('descripcion'),
    cantidad: integer('cantidad'),
    costoUnitarioCentavos: integer('costo_unitario_centavos'),
    subtotalCentavos: integer('subtotal_centavos'),
  },
  (t) => [index('lineas_ordenes_compra_orden_idx').on(t.ordenId)],
);
