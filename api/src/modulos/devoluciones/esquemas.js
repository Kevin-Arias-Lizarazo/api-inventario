// @ts-check
// HTTP schemas for purchase returns. Numbers follow Jackson's lenient coercion (numeric strings
// accepted, "" -> null, decimals truncated for Integer fields).
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Integer. */
const entero = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(-2147483648).max(2147483647).nullable());

/** Java Long ids. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

const LineaDevolucionEntrada = z.strictObject({
  id: z.unknown().optional(),
  tipo: texto(20),
  productoId: largo(),
  descripcion: texto(500),
  cantidad: entero(),
});

/** compraId comes from the path (Java overwrites the body value). */
export const DevolucionEntrada = z.strictObject({
  id: z.unknown().optional(),
  fecha: texto(30),
  observacion: texto(2000),
  compraId: z.unknown().optional(),
  lineas: z.array(LineaDevolucionEntrada).max(1000).nullable().optional(),
});

const num = () => z.number().nullable();
const str = () => z.string().nullable();

export const DevolucionSalida = z.object({
  id: z.number().int(),
  fecha: str(),
  observacion: str(),
  compraId: num(),
  lineas: z.array(z.object({ id: z.number().int(), tipo: str(), productoId: num(), descripcion: str(), cantidad: num() })),
});

export const DevolucionesPagina = PaginaSalida(DevolucionSalida);

/**
 * @param {z.infer<typeof DevolucionEntrada>} dto
 * @returns {import('./dominio.js').ComandoDevolucion}
 */
export const aComandoDevolucion = (dto) => ({
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  lineas: dto.lineas?.map((l) => ({
    tipo: l.tipo ?? null, productoId: l.productoId, descripcion: l.descripcion ?? null, cantidad: l.cantidad,
  })) ?? null,
});
