-- sesiones.db. The Java backend created `sesiones` without sse_hash; sessions are not migrated
-- (everyone logs in again after cutover), so the table is recreated.

DROP TABLE IF EXISTS sesiones;

CREATE TABLE sesiones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  access_hash TEXT UNIQUE NOT NULL,
  refresh_hash TEXT UNIQUE NOT NULL,
  sse_hash TEXT,
  access_vence TEXT NOT NULL,
  usuario_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  rol TEXT NOT NULL,
  permisos TEXT,
  fecha_creacion TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  bloqueada INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sesiones_usuario_idx ON sesiones (usuario_id);
CREATE INDEX sesiones_sse_idx ON sesiones (sse_hash);

CREATE TABLE refresh_rotados (
  hash TEXT PRIMARY KEY,
  sesion_id INTEGER NOT NULL,
  fecha TEXT NOT NULL
);

CREATE TABLE limites (
  clave TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  reinicio INTEGER NOT NULL
);
