// @ts-check
// HTTP schemas for the inventory resources. The frontend sends whole objects on PUT (id, codigo,
// computed fields included): accepted and ignored. Numbers follow Jackson's lenient coercion
// (numeric strings accepted, "" -> null, decimals truncated for Integer fields).
// Money (ultimoCosto, costoPromedio) is integer cents in both directions (C5).
// Business rules live in dominio.js / casos-de-uso.js.
import { z } from 'zod';
import { PaginaSalida, CentavosEntrada } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Integer: number or numeric string; decimals truncated (ACCEPT_FLOAT_AS_INT); "" -> null. */
const entero = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(-2147483648).max(2147483647).nullable());

/** Java Long ids. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

/** Java Double / BigDecimal. */
const decimal = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Number(v)))
    .pipe(z.number().nullable());

// ---- Catalog inputs ----

export const HerramientaEntrada = z.object({
  id: z.unknown().optional(),
  nombre: texto(200),
  marca: texto(200),
  codigo: texto(100),
  descripcion: texto(2000),
  fotoUrl: texto(500),
  cantidadTotal: entero(),
  cantidadDanada: entero(),
  cantidadPerdida: entero(),
  cantidadAsignada: z.unknown().optional(),
  cantidadDisponible: z.unknown().optional(),
  ultimoCosto: CentavosEntrada(),
  stockMinimo: entero(),
});

export const MaterialEntrada = z.object({
  id: z.unknown().optional(),
  nombre: texto(200),
  marca: texto(200),
  unidad: texto(50),
  stock: entero(),
  ultimoCosto: CentavosEntrada(),
  stockMinimo: entero(),
  descripcion: texto(2000),
  fotoUrl: texto(500),
});

export const ConsumibleEntrada = z.object({
  id: z.unknown().optional(),
  codigo: texto(100),
  nombre: texto(200),
  marca: texto(200),
  unidad: texto(50),
  stock: decimal(),
  ultimoCosto: CentavosEntrada(),
  stockMinimo: decimal(),
  descripcion: texto(2000),
  fotoUrl: texto(500),
});

export const EppEntrada = z.object({
  id: z.unknown().optional(),
  nombre: texto(200),
  marca: texto(200),
  descripcion: texto(2000),
  stock: entero(),
  ultimoCosto: CentavosEntrada(),
  stockMinimo: entero(),
  fechaVencimiento: texto(30),
  fotoUrl: texto(500),
});

// ---- Movement inputs (the nested product is ignored, as in Java) ----

const movimientoBase = {
  id: z.unknown().optional(),
  tipo: texto(20),
  fecha: texto(30),
  observacion: texto(2000),
};

export const MovimientoHerramientaEntrada = z.object({ ...movimientoBase, cantidad: entero(), herramienta: z.unknown().optional() });
export const MovimientoMaterialEntrada = z.object({ ...movimientoBase, cantidad: entero(), material: z.unknown().optional() });
export const MovimientoConsumibleEntrada = z.object({ ...movimientoBase, cantidad: decimal(), consumible: z.unknown().optional() });
export const MovimientoEppEntrada = z.object({ ...movimientoBase, cantidad: entero(), epp: z.unknown().optional() });

// ---- Adjustment input ----

const LineaAjusteEntrada = z.object({
  id: z.unknown().optional(),
  tipoMovimiento: texto(20),
  tipoProducto: texto(20),
  productoId: largo(),
  descripcion: texto(500),
  cantidad: entero(),
  cantidadDisponible: entero(),
});

export const AjusteEntrada = z.object({
  id: z.unknown().optional(),
  fecha: texto(30),
  observacion: texto(2000),
  motivo: texto(20),
  lineas: z.array(LineaAjusteEntrada).max(1000).nullable().optional(),
});

/** GET /api/alertas/epp-vencimiento?dias= (Spring int with defaultValue "30"; blank -> default). */
export const VencimientoQuery = z.object({
  dias: z.string().max(11).regex(/^\s*([+-]?\d+)?\s*$/).optional(),
});

/** @param {string | undefined} v */
export const diasDesdeQuery = (v) => {
  if (v == null || v.trim() === '') return 30;
  const n = Number.parseInt(v.trim(), 10);
  return Math.max(-2147483648, Math.min(2147483647, n));
};

// ---- Outputs (Jackson includes nulls) ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();
const cent = () => z.number().int().nullable();

export const HerramientaSalida = z.object({
  id: z.number().int(),
  nombre: str(),
  marca: str(),
  codigo: str(),
  descripcion: str(),
  fotoUrl: str(),
  cantidadTotal: num(),
  cantidadDanada: num(),
  cantidadPerdida: num(),
  cantidadAsignada: num(),
  cantidadDisponible: num(),
  ultimoCosto: cent(),
  stockMinimo: num(),
});

export const MaterialSalida = z.object({
  id: z.number().int(),
  nombre: str(),
  marca: str(),
  unidad: str(),
  stock: num(),
  ultimoCosto: cent(),
  stockMinimo: num(),
  descripcion: str(),
  fotoUrl: str(),
});

export const ConsumibleSalida = z.object({
  id: z.number().int(),
  codigo: str(),
  nombre: str(),
  marca: str(),
  unidad: str(),
  stock: num(),
  ultimoCosto: cent(),
  stockMinimo: num(),
  descripcion: str(),
  fotoUrl: str(),
});

export const EppSalida = z.object({
  id: z.number().int(),
  nombre: str(),
  marca: str(),
  descripcion: str(),
  stock: num(),
  ultimoCosto: cent(),
  stockMinimo: num(),
  fechaVencimiento: str(),
  fotoUrl: str(),
});

const movimientoSalida = {
  id: z.number().int(),
  tipo: str(),
  cantidad: num(),
  fecha: str(),
  observacion: str(),
};

export const MovimientoHerramientaSalida = z.object({ ...movimientoSalida, herramienta: HerramientaSalida.nullable() });
export const MovimientoMaterialSalida = z.object({ ...movimientoSalida, material: MaterialSalida.nullable() });
export const MovimientoConsumibleSalida = z.object({ ...movimientoSalida, consumible: ConsumibleSalida.nullable() });
export const MovimientoEppSalida = z.object({ ...movimientoSalida, epp: EppSalida.nullable() });

/**
 * GET responses of the catalogs add the weighted average cost: the use cases return it as
 * costoPromedioCentavos and it is published, still in cents, as costoPromedio.
 * @param {z.ZodObject<any>} s
 */
const conCostoPromedio = (s) =>
  s.extend({ costoPromedioCentavos: z.number().int().nullable().optional() })
    .transform(({ costoPromedioCentavos, ...resto }) => ({ ...resto, costoPromedio: /** @type {number | null} */ (costoPromedioCentavos ?? null) }));

export const HerramientaConCostoSalida = conCostoPromedio(HerramientaSalida);
export const MaterialConCostoSalida = conCostoPromedio(MaterialSalida);
export const ConsumibleConCostoSalida = conCostoPromedio(ConsumibleSalida);
export const EppConCostoSalida = conCostoPromedio(EppSalida);

export const HerramientasPagina = PaginaSalida(HerramientaConCostoSalida);
export const MaterialesPagina = PaginaSalida(MaterialConCostoSalida);
export const ConsumiblesPagina = PaginaSalida(ConsumibleConCostoSalida);
export const EppPagina = PaginaSalida(EppConCostoSalida);

/** Java domain Empleado inside an assignment (contratado is never computed there). */
const EmpleadoSalida = z.object({
  id: z.number().int(),
  codigo: str(),
  nombre: str(),
  documento: str(),
  cargo: str(),
  telefono: str(),
  correo: str(),
  direccion: str(),
  fechaIngreso: str(),
  hojaVida: str(),
  fotoUrl: str(),
  contratado: z.boolean().nullable(),
});

const AsignacionHerramientaSalida = z.object({
  id: z.number().int(),
  lugar: str(),
  fecha: str(),
  devuelta: z.boolean().nullable(),
  fechaDevolucion: str(),
  empleado: EmpleadoSalida.nullable(),
  herramienta: HerramientaSalida.nullable(),
  cantidad: num(),
});

export const AsignacionesHerramientaPagina = PaginaSalida(AsignacionHerramientaSalida);

const LineaAjusteSalida = z.object({
  id: z.number().int(),
  tipoMovimiento: str(),
  tipoProducto: str(),
  productoId: num(),
  descripcion: str(),
  cantidad: num(),
  cantidadDisponible: num(),
});

export const AjusteSalida = z.object({
  id: z.number().int(),
  fecha: str(),
  observacion: str(),
  motivo: str(),
  lineas: z.array(LineaAjusteSalida),
});

export const AlertaReposicionSalida = z.object({
  tipo: z.string(),
  productoId: z.number().int(),
  nombre: str(),
  marca: str(),
  stock: z.number(),
  stockMinimo: num(),
});

export const AlertaVencimientoSalida = z.object({
  tipo: z.string(),
  id: z.number().int(),
  nombre: str(),
  descripcion: str(),
  fechaVencimiento: str(),
  diasRestantes: z.number().int(),
  empleadoNombre: str(),
});

// ---- DTO -> command mappers ----

/**
 * @param {z.infer<typeof HerramientaEntrada>} dto
 * @returns {import('./dominio.js').ComandoHerramienta}
 */
export const aComandoHerramienta = (dto) => ({
  nombre: dto.nombre,
  marca: dto.marca,
  codigo: dto.codigo,
  descripcion: dto.descripcion,
  fotoUrl: dto.fotoUrl,
  cantidadTotal: dto.cantidadTotal,
  cantidadDanada: dto.cantidadDanada,
  cantidadPerdida: dto.cantidadPerdida,
  ultimoCosto: dto.ultimoCosto,
  stockMinimo: dto.stockMinimo,
});

/**
 * @param {z.infer<typeof MaterialEntrada> | z.infer<typeof ConsumibleEntrada> | z.infer<typeof EppEntrada>} dto
 * @returns {import('./dominio.js').ComandoProducto}
 */
export const aComandoProducto = (dto) => ({
  nombre: dto.nombre,
  marca: dto.marca,
  unidad: 'unidad' in dto ? dto.unidad : null,
  codigo: 'codigo' in dto ? dto.codigo : null,
  stock: dto.stock,
  ultimoCosto: dto.ultimoCosto,
  stockMinimo: dto.stockMinimo,
  descripcion: dto.descripcion,
  fotoUrl: dto.fotoUrl,
  fechaVencimiento: 'fechaVencimiento' in dto ? dto.fechaVencimiento : null,
});

/**
 * @param {{ tipo?: string | null, cantidad: number | null, fecha?: string | null, observacion?: string | null }} dto
 * @returns {import('./dominio.js').DatosMovimiento}
 */
export const aComandoMovimiento = (dto) => ({
  tipo: dto.tipo ?? null,
  cantidad: dto.cantidad,
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
});

/**
 * @param {z.infer<typeof AjusteEntrada>} dto
 * @returns {import('./dominio.js').ComandoAjuste}
 */
export const aComandoAjuste = (dto) => ({
  fecha: dto.fecha,
  observacion: dto.observacion,
  motivo: dto.motivo,
  lineas: dto.lineas?.map((l) => ({
    tipoMovimiento: l.tipoMovimiento,
    tipoProducto: l.tipoProducto,
    productoId: l.productoId,
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    cantidadDisponible: l.cantidadDisponible,
  })) ?? null,
});
