-- Weighted average cost and project expenses. Money is stored as INTEGER cents (never REAL).
--
-- A) costos_<producto>: weighted average cost per product, one table per product kind with a real
--    foreign key to its catalog row (catalogs are physically deleted, so the cost row goes with
--    it: ON DELETE CASCADE). costo_base_centavos is the starting average of the replay (seeded
--    from ultimo_costo, never rewritten) so that recalculating twice gives the same value.
--    Products created later get their row lazily on the first recalculation; a missing row reads
--    as "no average" (null).
-- B) asignaciones_materiales / asignaciones_consumibles: cost snapshot (the average at assignment
--    time). Legacy rows stay NULL (the project detail then shows the current average as estimated).
-- C) categorias_gasto (catalog, deactivated instead of deleted) and gastos_proyecto (C4: voided,
--    never deleted).
-- Conversions: CAST(ROUND(x * 100) AS INTEGER). Every step is guarded so it can be re-run safely.

CREATE TABLE IF NOT EXISTS costos_herramientas (
  herramienta_id INTEGER PRIMARY KEY REFERENCES herramientas(id) ON DELETE CASCADE,
  costo_promedio_centavos INTEGER,
  costo_base_centavos INTEGER,
  actualizado_en TEXT
);

CREATE TABLE IF NOT EXISTS costos_materiales (
  material_id INTEGER PRIMARY KEY REFERENCES materiales(id) ON DELETE CASCADE,
  costo_promedio_centavos INTEGER,
  costo_base_centavos INTEGER,
  actualizado_en TEXT
);

CREATE TABLE IF NOT EXISTS costos_consumibles (
  consumible_id INTEGER PRIMARY KEY REFERENCES consumibles(id) ON DELETE CASCADE,
  costo_promedio_centavos INTEGER,
  costo_base_centavos INTEGER,
  actualizado_en TEXT
);

CREATE TABLE IF NOT EXISTS costos_epp (
  epp_id INTEGER PRIMARY KEY REFERENCES epp(id) ON DELETE CASCADE,
  costo_promedio_centavos INTEGER,
  costo_base_centavos INTEGER,
  actualizado_en TEXT
);

-- Seed: one row per existing product with its last cost as the starting average.
INSERT OR IGNORE INTO costos_herramientas (herramienta_id, costo_promedio_centavos, costo_base_centavos, actualizado_en)
SELECT id,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM herramientas;

INSERT OR IGNORE INTO costos_materiales (material_id, costo_promedio_centavos, costo_base_centavos, actualizado_en)
SELECT id,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM materiales;

INSERT OR IGNORE INTO costos_consumibles (consumible_id, costo_promedio_centavos, costo_base_centavos, actualizado_en)
SELECT id,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM consumibles;

INSERT OR IGNORE INTO costos_epp (epp_id, costo_promedio_centavos, costo_base_centavos, actualizado_en)
SELECT id,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  CASE WHEN ultimo_costo IS NULL THEN NULL ELSE CAST(ROUND(ultimo_costo * 100) AS INTEGER) END,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM epp;

-- B) Cost snapshot of project assignments.
ALTER TABLE asignaciones_materiales ADD COLUMN costo_unitario_centavos INTEGER;
ALTER TABLE asignaciones_consumibles ADD COLUMN costo_unitario_centavos INTEGER;

-- C) Project expenses.
CREATE TABLE IF NOT EXISTS categorias_gasto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  activo INTEGER NOT NULL DEFAULT 1
);

INSERT OR IGNORE INTO categorias_gasto (nombre) VALUES ('Acarreo'), ('Contratista'), ('Alquiler'), ('Transporte'), ('Otro');

CREATE TABLE IF NOT EXISTS gastos_proyecto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proyecto_id INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  categoria_id INTEGER NOT NULL,
  descripcion TEXT,
  proveedor_id INTEGER,
  monto_centavos INTEGER NOT NULL,
  creado_en TEXT NOT NULL,
  anulado_en TEXT,
  anulado_por TEXT,
  motivo_anulacion TEXT
);

CREATE INDEX IF NOT EXISTS gastos_proyecto_proyecto_idx ON gastos_proyecto (proyecto_id);
CREATE INDEX IF NOT EXISTS gastos_proyecto_fecha_idx ON gastos_proyecto (fecha);
