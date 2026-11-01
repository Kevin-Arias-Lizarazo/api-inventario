// @ts-check
// Purchasing tables: proveedores, compras (+lines), facturas (+lines), pagos_factura and
// ordenes_compra (+lines). Column names match Hibernate (snake_case; @ManyToOne x -> x_id).
// Business documents carry the C4 void columns (anulado_en, anulado_por, motivo_anulacion).
// Hibernate types: Integer/Long -> INTEGER, Double -> REAL. Money is still stored as REAL (A5);
// every calculation goes through the Decimal port.
import { sqliteTable, integer, text, real, index } from 'drizzle-orm/sqlite-core';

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
    facturaId: integer('factura_id'),
    proveedorId: integer('proveedor_id'),
    ...anulacion(),
  },
  (t) => [
    index('compras_proveedor_idx').on(t.proveedorId),
    index('compras_factura_idx').on(t.facturaId),
    index('compras_fecha_idx').on(t.fecha),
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
  },
  (t) => [
    index('lineas_compras_compra_idx').on(t.compraId),
    index('lineas_compras_producto_idx').on(t.tipo, t.productoId),
  ],
);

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
    total: real('total'),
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
    costoUnitario: real('costo_unitario'),
    subtotal: real('subtotal'),
  },
  (t) => [index('lineas_ordenes_compra_orden_idx').on(t.ordenId)],
);
