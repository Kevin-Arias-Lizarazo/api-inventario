-- Sync outbox (its own SQLite file, not inventario.db). One row per local transaction event (P12):
-- the chain link that travels in the lote (seq, hash_previo, hash) and the row changes
-- ({tabla, op, clave, fila}) the cloud applier needs, kept as a JSON array.
-- A row stays 'pendiente' until the cloud confirms its seq with a 200 (SYNC S3), and confirmed rows
-- are kept so a 409 can compare the local hash of esperado.seq - 1 (SYNC R5.1).
CREATE TABLE cambios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seq INTEGER NOT NULL UNIQUE CHECK (seq >= 1),
  instalacion_id TEXT,
  hash_previo TEXT NOT NULL CHECK (length(hash_previo) = 64),
  hash TEXT NOT NULL CHECK (length(hash) = 64),
  cambios TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmado')),
  creado_en TEXT NOT NULL,
  confirmado_en TEXT
);
CREATE INDEX cambios_estado_seq_idx ON cambios (estado, seq);
