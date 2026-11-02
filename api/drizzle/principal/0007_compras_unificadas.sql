-- C6: one purchasing document. The purchase (compras) IS the supplier invoice: it carries the
-- invoice number, the unit prices, the total and the payments; payments and debt belong to the
-- whole document. Money is stored as INTEGER cents in new columns (never REAL).
-- facturas / lineas_facturas / pagos_factura are kept untouched as read-only legacy.
--
-- Data migration (set-based, pure SQL), every step guarded so it can be re-run safely:
--   1. purchase linked to an invoice: the invoice number, total and line prices are copied into
--      the purchase (stock quantities stay the purchase's); anomalies go to
--      migracion_compras_notas; its invoice payments move to pagos_compra.
--   2. invoice without purchase: a new purchase is created (migrada_de_factura_id) with its
--      lines, prices and total, WITHOUT stock movements, plus a note; its payments move too.
--   3. purchase without invoice: sin_precio = 1 (prices pending), total NULL.
-- Voided rows (anulado_en) carry their voiding over. Conversions: CAST(ROUND(x * 100) AS INTEGER).

ALTER TABLE compras ADD COLUMN numero_factura TEXT;
ALTER TABLE compras ADD COLUMN total_centavos INTEGER;
ALTER TABLE compras ADD COLUMN comprobante_url TEXT;
ALTER TABLE compras ADD COLUMN sin_precio INTEGER NOT NULL DEFAULT 0;
ALTER TABLE compras ADD COLUMN migrada_de_factura_id INTEGER;

ALTER TABLE lineas_compras ADD COLUMN costo_unitario_centavos INTEGER;
ALTER TABLE lineas_compras ADD COLUMN subtotal_centavos INTEGER;

CREATE TABLE IF NOT EXISTS pagos_compra (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compra_id INTEGER NOT NULL,
  fecha TEXT,
  monto_centavos INTEGER NOT NULL,
  observacion TEXT,
  migrado_de_pago_id INTEGER,
  anulado_en TEXT,
  anulado_por TEXT,
  motivo_anulacion TEXT
);

CREATE TABLE IF NOT EXISTS migracion_compras_notas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compra_id INTEGER NOT NULL,
  factura_id INTEGER,
  nota TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS compras_numero_factura_idx ON compras (numero_factura);
CREATE INDEX IF NOT EXISTS compras_migrada_idx ON compras (migrada_de_factura_id);
CREATE INDEX IF NOT EXISTS pagos_compra_compra_idx ON pagos_compra (compra_id);
CREATE UNIQUE INDEX IF NOT EXISTS pagos_compra_migrado_idx ON pagos_compra (migrado_de_pago_id);
CREATE INDEX IF NOT EXISTS migracion_compras_notas_compra_idx ON migracion_compras_notas (compra_id);

-- ---- Purchase <-> invoice links ----
-- A link exists when both sides point to each other, or when only one side points to the other
-- and neither is voided. Both sides must share the same voided state (voiding one side used to
-- unlink the other, so a mixed pair is not the same document anymore). Each purchase and each
-- invoice takes part in at most one link (lowest ids win).
CREATE TEMP TABLE IF NOT EXISTS _enlace_compra_factura (compra_id INTEGER NOT NULL, factura_id INTEGER NOT NULL);
DELETE FROM _enlace_compra_factura;

INSERT INTO _enlace_compra_factura (compra_id, factura_id)
SELECT c.id, MIN(f.id)
FROM compras c
JOIN facturas f
  ON ((c.factura_id = f.id AND f.compra_id = c.id)
      OR ((c.factura_id = f.id OR f.compra_id = c.id) AND c.anulado_en IS NULL AND f.anulado_en IS NULL))
 AND ((c.anulado_en IS NULL) = (f.anulado_en IS NULL))
WHERE c.migrada_de_factura_id IS NULL
GROUP BY c.id;

DELETE FROM _enlace_compra_factura
WHERE rowid NOT IN (SELECT MIN(rowid) FROM _enlace_compra_factura GROUP BY factura_id);

-- Purchase line -> matching invoice line: same tipo and product, falling back to the description.
CREATE TEMP TABLE IF NOT EXISTS _pares_lineas (
  linea_compra_id INTEGER NOT NULL, linea_factura_id INTEGER, compra_id INTEGER NOT NULL, factura_id INTEGER NOT NULL
);
DELETE FROM _pares_lineas;

INSERT INTO _pares_lineas (linea_compra_id, linea_factura_id, compra_id, factura_id)
SELECT lc.id,
  (SELECT fl.id FROM lineas_facturas fl
    WHERE fl.factura_id = e.factura_id
      AND fl.tipo IS lc.tipo
      AND ((lc.producto_id IS NOT NULL AND fl.producto_id = lc.producto_id)
        OR (lc.descripcion IS NOT NULL AND trim(lc.descripcion) <> ''
            AND lower(trim(fl.descripcion)) = lower(trim(lc.descripcion))))
    ORDER BY (lc.producto_id IS NOT NULL AND fl.producto_id = lc.producto_id) DESC, fl.id
    LIMIT 1),
  e.compra_id, e.factura_id
FROM lineas_compras lc
JOIN _enlace_compra_factura e ON e.compra_id = lc.compra_id;

-- ---- 1. Purchase with a linked invoice ----
UPDATE compras SET
  numero_factura = (SELECT f.numero FROM facturas f JOIN _enlace_compra_factura e ON e.factura_id = f.id WHERE e.compra_id = compras.id),
  total_centavos = (SELECT CAST(ROUND(COALESCE(f.total, 0) * 100) AS INTEGER) FROM facturas f JOIN _enlace_compra_factura e ON e.factura_id = f.id WHERE e.compra_id = compras.id),
  proveedor_id = COALESCE(proveedor_id, (SELECT f.proveedor_id FROM facturas f JOIN _enlace_compra_factura e ON e.factura_id = f.id WHERE e.compra_id = compras.id)),
  observacion = COALESCE(observacion, (SELECT f.observacion FROM facturas f JOIN _enlace_compra_factura e ON e.factura_id = f.id WHERE e.compra_id = compras.id)),
  sin_precio = 0
WHERE id IN (SELECT compra_id FROM _enlace_compra_factura) AND total_centavos IS NULL;

UPDATE lineas_compras SET
  costo_unitario_centavos = (
    SELECT CAST(ROUND(fl.costo_unitario * 100) AS INTEGER)
    FROM _pares_lineas p JOIN lineas_facturas fl ON fl.id = p.linea_factura_id
    WHERE p.linea_compra_id = lineas_compras.id AND fl.costo_unitario IS NOT NULL)
WHERE id IN (SELECT linea_compra_id FROM _pares_lineas WHERE linea_factura_id IS NOT NULL)
  AND costo_unitario_centavos IS NULL;

UPDATE lineas_compras SET subtotal_centavos = cantidad * costo_unitario_centavos
WHERE id IN (SELECT linea_compra_id FROM _pares_lineas)
  AND costo_unitario_centavos IS NOT NULL AND subtotal_centavos IS NULL;

-- Notes: quantity differences (the purchase quantity is kept: it is what entered the stock).
INSERT INTO migracion_compras_notas (compra_id, factura_id, nota)
SELECT n.compra_id, n.factura_id, n.nota FROM (
  SELECT p.compra_id, p.factura_id,
    'Factura #' || p.factura_id || ': ' || COALESCE(NULLIF(trim(lc.descripcion), ''), lc.tipo || ' #' || lc.producto_id)
      || ' tiene cantidad ' || lc.cantidad || ' en la compra y ' || fl.cantidad
      || ' en la factura; se conserva la cantidad de la compra' AS nota
  FROM _pares_lineas p
  JOIN lineas_compras lc ON lc.id = p.linea_compra_id
  JOIN lineas_facturas fl ON fl.id = p.linea_factura_id
  WHERE lc.cantidad IS NOT fl.cantidad
) n
WHERE NOT EXISTS (SELECT 1 FROM migracion_compras_notas m WHERE m.compra_id = n.compra_id AND m.nota = n.nota);

-- Notes: purchase lines that the invoice did not price.
INSERT INTO migracion_compras_notas (compra_id, factura_id, nota)
SELECT n.compra_id, n.factura_id, n.nota FROM (
  SELECT p.compra_id, p.factura_id,
    'Factura #' || p.factura_id || ': ' || COALESCE(NULLIF(trim(lc.descripcion), ''), lc.tipo || ' #' || lc.producto_id)
      || ' no aparece en la factura; la línea queda sin precio' AS nota
  FROM _pares_lineas p
  JOIN lineas_compras lc ON lc.id = p.linea_compra_id
  WHERE p.linea_factura_id IS NULL
) n
WHERE NOT EXISTS (SELECT 1 FROM migracion_compras_notas m WHERE m.compra_id = n.compra_id AND m.nota = n.nota);

-- Notes: invoice lines that never entered with the purchase.
INSERT INTO migracion_compras_notas (compra_id, factura_id, nota)
SELECT n.compra_id, n.factura_id, n.nota FROM (
  SELECT e.compra_id, e.factura_id,
    'Factura #' || e.factura_id || ': ' || COALESCE(NULLIF(trim(fl.descripcion), ''), fl.tipo || ' #' || fl.producto_id)
      || ' (cantidad ' || fl.cantidad || ') está facturado pero no ingresó con la compra' AS nota
  FROM lineas_facturas fl
  JOIN _enlace_compra_factura e ON e.factura_id = fl.factura_id
  WHERE fl.id NOT IN (SELECT linea_factura_id FROM _pares_lineas WHERE linea_factura_id IS NOT NULL)
) n
WHERE NOT EXISTS (SELECT 1 FROM migracion_compras_notas m WHERE m.compra_id = n.compra_id AND m.nota = n.nota);

-- Payments of the linked invoices (voiding carried over).
INSERT INTO pagos_compra (compra_id, fecha, monto_centavos, observacion, migrado_de_pago_id, anulado_en, anulado_por, motivo_anulacion)
SELECT e.compra_id, p.fecha, CAST(ROUND(COALESCE(p.monto, 0) * 100) AS INTEGER), p.observacion, p.id,
  p.anulado_en, p.anulado_por, p.motivo_anulacion
FROM pagos_factura p
JOIN _enlace_compra_factura e ON e.factura_id = p.factura_id
WHERE NOT EXISTS (SELECT 1 FROM pagos_compra pc WHERE pc.migrado_de_pago_id = p.id)
ORDER BY p.id;

-- ---- 2. Invoice without purchase: new purchase, no stock movements ----
INSERT INTO compras (fecha, observacion, factura_id, proveedor_id, numero_factura, total_centavos, sin_precio,
  migrada_de_factura_id, anulado_en, anulado_por, motivo_anulacion)
SELECT f.fecha, f.observacion, NULL, f.proveedor_id, f.numero, CAST(ROUND(COALESCE(f.total, 0) * 100) AS INTEGER), 0,
  f.id, f.anulado_en, f.anulado_por, f.motivo_anulacion
FROM facturas f
WHERE f.id NOT IN (SELECT factura_id FROM _enlace_compra_factura)
  AND NOT EXISTS (SELECT 1 FROM compras c WHERE c.migrada_de_factura_id = f.id)
ORDER BY f.id;

INSERT INTO lineas_compras (compra_id, tipo, producto_id, descripcion, cantidad, costo_unitario_centavos, subtotal_centavos)
SELECT c.id, fl.tipo, fl.producto_id, fl.descripcion, fl.cantidad,
  CASE WHEN fl.costo_unitario IS NULL THEN NULL ELSE CAST(ROUND(fl.costo_unitario * 100) AS INTEGER) END,
  CASE WHEN fl.costo_unitario IS NULL THEN NULL ELSE fl.cantidad * CAST(ROUND(fl.costo_unitario * 100) AS INTEGER) END
FROM lineas_facturas fl
JOIN compras c ON c.migrada_de_factura_id = fl.factura_id
WHERE NOT EXISTS (SELECT 1 FROM lineas_compras lc WHERE lc.compra_id = c.id)
ORDER BY fl.id;

INSERT INTO migracion_compras_notas (compra_id, factura_id, nota)
SELECT c.id, c.migrada_de_factura_id, 'Factura #' || c.migrada_de_factura_id || ' sin compra: su stock nunca ingresó'
FROM compras c
WHERE c.migrada_de_factura_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM migracion_compras_notas m WHERE m.compra_id = c.id AND m.factura_id = c.migrada_de_factura_id
                  AND m.nota = 'Factura #' || c.migrada_de_factura_id || ' sin compra: su stock nunca ingresó');

INSERT INTO pagos_compra (compra_id, fecha, monto_centavos, observacion, migrado_de_pago_id, anulado_en, anulado_por, motivo_anulacion)
SELECT c.id, p.fecha, CAST(ROUND(COALESCE(p.monto, 0) * 100) AS INTEGER), p.observacion, p.id,
  p.anulado_en, p.anulado_por, p.motivo_anulacion
FROM pagos_factura p
JOIN compras c ON c.migrada_de_factura_id = p.factura_id
WHERE NOT EXISTS (SELECT 1 FROM pagos_compra pc WHERE pc.migrado_de_pago_id = p.id)
ORDER BY p.id;

-- ---- 3. Purchase that never had an invoice: prices pending ----
UPDATE compras SET sin_precio = 1
WHERE total_centavos IS NULL
  AND migrada_de_factura_id IS NULL
  AND id NOT IN (SELECT compra_id FROM _enlace_compra_factura);

DROP TABLE IF EXISTS _pares_lineas;
DROP TABLE IF EXISTS _enlace_compra_factura;
