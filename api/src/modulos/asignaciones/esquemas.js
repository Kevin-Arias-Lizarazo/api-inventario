// @ts-check
// HTTP schemas for assignments and scans. The frontend sends whole objects on PUT (id and the
// nested catalog objects included): nested objects are reduced to their id. Numbers follow
// Jackson's lenient coercion (numeric strings accepted, "" -> null, decimals truncated for
// Integer fields). BigDecimal quantities of scan lots keep their exact text.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Integer: number or numeric string; decimals truncated; "" -> null. */
const entero = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(-2147483648).max(2147483647).nullable());

/** Java Long ids. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

/** Java BigDecimal read as a JS number (assignment quantities). */
const decimal = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Number(v)))
    .pipe(z.number().nullable());

const NUMERICO = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** Java BigDecimal kept exact (scan lots, express increment): number or numeric text. */
const decimalExacto = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : typeof v === 'string' ? v.trim() : /** @type {number} */ (v)))
    .pipe(z.union([z.number(), z.string().regex(NUMERICO)]).nullable());

/** Nested catalog object: only its id matters (other keys are dropped). */
const referencia = () => z.object({ id: largo() }).nullable().optional();

// ---- Assignment inputs ----

export const AsignacionHerramientaEntrada = z.strictObject({
  id: z.unknown().optional(),
  lugar: texto(500),
  fecha: texto(30),
  devuelta: z.boolean().nullable().optional(),
  fechaDevolucion: texto(30),
  cantidad: entero(),
  empleado: referencia(),
  herramienta: referencia(),
});

export const AsignacionMaterialEntrada = z.strictObject({
  id: z.unknown().optional(),
  cantidad: entero(),
  fecha: texto(30),
  observacion: texto(2000),
  material: referencia(),
  proyecto: referencia(),
  movimientoId: z.unknown().optional(),
});

export const AsignacionConsumibleEntrada = z.strictObject({
  id: z.unknown().optional(),
  cantidad: decimal(),
  fecha: texto(30),
  observacion: texto(2000),
  consumible: referencia(),
  proyecto: referencia(),
});

// ---- Scan inputs ----

const ItemEscaneoEntrada = z.strictObject({ codigo: texto(50), cantidad: entero() });

export const BloquesEntrada = z.array(z.strictObject({
  operacion: texto(10),
  destinoCodigo: texto(50),
  items: z.array(ItemEscaneoEntrada).max(1000).nullable().optional(),
})).max(500).nullable();

const ItemLoteEntrada = z.strictObject({
  codigo: texto(50),
  cantidad: decimalExacto(),
  asignaciones: z.array(z.strictObject({ id: largo(), cantidad: decimalExacto() })).max(1000).nullable().optional(),
});

export const LotesEntrada = z.array(z.strictObject({
  tipo: z.enum(['ASIGNACION', 'DEVOLUCION']).nullable().optional(),
  destinoCodigo: texto(50),
  items: z.array(ItemLoteEntrada).max(1000).nullable().optional(),
})).max(500).nullable();

/** `tipo` is not part of the Java DTO (inferred from the code prefix); accepted and ignored. */
export const IncrementoEntrada = z.strictObject({
  tipo: z.unknown().optional(),
  codigo: texto(50),
  cantidad: decimalExacto(),
});

export const CreacionExpressEntrada = z.strictObject({
  tipo: z.enum(['HERRAMIENTA', 'CONSUMIBLE']).nullable().optional(),
  codigo: texto(50),
  nombre: texto(200),
  marca: texto(200),
  unidad: texto(50),
  cantidadTotal: entero(),
});

// ---- Outputs (Jackson includes nulls) ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();

const EmpleadoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), documento: str(), cargo: str(), telefono: str(),
  correo: str(), direccion: str(), fechaIngreso: str(), hojaVida: str(), fotoUrl: str(), contratado: z.boolean().nullable(),
});

const HerramientaSalida = z.object({
  id: z.number().int(), nombre: str(), marca: str(), codigo: str(), descripcion: str(), fotoUrl: str(),
  cantidadTotal: num(), cantidadDanada: num(), cantidadPerdida: num(), cantidadAsignada: num(), cantidadDisponible: num(),
  ultimoCosto: num(), stockMinimo: num(),
});

const MaterialSalida = z.object({
  id: z.number().int(), nombre: str(), marca: str(), unidad: str(), stock: num(), ultimoCosto: num(),
  stockMinimo: num(), descripcion: str(), fotoUrl: str(),
});

const ConsumibleSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), marca: str(), unidad: str(), stock: num(),
  ultimoCosto: num(), stockMinimo: num(), descripcion: str(), fotoUrl: str(),
});

const ProyectoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), cliente: str(), ubicacion: str(), descripcion: str(),
  fechaInicio: str(), fechaFin: str(), estado: str(),
});

export const AsignacionHerramientaSalida = z.object({
  id: z.number().int(), lugar: str(), fecha: str(), devuelta: z.boolean().nullable(), fechaDevolucion: str(),
  empleado: EmpleadoSalida.nullable(), herramienta: HerramientaSalida.nullable(), cantidad: num(),
});

export const AsignacionMaterialSalida = z.object({
  id: z.number().int(), cantidad: num(), fecha: str(), observacion: str(),
  material: MaterialSalida.nullable(), proyecto: ProyectoSalida.nullable(), movimientoId: num(),
});

export const AsignacionConsumibleSalida = z.object({
  id: z.number().int(), cantidad: num(), fecha: str(), observacion: str(),
  consumible: ConsumibleSalida.nullable(), proyecto: ProyectoSalida.nullable(),
});

export const AsignacionesHerramientasPagina = PaginaSalida(AsignacionHerramientaSalida);
export const AsignacionesMaterialesPagina = PaginaSalida(AsignacionMaterialSalida);
export const AsignacionesConsumiblesPagina = PaginaSalida(AsignacionConsumibleSalida);

export const ResultadoBloqueSalida = z.object({
  operacion: str(), destinoCodigo: str(), ok: z.boolean(), mensaje: str(), registrosCreados: z.number().int(),
});

const ItemLoteSalida = z.object({ codigo: str(), motivo: str(), mensaje: str() });

export const ResultadoLoteSalida = z.object({
  tipo: str(), destinoCodigo: str(), ok: z.boolean(), mensaje: str(), registrosCreados: z.number().int(),
  errores: z.array(ItemLoteSalida), pendientes: z.array(ItemLoteSalida),
});

export const ResultadoExpressSalida = z.object({ ok: z.boolean(), mensaje: str(), id: num(), codigo: str() });

// ---- DTO -> command mappers ----

/**
 * @param {z.infer<typeof AsignacionHerramientaEntrada>} dto
 * @returns {import('./dominio.js').ComandoAsignacionHerramienta}
 */
export const aComandoHerramienta = (dto) => ({
  lugar: dto.lugar ?? null,
  fecha: dto.fecha ?? null,
  devuelta: dto.devuelta ?? null,
  fechaDevolucion: dto.fechaDevolucion ?? null,
  cantidad: dto.cantidad,
  empleadoId: dto.empleado?.id ?? null,
  herramientaId: dto.herramienta?.id ?? null,
});

/**
 * @param {z.infer<typeof AsignacionMaterialEntrada>} dto
 * @returns {import('./dominio.js').ComandoAsignacionProyecto}
 */
export const aComandoMaterial = (dto) => ({
  cantidad: dto.cantidad,
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  productoId: dto.material?.id ?? null,
  proyectoId: dto.proyecto?.id ?? null,
});

/**
 * @param {z.infer<typeof AsignacionConsumibleEntrada>} dto
 * @returns {import('./dominio.js').ComandoAsignacionProyecto}
 */
export const aComandoConsumible = (dto) => ({
  cantidad: dto.cantidad,
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  productoId: dto.consumible?.id ?? null,
  proyectoId: dto.proyecto?.id ?? null,
});

/**
 * @param {z.infer<typeof BloquesEntrada>} dto
 * @returns {import('./dominio.js').BloqueEscaneo[] | null}
 */
export const aBloques = (dto) => dto?.map((b) => ({
  operacion: b.operacion ?? null,
  destinoCodigo: b.destinoCodigo ?? null,
  items: b.items?.map((i) => ({ codigo: i.codigo ?? null, cantidad: i.cantidad })) ?? null,
})) ?? null;

/**
 * @param {z.infer<typeof LotesEntrada>} dto
 * @returns {import('./dominio.js').LoteEscaneo[] | null}
 */
export const aLotes = (dto) => dto?.map((l) => ({
  tipo: l.tipo ?? null,
  destinoCodigo: l.destinoCodigo ?? null,
  items: l.items?.map((i) => ({
    codigo: i.codigo ?? null,
    cantidad: i.cantidad,
    asignaciones: i.asignaciones?.map((a) => ({ id: a.id, cantidad: a.cantidad })) ?? null,
  })) ?? null,
})) ?? null;

/**
 * @param {z.infer<typeof CreacionExpressEntrada>} dto
 * @returns {import('./dominio.js').CreacionExpress}
 */
export const aCreacionExpress = (dto) => ({
  tipo: dto.tipo ?? null,
  codigo: dto.codigo ?? null,
  nombre: dto.nombre ?? null,
  marca: dto.marca ?? null,
  unidad: dto.unidad ?? null,
  cantidadTotal: dto.cantidadTotal,
});
