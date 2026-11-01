-- Inventory: catalogs (herramientas, materiales, consumibles, epp), stock movements and
-- adjustments, exactly as Hibernate created them (ddl-auto: update). IF NOT EXISTS keeps this
-- idempotent over an existing production database. No REFERENCES: integrity is checked by the
-- application with the Java messages (409/400).
-- Hibernate types: Integer/Long -> INTEGER, Double -> REAL, BigDecimal -> NUMERIC.

CREATE TABLE IF NOT EXISTS herramientas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT,
  marca TEXT,
  codigo TEXT,
  descripcion TEXT,
  foto_url TEXT,
  cantidad_total INTEGER,
  cantidad_danada INTEGER,
  cantidad_perdida INTEGER,
  ultimo_costo REAL,
  stock_minimo INTEGER
);

CREATE TABLE IF NOT EXISTS materiales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT,
  marca TEXT,
  unidad TEXT,
  stock INTEGER,
  ultimo_costo REAL,
  stock_minimo INTEGER,
  descripcion TEXT,
  foto_url TEXT
);

CREATE TABLE IF NOT EXISTS consumibles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT,
  nombre TEXT,
  marca TEXT,
  unidad TEXT,
  stock NUMERIC,
  ultimo_costo REAL,
  stock_minimo NUMERIC,
  descripcion TEXT,
  foto_url TEXT
);

CREATE TABLE IF NOT EXISTS epp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT,
  marca TEXT,
  descripcion TEXT,
  stock INTEGER,
  ultimo_costo REAL,
  stock_minimo INTEGER,
  fecha_vencimiento TEXT,
  foto_url TEXT
);

CREATE TABLE IF NOT EXISTS movimientos_herramientas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT,
  cantidad INTEGER,
  fecha TEXT,
  observacion TEXT,
  herramienta_id INTEGER
);

CREATE TABLE IF NOT EXISTS movimientos_materiales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT,
  cantidad INTEGER,
  fecha TEXT,
  observacion TEXT,
  material_id INTEGER
);

CREATE TABLE IF NOT EXISTS movimientos_consumibles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT,
  cantidad NUMERIC,
  fecha TEXT,
  observacion TEXT,
  consumible_id INTEGER
);

CREATE TABLE IF NOT EXISTS movimientos_epp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT,
  cantidad INTEGER,
  fecha TEXT,
  observacion TEXT,
  epp_id INTEGER
);

CREATE TABLE IF NOT EXISTS ajustes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  observacion TEXT,
  motivo TEXT
);

CREATE TABLE IF NOT EXISTS lineas_ajustes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ajuste_id INTEGER,
  tipo_movimiento TEXT,
  tipo_producto TEXT,
  producto_id INTEGER,
  descripcion TEXT,
  cantidad INTEGER,
  cantidad_disponible INTEGER
);

-- C4: movements and adjustments are voided, never physically deleted.
ALTER TABLE movimientos_herramientas ADD COLUMN anulado_en TEXT;
ALTER TABLE movimientos_herramientas ADD COLUMN anulado_por TEXT;
ALTER TABLE movimientos_herramientas ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE movimientos_materiales ADD COLUMN anulado_en TEXT;
ALTER TABLE movimientos_materiales ADD COLUMN anulado_por TEXT;
ALTER TABLE movimientos_materiales ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE movimientos_consumibles ADD COLUMN anulado_en TEXT;
ALTER TABLE movimientos_consumibles ADD COLUMN anulado_por TEXT;
ALTER TABLE movimientos_consumibles ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE movimientos_epp ADD COLUMN anulado_en TEXT;
ALTER TABLE movimientos_epp ADD COLUMN anulado_por TEXT;
ALTER TABLE movimientos_epp ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE ajustes ADD COLUMN anulado_en TEXT;
ALTER TABLE ajustes ADD COLUMN anulado_por TEXT;
ALTER TABLE ajustes ADD COLUMN motivo_anulacion TEXT;

-- Indexes for /paginado filters, default ordering, unique-name checks and reference checks.
CREATE INDEX IF NOT EXISTS herramientas_nombre_idx ON herramientas (nombre);
CREATE INDEX IF NOT EXISTS herramientas_marca_idx ON herramientas (marca);
CREATE INDEX IF NOT EXISTS herramientas_codigo_idx ON herramientas (codigo);

CREATE INDEX IF NOT EXISTS materiales_nombre_idx ON materiales (nombre);
CREATE INDEX IF NOT EXISTS materiales_marca_idx ON materiales (marca);
CREATE INDEX IF NOT EXISTS materiales_unidad_idx ON materiales (unidad);

CREATE INDEX IF NOT EXISTS consumibles_nombre_idx ON consumibles (nombre);
CREATE INDEX IF NOT EXISTS consumibles_marca_idx ON consumibles (marca);
CREATE INDEX IF NOT EXISTS consumibles_unidad_idx ON consumibles (unidad);
CREATE INDEX IF NOT EXISTS consumibles_codigo_idx ON consumibles (codigo);

CREATE INDEX IF NOT EXISTS epp_nombre_idx ON epp (nombre);
CREATE INDEX IF NOT EXISTS epp_marca_idx ON epp (marca);

CREATE INDEX IF NOT EXISTS movimientos_herramientas_herramienta_idx ON movimientos_herramientas (herramienta_id);
CREATE INDEX IF NOT EXISTS movimientos_herramientas_fecha_idx ON movimientos_herramientas (fecha);
CREATE INDEX IF NOT EXISTS movimientos_materiales_material_idx ON movimientos_materiales (material_id);
CREATE INDEX IF NOT EXISTS movimientos_materiales_fecha_idx ON movimientos_materiales (fecha);
CREATE INDEX IF NOT EXISTS movimientos_consumibles_consumible_idx ON movimientos_consumibles (consumible_id);
CREATE INDEX IF NOT EXISTS movimientos_consumibles_fecha_idx ON movimientos_consumibles (fecha);
CREATE INDEX IF NOT EXISTS movimientos_epp_epp_idx ON movimientos_epp (epp_id);
CREATE INDEX IF NOT EXISTS movimientos_epp_fecha_idx ON movimientos_epp (fecha);

CREATE INDEX IF NOT EXISTS lineas_ajustes_ajuste_idx ON lineas_ajustes (ajuste_id);
CREATE INDEX IF NOT EXISTS lineas_ajustes_producto_idx ON lineas_ajustes (tipo_producto, producto_id);
