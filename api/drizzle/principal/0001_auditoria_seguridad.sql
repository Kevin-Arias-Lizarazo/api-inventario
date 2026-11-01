-- Security and audit: hash-chained append-only audit trail and persistent login attempts.

CREATE TABLE auditoria (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  fecha TEXT NOT NULL,
  actor_usuario_id INTEGER,
  actor_username TEXT,
  actor_nivel TEXT,
  actor_sesion_id INTEGER,
  origen_ip TEXT,
  origen_request_id TEXT,
  origen_ruta TEXT,
  accion TEXT NOT NULL,
  entidad_tipo TEXT,
  entidad_id TEXT,
  cambios TEXT NOT NULL,
  motivo TEXT,
  resultado TEXT NOT NULL,
  hash_previo TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX auditoria_fecha_idx ON auditoria (fecha);
CREATE INDEX auditoria_entidad_idx ON auditoria (entidad_tipo, entidad_id);
CREATE INDEX auditoria_usuario_idx ON auditoria (actor_username);
CREATE INDEX auditoria_accion_idx ON auditoria (accion);

CREATE TRIGGER auditoria_sin_update BEFORE UPDATE ON auditoria
BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END;

CREATE TRIGGER auditoria_sin_delete BEFORE DELETE ON auditoria
BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END;

CREATE TABLE intentos_login (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clave TEXT NOT NULL,
  tipo TEXT NOT NULL,
  fecha TEXT NOT NULL
);
CREATE INDEX intentos_login_clave_idx ON intentos_login (tipo, clave, fecha);

CREATE INDEX IF NOT EXISTS proveedores_nombre_idx ON proveedores (nombre);
