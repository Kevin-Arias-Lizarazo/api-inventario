// @ts-check
// Personnel tables: employees, contracts (with their calculated benefit snapshot and manual
// extras), benefit catalogs (tipos de contrato, prestaciones, matrix, legal parameters),
// attendance records (minutas) and PPE/clothing deliveries. Column names match Hibernate
// (snake_case; @ManyToOne x -> x_id). Contracts, extras, minutas and deliveries carry the C4
// void columns (anulado_en, anulado_por, motivo_anulacion).
// Hibernate types: Integer/Long -> INTEGER, boolean/Boolean -> INTEGER (0/1),
// BigDecimal -> NUMERIC (read as JS number; calculations use the Decimal port).
// Money is INTEGER cents (*_centavos, migration 0009); percentages stay NUMERIC.
import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, real, index } from 'drizzle-orm/sqlite-core';

/** C4 void columns; a fresh builder set per table. */
const anulacion = () => ({
  anuladoEn: text('anulado_en'),
  anuladoPor: text('anulado_por'),
  motivoAnulacion: text('motivo_anulacion'),
});

export const empleados = sqliteTable(
  'empleados',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    codigo: text('codigo'),
    nombre: text('nombre'),
    documento: text('documento'),
    cargo: text('cargo'),
    telefono: text('telefono'),
    correo: text('correo'),
    direccion: text('direccion'),
    fechaIngreso: text('fecha_ingreso'),
    hojaVida: text('hoja_vida'),
    fotoUrl: text('foto_url'),
  },
  (t) => [
    index('empleados_nombre_idx').on(t.nombre),
    // Case-insensitive name check (migration 0010).
    index('empleados_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('empleados_cargo_idx').on(t.cargo),
    index('empleados_codigo_idx').on(t.codigo),
  ],
);

// ---- Benefit catalogs (physically deleted as in Java; tipos are soft-dropped by `activo`) ----

export const tiposContrato = sqliteTable(
  'tipos_contrato',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre').notNull().unique(),
    descripcion: text('descripcion'),
    activo: integer('activo', { mode: 'boolean' }).notNull(),
    codigo: text('codigo'),
    categoria: text('categoria'),
  },
  (t) => [
    index('tipos_contrato_codigo_idx').on(t.codigo),
  ],
);

export const prestaciones = sqliteTable(
  'prestaciones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre').notNull().unique(),
    tipo: text('tipo'),
    obligatoria: integer('obligatoria', { mode: 'boolean' }).notNull(),
    activo: integer('activo', { mode: 'boolean' }).notNull(),
    codigo: text('codigo'),
    categoria: text('categoria'),
    quienPaga: text('quien_paga'),
    porcentaje: real('porcentaje'),
    valorBaseCentavos: integer('valor_base_centavos'),
  },
  (t) => [
    index('prestaciones_tipo_idx').on(t.tipo),
    index('prestaciones_codigo_idx').on(t.codigo),
  ],
);

export const tipoContratoPrestacion = sqliteTable(
  'tipo_contrato_prestacion',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipoContratoId: integer('tipo_contrato_id'),
    prestacionId: integer('prestacion_id'),
    aplica: integer('aplica', { mode: 'boolean' }),
    obligatoria: integer('obligatoria', { mode: 'boolean' }),
    porcentajeOverride: real('porcentaje_override'),
  },
  (t) => [
    index('tipo_contrato_prestacion_tipo_idx').on(t.tipoContratoId),
    index('tipo_contrato_prestacion_prestacion_idx').on(t.prestacionId),
  ],
);

export const parametrosLegales = sqliteTable('parametros_legales', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  anio: integer('anio').notNull().unique(),
  smlmvCentavos: integer('smlmv_centavos'),
  auxilioTransporteCentavos: integer('auxilio_transporte_centavos'),
  porcentajeSalud: real('porcentaje_salud'),
  porcentajePension: real('porcentaje_pension'),
  porcentajeArl: real('porcentaje_arl'),
  porcentajeCaja: real('porcentaje_caja'),
  porcentajeSena: real('porcentaje_sena'),
  porcentajeIcbf: real('porcentaje_icbf'),
  umbralAuxilioTransporteSmmlv: real('umbral_auxilio_transporte_smmlv'),
  exencionParafiscalesTrabajadores: integer('exencion_parafiscales_trabajadores', { mode: 'boolean' }),
});

// ---- Contracts ----

export const contratos = sqliteTable(
  'contratos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fechaInicio: text('fecha_inicio'),
    fechaFin: text('fecha_fin'),
    estado: text('estado'),
    empleadoId: integer('empleado_id'),
    tipoContratoId: integer('tipo_contrato_id'),
    remuneracionMensualCentavos: integer('remuneracion_mensual_centavos'),
    faseAprendizaje: text('fase_aprendizaje'),
    ...anulacion(),
  },
  (t) => [
    index('contratos_empleado_idx').on(t.empleadoId),
    index('contratos_tipo_contrato_idx').on(t.tipoContratoId),
    index('contratos_estado_idx').on(t.estado),
  ],
);

/** Immutable snapshot (Java design): replaced as a whole on every recalculation. */
export const contratoPrestacionCalculada = sqliteTable(
  'contrato_prestacion_calculada',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    contratoId: integer('contrato_id').notNull(),
    concepto: text('concepto'),
    tipo: text('tipo'),
    quienPaga: text('quien_paga'),
    baseCentavos: integer('base_centavos'),
    porcentaje: real('porcentaje'),
    valorMensualCentavos: integer('valor_mensual_centavos'),
    valorAnualCentavos: integer('valor_anual_centavos'),
    obligatoria: integer('obligatoria', { mode: 'boolean' }),
    fechaCalculo: text('fecha_calculo'),
  },
  (t) => [
    index('contrato_prestacion_calculada_contrato_idx').on(t.contratoId),
  ],
);

export const contratoPrestacionExtra = sqliteTable(
  'contrato_prestacion_extra',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    contratoId: integer('contrato_id').notNull(),
    concepto: text('concepto'),
    tipo: text('tipo'),
    valorCentavos: integer('valor_centavos'),
    fecha: text('fecha'),
    vigenciaDesde: text('vigencia_desde'),
    vigenciaHasta: text('vigencia_hasta'),
    observacion: text('observacion'),
    ...anulacion(),
  },
  (t) => [
    index('contrato_prestacion_extra_contrato_idx').on(t.contratoId),
  ],
);

// ---- Attendance and deliveries ----

export const minutas = sqliteTable(
  'minutas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    hora: text('hora'),
    fecha: text('fecha'),
    empleadoId: integer('empleado_id'),
    proyectoId: integer('proyecto_id'),
    ...anulacion(),
  },
  (t) => [
    index('minutas_empleado_idx').on(t.empleadoId),
    index('minutas_proyecto_idx').on(t.proyectoId),
    index('minutas_fecha_idx').on(t.fecha),
  ],
);

export const entregasEpp = sqliteTable(
  'entregas_epp',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fecha: text('fecha'),
    observacion: text('observacion'),
    fotoUrl: text('foto_url'),
    firmaUrl: text('firma_url'),
    fechaVencimiento: text('fecha_vencimiento'),
    empleadoId: integer('empleado_id'),
    eppId: integer('epp_id'),
    ...anulacion(),
  },
  (t) => [
    index('entregas_epp_empleado_idx').on(t.empleadoId),
    index('entregas_epp_epp_idx').on(t.eppId),
    index('entregas_epp_fecha_idx').on(t.fecha),
  ],
);

export const entregasRopa = sqliteTable(
  'entregas_ropa',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fecha: text('fecha'),
    fotoUrl: text('foto_url'),
    firmaUrl: text('firma_url'),
    observacion: text('observacion'),
    empleadoId: integer('empleado_id'),
    ...anulacion(),
  },
  (t) => [
    index('entregas_ropa_empleado_idx').on(t.empleadoId),
    index('entregas_ropa_fecha_idx').on(t.fecha),
  ],
);
