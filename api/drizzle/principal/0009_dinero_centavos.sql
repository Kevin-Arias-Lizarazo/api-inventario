-- Every money column becomes INTEGER cents (*_centavos) and the old REAL/NUMERIC pesos column is
-- dropped. Conversion: CAST(ROUND(x * 100) AS INTEGER) (SQLite ROUND is half away from zero; the
-- existing values already have at most 2 decimals). NULL stays NULL.
-- None of these columns is indexed, referenced by a foreign key, a trigger or a view, so a plain
-- ADD COLUMN / UPDATE / DROP COLUMN is enough (no table rebuild; FKs, indexes and triggers stay).
-- Legacy facturas / lineas_facturas / pagos_factura are left untouched (read only by 0007).
-- 0008 seeded costos_*.costo_base_centavos from ultimo_costo before this file runs, so fresh
-- databases replaying 0000..0009 end up with the same values as upgraded ones.

-- Inventory catalogs: last purchase cost.
ALTER TABLE herramientas ADD COLUMN ultimo_costo_centavos INTEGER;
UPDATE herramientas SET ultimo_costo_centavos = CAST(ROUND(ultimo_costo * 100) AS INTEGER) WHERE ultimo_costo IS NOT NULL;
ALTER TABLE herramientas DROP COLUMN ultimo_costo;

ALTER TABLE materiales ADD COLUMN ultimo_costo_centavos INTEGER;
UPDATE materiales SET ultimo_costo_centavos = CAST(ROUND(ultimo_costo * 100) AS INTEGER) WHERE ultimo_costo IS NOT NULL;
ALTER TABLE materiales DROP COLUMN ultimo_costo;

ALTER TABLE consumibles ADD COLUMN ultimo_costo_centavos INTEGER;
UPDATE consumibles SET ultimo_costo_centavos = CAST(ROUND(ultimo_costo * 100) AS INTEGER) WHERE ultimo_costo IS NOT NULL;
ALTER TABLE consumibles DROP COLUMN ultimo_costo;

ALTER TABLE epp ADD COLUMN ultimo_costo_centavos INTEGER;
UPDATE epp SET ultimo_costo_centavos = CAST(ROUND(ultimo_costo * 100) AS INTEGER) WHERE ultimo_costo IS NOT NULL;
ALTER TABLE epp DROP COLUMN ultimo_costo;

-- Purchase orders.
ALTER TABLE ordenes_compra ADD COLUMN total_centavos INTEGER;
UPDATE ordenes_compra SET total_centavos = CAST(ROUND(total * 100) AS INTEGER) WHERE total IS NOT NULL;
ALTER TABLE ordenes_compra DROP COLUMN total;

ALTER TABLE lineas_ordenes_compra ADD COLUMN costo_unitario_centavos INTEGER;
ALTER TABLE lineas_ordenes_compra ADD COLUMN subtotal_centavos INTEGER;
UPDATE lineas_ordenes_compra SET
  costo_unitario_centavos = CASE WHEN costo_unitario IS NULL THEN NULL ELSE CAST(ROUND(costo_unitario * 100) AS INTEGER) END,
  subtotal_centavos = CASE WHEN subtotal IS NULL THEN NULL ELSE CAST(ROUND(subtotal * 100) AS INTEGER) END;
ALTER TABLE lineas_ordenes_compra DROP COLUMN costo_unitario;
ALTER TABLE lineas_ordenes_compra DROP COLUMN subtotal;

-- Contracts and their benefit snapshots.
ALTER TABLE contratos ADD COLUMN remuneracion_mensual_centavos INTEGER;
UPDATE contratos SET remuneracion_mensual_centavos = CAST(ROUND(remuneracion_mensual * 100) AS INTEGER) WHERE remuneracion_mensual IS NOT NULL;
ALTER TABLE contratos DROP COLUMN remuneracion_mensual;

ALTER TABLE contrato_prestacion_calculada ADD COLUMN base_centavos INTEGER;
ALTER TABLE contrato_prestacion_calculada ADD COLUMN valor_mensual_centavos INTEGER;
ALTER TABLE contrato_prestacion_calculada ADD COLUMN valor_anual_centavos INTEGER;
UPDATE contrato_prestacion_calculada SET
  base_centavos = CASE WHEN base IS NULL THEN NULL ELSE CAST(ROUND(base * 100) AS INTEGER) END,
  valor_mensual_centavos = CASE WHEN valor_mensual IS NULL THEN NULL ELSE CAST(ROUND(valor_mensual * 100) AS INTEGER) END,
  valor_anual_centavos = CASE WHEN valor_anual IS NULL THEN NULL ELSE CAST(ROUND(valor_anual * 100) AS INTEGER) END;
ALTER TABLE contrato_prestacion_calculada DROP COLUMN base;
ALTER TABLE contrato_prestacion_calculada DROP COLUMN valor_mensual;
ALTER TABLE contrato_prestacion_calculada DROP COLUMN valor_anual;

ALTER TABLE contrato_prestacion_extra ADD COLUMN valor_centavos INTEGER;
UPDATE contrato_prestacion_extra SET valor_centavos = CAST(ROUND(valor * 100) AS INTEGER) WHERE valor IS NOT NULL;
ALTER TABLE contrato_prestacion_extra DROP COLUMN valor;

-- Benefit catalog and legal parameters.
ALTER TABLE prestaciones ADD COLUMN valor_base_centavos INTEGER;
UPDATE prestaciones SET valor_base_centavos = CAST(ROUND(valor_base * 100) AS INTEGER) WHERE valor_base IS NOT NULL;
ALTER TABLE prestaciones DROP COLUMN valor_base;

ALTER TABLE parametros_legales ADD COLUMN smlmv_centavos INTEGER;
ALTER TABLE parametros_legales ADD COLUMN auxilio_transporte_centavos INTEGER;
UPDATE parametros_legales SET
  smlmv_centavos = CASE WHEN smlmv IS NULL THEN NULL ELSE CAST(ROUND(smlmv * 100) AS INTEGER) END,
  auxilio_transporte_centavos = CASE WHEN auxilio_transporte IS NULL THEN NULL ELSE CAST(ROUND(auxilio_transporte * 100) AS INTEGER) END;
ALTER TABLE parametros_legales DROP COLUMN smlmv;
ALTER TABLE parametros_legales DROP COLUMN auxilio_transporte;
