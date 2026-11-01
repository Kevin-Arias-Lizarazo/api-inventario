-- Projects and employees: tables that Hibernate created (ddl-auto: update).
-- IF NOT EXISTS keeps this idempotent over an existing production database.
-- Both are catalogs: rows are physically deleted (as in Java) and every write is audited.

CREATE TABLE IF NOT EXISTS empleados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT,
  nombre TEXT,
  documento TEXT,
  cargo TEXT,
  telefono TEXT,
  correo TEXT,
  direccion TEXT,
  fecha_ingreso TEXT,
  hoja_vida TEXT,
  foto_url TEXT
);

CREATE TABLE IF NOT EXISTS proyectos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT,
  nombre TEXT,
  cliente TEXT,
  ubicacion TEXT,
  descripcion TEXT,
  fecha_inicio TEXT,
  fecha_fin TEXT,
  estado TEXT
);

-- Indexes for /paginado filters, default ordering and the unique-name check.
CREATE INDEX IF NOT EXISTS empleados_nombre_idx ON empleados (nombre);
CREATE INDEX IF NOT EXISTS empleados_cargo_idx ON empleados (cargo);
CREATE INDEX IF NOT EXISTS empleados_codigo_idx ON empleados (codigo);

CREATE INDEX IF NOT EXISTS proyectos_nombre_idx ON proyectos (nombre);
CREATE INDEX IF NOT EXISTS proyectos_estado_idx ON proyectos (estado);
CREATE INDEX IF NOT EXISTS proyectos_cliente_idx ON proyectos (cliente);
CREATE INDEX IF NOT EXISTS proyectos_codigo_idx ON proyectos (codigo);
