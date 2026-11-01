// @ts-check
// HTTP schemas for contracts, their benefits and the cost simulator. The frontend sends whole
// objects on PUT (id and nested empleado/tipoContrato objects included): nested objects are
// reduced to their id. BigDecimal fields keep their exact text (numeric strings accepted,
// "" -> null) so the calculator works on the same digits Jackson would have parsed.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Long ids. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

const NUMERICO = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** Java BigDecimal kept exact: number or numeric text. */
const decimalExacto = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : typeof v === 'string' ? v.trim() : /** @type {number} */ (v)))
    .pipe(z.union([z.number().finite(), z.string().regex(NUMERICO)]).nullable());

/** Nested catalog object: only its id matters (other keys are dropped). */
const referencia = () => z.object({ id: largo() }).nullable().optional();

// ---- Inputs ----

export const ContratoEntrada = z.strictObject({
  id: z.unknown().optional(),
  fechaInicio: texto(30),
  fechaFin: texto(30),
  estado: texto(30),
  empleado: referencia(),
  tipoContrato: referencia(),
  remuneracionMensual: decimalExacto(),
  faseAprendizaje: texto(30),
});

export const ExtraEntrada = z.strictObject({
  id: z.unknown().optional(),
  contratoId: z.unknown().optional(),
  concepto: texto(500),
  tipo: texto(30),
  valor: decimalExacto(),
  fecha: texto(30),
  vigenciaDesde: texto(30),
  vigenciaHasta: texto(30),
  observacion: texto(2000),
});

/** Java SolicitudSimulacionCosto (strict at the top level, like every other input here). */
export const SolicitudSimulacionEntrada = z.strictObject({
  salario: decimalExacto(),
  conceptos: z.array(z.object({
    codigo: texto(50),
    porcentaje: decimalExacto(),
  }).nullable()).max(100).nullable().optional(),
});

export const ExtraParams = z.strictObject({
  id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  extraId: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

// ---- Outputs (Jackson includes nulls) ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();

const EmpleadoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), documento: str(), cargo: str(), telefono: str(),
  correo: str(), direccion: str(), fechaIngreso: str(), hojaVida: str(), fotoUrl: str(), contratado: z.boolean().nullable(),
});

const TipoContratoSalida = z.object({
  id: z.number().int(), nombre: str(), descripcion: str(), activo: z.boolean().nullable(), codigo: str(), categoria: str(),
});

export const ContratoSalida = z.object({
  id: z.number().int(), fechaInicio: str(), fechaFin: str(), estado: str(),
  empleado: EmpleadoSalida.nullable(), tipoContrato: TipoContratoSalida.nullable(),
  remuneracionMensual: num(), faseAprendizaje: str(),
});

export const ContratosPagina = PaginaSalida(ContratoSalida);

const CalculadaSalida = z.object({
  id: z.number().int(), contratoId: num(), concepto: str(), tipo: str(), quienPaga: str(), base: num(),
  porcentaje: num(), valorMensual: num(), valorAnual: num(), obligatoria: z.boolean().nullable(), fechaCalculo: str(),
});

export const ExtraSalida = z.object({
  id: z.number().int(), contratoId: num(), concepto: str(), tipo: str(), valor: num(), fecha: str(),
  vigenciaDesde: str(), vigenciaHasta: str(), observacion: str(),
});

export const PrestacionesContratoSalida = z.object({
  calculadas: z.array(CalculadaSalida), extras: z.array(ExtraSalida), totalEmpleador: num(),
});

/** Java ResultadoSimulacionCosto is @JsonInclude(NON_NULL) (its fields are never null here). */
export const ResultadoSimulacionSalida = z.object({
  salario: z.number(),
  conceptos: z.array(z.object({
    codigo: str(), concepto: str(), porcentaje: num(), valorMensual: num(), quienPaga: str(),
  })),
  totalEmpleador: z.number(),
});

// ---- DTO -> command ----

/** @param {z.infer<typeof ContratoEntrada>} d @returns {import('./dominio.js').ComandoContrato} */
export const aComandoContrato = (d) => ({
  fechaInicio: d.fechaInicio,
  fechaFin: d.fechaFin,
  estado: d.estado,
  empleadoId: d.empleado?.id ?? null,
  tipoContratoId: d.tipoContrato?.id ?? null,
  remuneracionMensual: d.remuneracionMensual,
  faseAprendizaje: d.faseAprendizaje,
});

/** @param {z.infer<typeof ExtraEntrada>} d @returns {import('./dominio.js').ComandoExtra} */
export const aComandoExtra = (d) => ({
  concepto: d.concepto, tipo: d.tipo, valor: d.valor, fecha: d.fecha, vigenciaDesde: d.vigenciaDesde,
  vigenciaHasta: d.vigenciaHasta, observacion: d.observacion,
});

/** @param {z.infer<typeof SolicitudSimulacionEntrada> | undefined} d @returns {import('./dominio.js').SolicitudSimulacion} */
export const aSolicitudSimulacion = (d) => (d == null ? null : {
  salario: d.salario,
  conceptos: d.conceptos == null ? null : d.conceptos.map((c) => (c == null ? null : { codigo: c.codigo, porcentaje: c.porcentaje })),
});
