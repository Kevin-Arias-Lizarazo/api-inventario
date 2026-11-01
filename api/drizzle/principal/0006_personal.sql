-- Personnel: benefit catalogs, contracts (+ calculated snapshot and extras), minutas and
-- PPE/clothing deliveries exactly as Hibernate created them (ddl-auto: update).
-- IF NOT EXISTS keeps this idempotent over an existing production database. No REFERENCES:
-- integrity is checked by the application with the Java messages.
-- Hibernate types: Integer/Long -> INTEGER, boolean/Boolean -> INTEGER (0/1), BigDecimal -> NUMERIC.
-- The catalog seed replicates Java InicializadorCatalogosPrestaciones (insert-if-absent,
-- in-place rename of legacy contract types, COALESCE backfills, PRACTICAS_LABORALES soft-drop,
-- OPS matrix rows with aplica = 0).

CREATE TABLE IF NOT EXISTS tipos_contrato (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  activo INTEGER NOT NULL,
  codigo TEXT,
  categoria TEXT
);

CREATE TABLE IF NOT EXISTS prestaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  tipo TEXT,
  obligatoria INTEGER NOT NULL,
  activo INTEGER NOT NULL,
  codigo TEXT,
  categoria TEXT,
  quien_paga TEXT,
  porcentaje NUMERIC,
  valor_base NUMERIC
);

CREATE TABLE IF NOT EXISTS tipo_contrato_prestacion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo_contrato_id INTEGER,
  prestacion_id INTEGER,
  aplica INTEGER,
  obligatoria INTEGER,
  porcentaje_override NUMERIC
);

CREATE TABLE IF NOT EXISTS parametros_legales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  anio INTEGER NOT NULL UNIQUE,
  smlmv NUMERIC,
  auxilio_transporte NUMERIC,
  porcentaje_salud NUMERIC,
  porcentaje_pension NUMERIC,
  porcentaje_arl NUMERIC,
  porcentaje_caja NUMERIC,
  porcentaje_sena NUMERIC,
  porcentaje_icbf NUMERIC,
  umbral_auxilio_transporte_smmlv NUMERIC,
  exencion_parafiscales_trabajadores INTEGER
);

CREATE TABLE IF NOT EXISTS contratos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha_inicio TEXT,
  fecha_fin TEXT,
  estado TEXT,
  empleado_id INTEGER,
  tipo_contrato_id INTEGER,
  remuneracion_mensual NUMERIC,
  fase_aprendizaje TEXT
);

CREATE TABLE IF NOT EXISTS contrato_prestacion_calculada (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contrato_id INTEGER NOT NULL,
  concepto TEXT,
  tipo TEXT,
  quien_paga TEXT,
  base NUMERIC,
  porcentaje NUMERIC,
  valor_mensual NUMERIC,
  valor_anual NUMERIC,
  obligatoria INTEGER,
  fecha_calculo TEXT
);

CREATE TABLE IF NOT EXISTS contrato_prestacion_extra (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contrato_id INTEGER NOT NULL,
  concepto TEXT,
  tipo TEXT,
  valor NUMERIC,
  fecha TEXT,
  vigencia_desde TEXT,
  vigencia_hasta TEXT,
  observacion TEXT
);

CREATE TABLE IF NOT EXISTS minutas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hora TEXT,
  fecha TEXT,
  empleado_id INTEGER,
  proyecto_id INTEGER
);

CREATE TABLE IF NOT EXISTS entregas_epp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  observacion TEXT,
  foto_url TEXT,
  firma_url TEXT,
  fecha_vencimiento TEXT,
  empleado_id INTEGER,
  epp_id INTEGER
);

CREATE TABLE IF NOT EXISTS entregas_ropa (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT,
  foto_url TEXT,
  firma_url TEXT,
  observacion TEXT,
  empleado_id INTEGER
);

-- C4: business documents are voided instead of deleted.
ALTER TABLE contratos ADD COLUMN anulado_en TEXT;
ALTER TABLE contratos ADD COLUMN anulado_por TEXT;
ALTER TABLE contratos ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE contrato_prestacion_extra ADD COLUMN anulado_en TEXT;
ALTER TABLE contrato_prestacion_extra ADD COLUMN anulado_por TEXT;
ALTER TABLE contrato_prestacion_extra ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE minutas ADD COLUMN anulado_en TEXT;
ALTER TABLE minutas ADD COLUMN anulado_por TEXT;
ALTER TABLE minutas ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE entregas_epp ADD COLUMN anulado_en TEXT;
ALTER TABLE entregas_epp ADD COLUMN anulado_por TEXT;
ALTER TABLE entregas_epp ADD COLUMN motivo_anulacion TEXT;

ALTER TABLE entregas_ropa ADD COLUMN anulado_en TEXT;
ALTER TABLE entregas_ropa ADD COLUMN anulado_por TEXT;
ALTER TABLE entregas_ropa ADD COLUMN motivo_anulacion TEXT;

-- Indexes for /paginado filters, joins and cross-module lookups.
CREATE INDEX IF NOT EXISTS tipos_contrato_codigo_idx ON tipos_contrato (codigo);
CREATE INDEX IF NOT EXISTS prestaciones_tipo_idx ON prestaciones (tipo);
CREATE INDEX IF NOT EXISTS prestaciones_codigo_idx ON prestaciones (codigo);
CREATE INDEX IF NOT EXISTS tipo_contrato_prestacion_tipo_idx ON tipo_contrato_prestacion (tipo_contrato_id);
CREATE INDEX IF NOT EXISTS tipo_contrato_prestacion_prestacion_idx ON tipo_contrato_prestacion (prestacion_id);
CREATE INDEX IF NOT EXISTS contratos_empleado_idx ON contratos (empleado_id);
CREATE INDEX IF NOT EXISTS contratos_tipo_contrato_idx ON contratos (tipo_contrato_id);
CREATE INDEX IF NOT EXISTS contratos_estado_idx ON contratos (estado);
CREATE INDEX IF NOT EXISTS contrato_prestacion_calculada_contrato_idx ON contrato_prestacion_calculada (contrato_id);
CREATE INDEX IF NOT EXISTS contrato_prestacion_extra_contrato_idx ON contrato_prestacion_extra (contrato_id);
CREATE INDEX IF NOT EXISTS minutas_empleado_idx ON minutas (empleado_id);
CREATE INDEX IF NOT EXISTS minutas_proyecto_idx ON minutas (proyecto_id);
CREATE INDEX IF NOT EXISTS minutas_fecha_idx ON minutas (fecha);
CREATE INDEX IF NOT EXISTS entregas_epp_empleado_idx ON entregas_epp (empleado_id);
CREATE INDEX IF NOT EXISTS entregas_epp_epp_idx ON entregas_epp (epp_id);
CREATE INDEX IF NOT EXISTS entregas_epp_fecha_idx ON entregas_epp (fecha);
CREATE INDEX IF NOT EXISTS entregas_ropa_empleado_idx ON entregas_ropa (empleado_id);
CREATE INDEX IF NOT EXISTS entregas_ropa_fecha_idx ON entregas_ropa (fecha);

-- ---------------------------------------------------------------------------------------------
-- Catalog seed (Java InicializadorCatalogosPrestaciones). Seed data lives in TEMP tables that
-- are dropped at the end of this migration.
-- ---------------------------------------------------------------------------------------------

CREATE TEMP TABLE semilla_tipos (
  orden INTEGER, nombre TEXT, descripcion TEXT, codigo TEXT, categoria TEXT, nombre_legacy TEXT
);
INSERT INTO semilla_tipos VALUES
  (1, 'LABORAL_INDEFINIDO', 'Contrato laboral a término indefinido', 'LABORAL_INDEFINIDO', 'LABORAL', 'TERMINO_INDEFINIDO'),
  (2, 'LABORAL_FIJO', 'Contrato laboral a término fijo', 'LABORAL_FIJO', 'LABORAL', 'TERMINO_FIJO'),
  (3, 'LABORAL_OBRA', 'Contrato por obra o labor determinada', 'LABORAL_OBRA', 'LABORAL', 'OBRA_LABOR'),
  (4, 'LABORAL_OCASIONAL', 'Contrato ocasional de corta duración', 'LABORAL_OCASIONAL', 'LABORAL', NULL),
  (5, 'PRESTACION_SERVICIOS', 'Contrato de prestación de servicios', 'PRESTACION_SERVICIOS', 'PRESTACION_SERVICIOS', NULL),
  (6, 'APRENDIZAJE', 'Contrato de aprendizaje (SENA)', 'APRENDIZAJE', 'APRENDIZAJE', NULL);

-- Existing active row per seed, in Java lookup order: by codigo, then by the pre-PR1 legacy
-- nombre, then by the ROADMAP nombre (first row by id wins, like putIfAbsent over listar()).
CREATE TEMP TABLE semilla_tipos_existentes AS
  SELECT s.orden AS orden, COALESCE(
    (SELECT t.id FROM tipos_contrato t
      WHERE t.activo = 1 AND t.codigo IS NOT NULL AND trim(t.codigo) <> '' AND t.codigo = s.codigo
      ORDER BY t.id LIMIT 1),
    (SELECT t.id FROM tipos_contrato t
      WHERE t.activo = 1 AND s.nombre_legacy IS NOT NULL AND t.nombre = s.nombre_legacy
      ORDER BY t.id LIMIT 1),
    (SELECT t.id FROM tipos_contrato t WHERE t.activo = 1 AND t.nombre = s.nombre ORDER BY t.id LIMIT 1)
  ) AS id
  FROM semilla_tipos s;

-- D4/R4 in-place rename: same id, ROADMAP nombre and descripcion; fill only blank codigo/categoria.
UPDATE tipos_contrato SET
  nombre = (SELECT s.nombre FROM semilla_tipos s JOIN semilla_tipos_existentes e ON e.orden = s.orden WHERE e.id = tipos_contrato.id),
  descripcion = (SELECT s.descripcion FROM semilla_tipos s JOIN semilla_tipos_existentes e ON e.orden = s.orden WHERE e.id = tipos_contrato.id),
  codigo = CASE WHEN codigo IS NULL OR trim(codigo) = ''
    THEN (SELECT s.codigo FROM semilla_tipos s JOIN semilla_tipos_existentes e ON e.orden = s.orden WHERE e.id = tipos_contrato.id)
    ELSE codigo END,
  categoria = CASE WHEN categoria IS NULL OR trim(categoria) = ''
    THEN (SELECT s.categoria FROM semilla_tipos s JOIN semilla_tipos_existentes e ON e.orden = s.orden WHERE e.id = tipos_contrato.id)
    ELSE categoria END
WHERE id IN (SELECT id FROM semilla_tipos_existentes WHERE id IS NOT NULL);

INSERT INTO tipos_contrato (nombre, descripcion, activo, codigo, categoria)
  SELECT s.nombre, s.descripcion, 1, s.codigo, s.categoria
    FROM semilla_tipos s JOIN semilla_tipos_existentes e ON e.orden = s.orden
   WHERE e.id IS NULL AND NOT EXISTS (SELECT 1 FROM tipos_contrato t WHERE t.nombre = s.nombre)
   ORDER BY s.orden;

-- D5: PRACTICAS_LABORALES is no longer seeded and is deactivated (row and matrix rows kept).
UPDATE tipos_contrato SET activo = 0
 WHERE (codigo = 'PRACTICAS_LABORALES' OR nombre = 'PRACTICAS_LABORALES') AND activo = 1;

CREATE TEMP TABLE semilla_prestaciones (
  orden INTEGER, nombre TEXT, tipo TEXT, codigo TEXT, categoria TEXT, quien_paga TEXT,
  porcentaje NUMERIC, valor_base NUMERIC
);
INSERT INTO semilla_prestaciones VALUES
  (1, 'Salud', 'LABORAL', 'SALUD', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (2, 'Pensión', 'LABORAL', 'PENSION', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (3, 'ARL', 'LABORAL', 'ARL', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (4, 'Caja de Compensación', 'LABORAL', 'CAJA_COMPENSACION', 'PARAFISCAL', 'EMPLEADOR', NULL, NULL),
  (5, 'SENA', 'LABORAL', 'SENA', 'PARAFISCAL', 'EMPLEADOR', NULL, NULL),
  (6, 'ICBF', 'LABORAL', 'ICBF', 'PARAFISCAL', 'EMPLEADOR', NULL, NULL),
  (7, 'Dotación', 'LABORAL', 'DOTACION', 'PRESTACION', 'EMPLEADOR', NULL, 90000),
  (8, 'Auxilio de Transporte', 'LABORAL', 'AUXILIO_TRANSPORTE', 'PRESTACION', 'EMPLEADOR', NULL, NULL),
  (9, 'Prima de Servicios', 'LABORAL', 'PRIMA_SERVICIOS', 'PRESTACION', 'EMPLEADOR', 8.33, NULL),
  (10, 'Cesantías', 'LABORAL', 'CESANTIAS', 'PRESTACION', 'EMPLEADOR', 8.33, NULL),
  (11, 'Intereses sobre Cesantías', 'LABORAL', 'INTERESES_CESANTIAS', 'PRESTACION', 'EMPLEADOR', 1, NULL),
  (12, 'Vacaciones', 'LABORAL', 'VACACIONES', 'PRESTACION', 'EMPLEADOR', 4.17, NULL),
  (13, 'Salud (P.S.)', 'PRESTACION_SERVICIOS', 'SALUD_PS', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (14, 'Pensión (P.S.)', 'PRESTACION_SERVICIOS', 'PENSION_PS', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (15, 'ARL (P.S.)', 'PRESTACION_SERVICIOS', 'ARL_PS', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (16, 'Salud (Aprendizaje)', 'APRENDIZAJE', 'SALUD_APRENDIZAJE', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL),
  (17, 'ARL (Aprendizaje)', 'APRENDIZAJE', 'ARL_APRENDIZAJE', 'SEGURIDAD_SOCIAL', 'EMPLEADOR', NULL, NULL);

-- PR1 backfill on existing rows: fill only the nullable new columns, never overwrite.
UPDATE prestaciones SET
  codigo = COALESCE(codigo, (SELECT s.codigo FROM semilla_prestaciones s WHERE s.nombre = prestaciones.nombre)),
  categoria = COALESCE(categoria, (SELECT s.categoria FROM semilla_prestaciones s WHERE s.nombre = prestaciones.nombre)),
  quien_paga = COALESCE(quien_paga, (SELECT s.quien_paga FROM semilla_prestaciones s WHERE s.nombre = prestaciones.nombre)),
  porcentaje = COALESCE(porcentaje, (SELECT s.porcentaje FROM semilla_prestaciones s WHERE s.nombre = prestaciones.nombre)),
  valor_base = COALESCE(valor_base, (SELECT s.valor_base FROM semilla_prestaciones s WHERE s.nombre = prestaciones.nombre))
WHERE nombre IN (SELECT nombre FROM semilla_prestaciones);

INSERT INTO prestaciones (nombre, tipo, obligatoria, activo, codigo, categoria, quien_paga, porcentaje, valor_base)
  SELECT s.nombre, s.tipo, 1, 1, s.codigo, s.categoria, s.quien_paga, s.porcentaje, s.valor_base
    FROM semilla_prestaciones s
   WHERE NOT EXISTS (SELECT 1 FROM prestaciones p WHERE p.nombre = s.nombre)
   ORDER BY s.orden;

CREATE TEMP TABLE semilla_matriz (orden INTEGER, tipo TEXT, prestacion TEXT, aplica INTEGER);
INSERT INTO semilla_matriz (orden, tipo, prestacion, aplica)
  SELECT t.orden * 100 + p.orden, t.tipo, p.prestacion, 1
    FROM (SELECT 1 AS orden, 'LABORAL_INDEFINIDO' AS tipo UNION ALL SELECT 2, 'LABORAL_FIJO'
          UNION ALL SELECT 3, 'LABORAL_OBRA' UNION ALL SELECT 4, 'LABORAL_OCASIONAL') t
    CROSS JOIN (SELECT 1 AS orden, 'Salud' AS prestacion UNION ALL SELECT 2, 'Pensión' UNION ALL SELECT 3, 'ARL'
          UNION ALL SELECT 4, 'Caja de Compensación' UNION ALL SELECT 5, 'SENA' UNION ALL SELECT 6, 'ICBF'
          UNION ALL SELECT 7, 'Dotación' UNION ALL SELECT 8, 'Auxilio de Transporte'
          UNION ALL SELECT 9, 'Prima de Servicios' UNION ALL SELECT 10, 'Cesantías'
          UNION ALL SELECT 11, 'Intereses sobre Cesantías' UNION ALL SELECT 12, 'Vacaciones') p;
-- D9: OPS rows are seeded aplica = 0; D5: APRENDIZAJE gets salud + ARL.
INSERT INTO semilla_matriz (orden, tipo, prestacion, aplica) VALUES
  (501, 'PRESTACION_SERVICIOS', 'Salud (P.S.)', 0),
  (502, 'PRESTACION_SERVICIOS', 'Pensión (P.S.)', 0),
  (503, 'PRESTACION_SERVICIOS', 'ARL (P.S.)', 0),
  (601, 'APRENDIZAJE', 'Salud (Aprendizaje)', 1),
  (602, 'APRENDIZAJE', 'ARL (Aprendizaje)', 1);

INSERT INTO tipo_contrato_prestacion (tipo_contrato_id, prestacion_id, aplica, obligatoria, porcentaje_override)
  SELECT t.id, p.id, m.aplica, 1, NULL
    FROM semilla_matriz m
    JOIN tipos_contrato t ON t.nombre = m.tipo
    JOIN prestaciones p ON p.nombre = m.prestacion
   WHERE NOT EXISTS (
     SELECT 1 FROM tipo_contrato_prestacion x WHERE x.tipo_contrato_id = t.id AND x.prestacion_id = p.id)
   ORDER BY m.orden;

-- PR1 backfill for legacy matrix rows: null means "applies by default" (D1).
UPDATE tipo_contrato_prestacion SET aplica = 1, obligatoria = 1 WHERE aplica IS NULL;

-- D9 alignment: OPS rows always end with aplica = 0 (Java reaches this state on its next start).
UPDATE tipo_contrato_prestacion SET aplica = 0
 WHERE tipo_contrato_id = (SELECT id FROM tipos_contrato WHERE nombre = 'PRESTACION_SERVICIOS')
   AND aplica = 1
   AND prestacion_id IN (SELECT id FROM prestaciones WHERE codigo IN ('SALUD_PS', 'PENSION_PS', 'ARL_PS'));

-- 2026 legal parameters: insert when missing, otherwise fill only the null new columns.
UPDATE parametros_legales SET
  umbral_auxilio_transporte_smmlv = COALESCE(umbral_auxilio_transporte_smmlv, 2),
  exencion_parafiscales_trabajadores = COALESCE(exencion_parafiscales_trabajadores, 0)
WHERE anio = 2026;

INSERT INTO parametros_legales (anio, smlmv, auxilio_transporte, porcentaje_salud, porcentaje_pension,
    porcentaje_arl, porcentaje_caja, porcentaje_sena, porcentaje_icbf, umbral_auxilio_transporte_smmlv,
    exencion_parafiscales_trabajadores)
  SELECT 2026, 1520000, 200000, 8.5, 12, 0.522, 4, 2, 3, 2, 0
   WHERE NOT EXISTS (SELECT 1 FROM parametros_legales WHERE anio = 2026);

DROP TABLE semilla_matriz;
DROP TABLE semilla_prestaciones;
DROP TABLE semilla_tipos_existentes;
DROP TABLE semilla_tipos;
