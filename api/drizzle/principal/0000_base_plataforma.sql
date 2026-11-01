-- Baseline of the tables that Hibernate created (ddl-auto: update).
-- IF NOT EXISTS keeps this idempotent over an existing production database:
-- the CREATE only runs on a fresh install. Columns added later go in ALTER statements
-- of new migration files, never in these CREATEs.

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  nombre TEXT,
  nivel_acceso TEXT,
  activo INTEGER,
  fecha_creacion TEXT,
  ultimo_acceso TEXT,
  fecha_bloqueo TEXT,
  motivo_bloqueo TEXT
);

CREATE TABLE IF NOT EXISTS niveles_acceso (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT,
  usuario_raiz_id INTEGER
);

CREATE TABLE IF NOT EXISTS proveedores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT,
  telefono TEXT,
  correo TEXT,
  direccion TEXT
);

INSERT INTO niveles_acceso (codigo, nombre)
  SELECT 'ROOT', 'Raíz' WHERE NOT EXISTS (SELECT 1 FROM niveles_acceso WHERE upper(codigo) = 'ROOT');
INSERT INTO niveles_acceso (codigo, nombre)
  SELECT 'ADMIN', 'Administrador' WHERE NOT EXISTS (SELECT 1 FROM niveles_acceso WHERE upper(codigo) = 'ADMIN');
INSERT INTO niveles_acceso (codigo, nombre)
  SELECT 'SUPERVISOR', 'Supervisor' WHERE NOT EXISTS (SELECT 1 FROM niveles_acceso WHERE upper(codigo) = 'SUPERVISOR');
INSERT INTO niveles_acceso (codigo, nombre)
  SELECT 'USUARIO', 'Usuario' WHERE NOT EXISTS (SELECT 1 FROM niveles_acceso WHERE upper(codigo) = 'USUARIO');
INSERT INTO niveles_acceso (codigo, nombre)
  SELECT 'LECTOR', 'Lector' WHERE NOT EXISTS (SELECT 1 FROM niveles_acceso WHERE upper(codigo) = 'LECTOR');
