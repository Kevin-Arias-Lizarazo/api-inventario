// @ts-check
// HTTP schemas for /api/categorias-gasto, /api/gastos-proyecto and /api/proyectos/:id/gastos.
// Money crosses this boundary as pesos (max 2 decimals) and is converted here to/from integer
// cents. Unknown and computed keys echoed by the frontend are dropped (z.object).
import { z } from 'zod';
import { aCentavos, aPesos } from '#nucleo/dinero.js';

/** @typedef {import('./dominio.js').GastoProyecto} GastoProyecto */

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Long ids: number or numeric string, "" -> null. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

/** Nested reference: only its id matters. */
const referencia = () => z.object({ id: largo() }).nullable().optional();

const ignorado = () => z.unknown().optional();

// ---- Inputs ----

export const CategoriaEntrada = z.object({
  id: ignorado(),
  nombre: texto(100),
  activo: z.boolean().nullable().optional(),
});

export const GastoEntrada = z.object({
  id: ignorado(),
  proyectoId: largo(),
  proyecto: referencia(),
  fecha: texto(30),
  categoriaId: largo(),
  categoria: referencia(),
  descripcion: texto(2000),
  proveedorId: largo(),
  proveedor: referencia(),
  monto: z.union([z.number(), z.string().max(32), z.null()]).optional(),
  creadoEn: ignorado(),
});

// ---- Outputs ----

export const CategoriaSalida = z.object({ id: z.number().int(), nombre: z.string(), activo: z.boolean() });

export const GastoSalida = z.object({
  id: z.number().int(),
  proyectoId: z.number().int(),
  fecha: z.string(),
  categoria: z.object({ id: z.number().int(), nombre: z.string() }).nullable(),
  descripcion: z.string().nullable(),
  proveedor: z.object({ id: z.number().int(), nombre: z.string().nullable() }).nullable(),
  monto: z.number(),
  creadoEn: z.string(),
});

// ---- Mappers ----

/**
 * @param {z.infer<typeof CategoriaEntrada>} dto
 * @returns {import('./dominio.js').ComandoCategoria}
 */
export const aComandoCategoria = (dto) => ({ nombre: dto.nombre ?? null, activo: dto.activo ?? null });

/**
 * @param {z.infer<typeof GastoEntrada>} dto
 * @returns {import('./dominio.js').ComandoGasto}
 */
export const aComandoGasto = (dto) => ({
  proyectoId: dto.proyectoId ?? dto.proyecto?.id ?? null,
  fecha: dto.fecha ?? null,
  categoriaId: dto.categoriaId ?? dto.categoria?.id ?? null,
  descripcion: dto.descripcion ?? null,
  proveedorId: dto.proveedorId ?? dto.proveedor?.id ?? null,
  montoCentavos: aCentavos(dto.monto),
});

/** @param {GastoProyecto} g */
export const aSalidaGasto = (g) => ({
  id: g.id,
  proyectoId: g.proyectoId,
  fecha: g.fecha,
  categoria: g.categoria,
  descripcion: g.descripcion,
  proveedor: g.proveedor,
  monto: /** @type {number} */ (aPesos(g.montoCentavos)),
  creadoEn: g.creadoEn,
});
