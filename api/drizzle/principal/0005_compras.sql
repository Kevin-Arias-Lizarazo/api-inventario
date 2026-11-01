-- Purchasing documents (compras, facturas, pagos, ordenes de compra) exactly as Hibernate created
-- them (ddl-auto: update). IF NOT EXISTS keeps this idempotent over an existing production
-- database. No REFERENCES: integrity is checked by the application with the Java messages.
-- Hibernate types: Integer/Long -> INTEGER, Double -> REAL (money stays REAL until the cents
-- data migration; calculations use the Decimal port).

CREATE TABLE IF NOT EXISTS compras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  observacion TEXT,
  factura_id INTEGER,
  proveedor_id INTEGER
);

CREATE TABLE IF NOT EXISTS lineas_compras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compra_id INTEGER,
  tipo TEXT,
  producto_id INTEGER,
  descripcion TEXT,
  cantidad INTEGER
);

CREATE TABLE IF NOT EXISTS facturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT,
  fecha TEXT,
  observacion TEXT,
  compra_id INTEGER,
  total REAL,
  proveedor_id INTEGER
);

CREATE TABLE IF NOT EXISTS lineas_facturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  factura_id INTEGER,
  tipo TEXT,
  producto_id INTEGER,
  descripcion TEXT,
  cantidad INTEGER,
  costo_unitario REAL,
  subtotal REAL
);

CREATE TABLE IF NOT EXISTS pagos_factura (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  factura_id INTEGER,
  fecha TEXT,
  monto REAL,
  observacion TEXT
);

CREATE TABLE IF NOT EXISTS ordenes_compra (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  observacion TEXT,
  total REAL,
  proveedor_id INTEGER
);

CREATE TABLE IF NOT EXISTS lineas_ordenes_compra (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  orden_id INTEGER,
  tipo TEXT,
  producto_id INTEGER,
  descripcion TEXT,
  cantidad INTEGER,
  costo_unitario REAL,
  subtotal REAL
);

-- C4: purchasing documents are voided, never physically deleted.
ALTER TABLE compras ADD COLUMN anulado_en TEXT;
ALTER TABLE compras ADD COLUMN anulado_por TEXT;
ALTER TABLE compras ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE facturas ADD COLUMN anulado_en TEXT;
ALTER TABLE facturas ADD COLUMN anulado_por TEXT;
ALTER TABLE facturas ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE pagos_factura ADD COLUMN anulado_en TEXT;
ALTER TABLE pagos_factura ADD COLUMN anulado_por TEXT;
ALTER TABLE pagos_factura ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE ordenes_compra ADD COLUMN anulado_en TEXT;
ALTER TABLE ordenes_compra ADD COLUMN anulado_por TEXT;
ALTER TABLE ordenes_compra ADD COLUMN motivo_anulacion TEXT;

-- Indexes for /paginado filters, line lookups, last-cost lookups and reference checks.
CREATE INDEX IF NOT EXISTS compras_proveedor_idx ON compras (proveedor_id);
CREATE INDEX IF NOT EXISTS compras_factura_idx ON compras (factura_id);
CREATE INDEX IF NOT EXISTS compras_fecha_idx ON compras (fecha);
CREATE INDEX IF NOT EXISTS lineas_compras_compra_idx ON lineas_compras (compra_id);
CREATE INDEX IF NOT EXISTS lineas_compras_producto_idx ON lineas_compras (tipo, producto_id);

CREATE INDEX IF NOT EXISTS facturas_proveedor_idx ON facturas (proveedor_id);
CREATE INDEX IF NOT EXISTS facturas_compra_idx ON facturas (compra_id);
CREATE INDEX IF NOT EXISTS facturas_fecha_idx ON facturas (fecha);
CREATE INDEX IF NOT EXISTS lineas_facturas_factura_idx ON lineas_facturas (factura_id);
CREATE INDEX IF NOT EXISTS lineas_facturas_producto_idx ON lineas_facturas (tipo, producto_id);

CREATE INDEX IF NOT EXISTS pagos_factura_factura_idx ON pagos_factura (factura_id);

CREATE INDEX IF NOT EXISTS ordenes_compra_proveedor_idx ON ordenes_compra (proveedor_id);
CREATE INDEX IF NOT EXISTS ordenes_compra_fecha_idx ON ordenes_compra (fecha);
CREATE INDEX IF NOT EXISTS lineas_ordenes_compra_orden_idx ON lineas_ordenes_compra (orden_id);
