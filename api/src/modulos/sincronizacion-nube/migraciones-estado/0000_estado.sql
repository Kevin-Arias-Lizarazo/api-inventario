-- Emitter state (S5/S6), kept in its own queue-adjacent SQLite file. One row: pause flag,
-- reason, Retry-After deadline and the resume cursor used after a convergent 409. The pendientes
-- route and the periodic process read this row without calling the cloud.
CREATE TABLE estado_emisor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pausado INTEGER NOT NULL DEFAULT 0 CHECK (pausado IN (0, 1)),
  motivo TEXT,
  reintentar_hasta TEXT,
  detalle TEXT,
  desde_seq INTEGER CHECK (desde_seq IS NULL OR desde_seq >= 1),
  actualizado_en TEXT NOT NULL
);
