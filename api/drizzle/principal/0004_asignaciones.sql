-- Assignments (tools, materials, consumables) and purchase returns, exactly as Hibernate created
-- them (ddl-auto: update). IF NOT EXISTS keeps this idempotent over an existing production
-- database. No REFERENCES: integrity is checked by the application with the Java messages.
-- Hibernate types: Integer/Long -> INTEGER, Boolean -> INTEGER (0/1), BigDecimal -> NUMERIC.

CREATE TABLE IF NOT EXISTS asignaciones_herramientas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lugar TEXT,
  fecha TEXT,
  devuelta INTEGER,
  fecha_devolucion TEXT,
  cantidad INTEGER,
  empleado_id INTEGER,
  herramienta_id INTEGER
);

CREATE TABLE IF NOT EXISTS asignaciones_materiales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cantidad INTEGER,
  fecha TEXT,
  observacion TEXT,
  movimiento_id INTEGER,
  material_id INTEGER,
  proyecto_id INTEGER
);

CREATE TABLE IF NOT EXISTS asignaciones_consumibles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cantidad NUMERIC,
  fecha TEXT,
  observacion TEXT,
  consumible_id INTEGER,
  proyecto_id INTEGER
);

CREATE TABLE IF NOT EXISTS devoluciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  observacion TEXT,
  compra_id INTEGER
);

CREATE TABLE IF NOT EXISTS lineas_devoluciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  devolucion_id INTEGER,
  tipo TEXT,
  producto_id INTEGER,
  descripcion TEXT,
  cantidad INTEGER
);

-- C4: assignments and returns are voided, never physically deleted.
ALTER TABLE asignaciones_herramientas ADD COLUMN anulado_en TEXT;
ALTER TABLE asignaciones_herramientas ADD COLUMN anulado_por TEXT;
ALTER TABLE asignaciones_herramientas ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE asignaciones_materiales ADD COLUMN anulado_en TEXT;
ALTER TABLE asignaciones_materiales ADD COLUMN anulado_por TEXT;
ALTER TABLE asignaciones_materiales ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE asignaciones_consumibles ADD COLUMN anulado_en TEXT;
ALTER TABLE asignaciones_consumibles ADD COLUMN anulado_por TEXT;
ALTER TABLE asignaciones_consumibles ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE devoluciones ADD COLUMN anulado_en TEXT;
ALTER TABLE devoluciones ADD COLUMN anulado_por TEXT;
ALTER TABLE devoluciones ADD COLUMN motivo_anulacion TEXT;

-- Indexes for /paginado filters, availability sums, FIFO returns and reference checks.
CREATE INDEX IF NOT EXISTS asignaciones_herramientas_herramienta_idx ON asignaciones_herramientas (herramienta_id);
CREATE INDEX IF NOT EXISTS asignaciones_herramientas_empleado_idx ON asignaciones_herramientas (empleado_id);
CREATE INDEX IF NOT EXISTS asignaciones_herramientas_fecha_idx ON asignaciones_herramientas (fecha);

CREATE INDEX IF NOT EXISTS asignaciones_materiales_material_idx ON asignaciones_materiales (material_id);
CREATE INDEX IF NOT EXISTS asignaciones_materiales_proyecto_idx ON asignaciones_materiales (proyecto_id);
CREATE INDEX IF NOT EXISTS asignaciones_materiales_fecha_idx ON asignaciones_materiales (fecha);

CREATE INDEX IF NOT EXISTS asignaciones_consumibles_consumible_idx ON asignaciones_consumibles (consumible_id);
CREATE INDEX IF NOT EXISTS asignaciones_consumibles_proyecto_idx ON asignaciones_consumibles (proyecto_id);
CREATE INDEX IF NOT EXISTS asignaciones_consumibles_fecha_idx ON asignaciones_consumibles (fecha);

CREATE INDEX IF NOT EXISTS devoluciones_compra_idx ON devoluciones (compra_id);
CREATE INDEX IF NOT EXISTS devoluciones_fecha_idx ON devoluciones (fecha);

CREATE INDEX IF NOT EXISTS lineas_devoluciones_devolucion_idx ON lineas_devoluciones (devolucion_id);
CREATE INDEX IF NOT EXISTS lineas_devoluciones_producto_idx ON lineas_devoluciones (tipo, producto_id);
