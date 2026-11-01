// @ts-check
// HTTP schemas for /api/ordenes-compra. The frontend sends whole objects on PUT (ids, nested
// supplier, subtotal/total): accepted and ignored; the supplier is reduced to its id. Numbers
// follow Jackson's lenient coercion (numeric strings accepted, "" -> null, Integer truncated).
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

/** Java Double (money). */
const doble = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Number(v)))
    .pipe(z.number().finite().nullable());

const LineaOrdenEntrada = z.strictObject({
  id: z.unknown().optional(),
  tipo: texto(20),
  productoId: largo(),
  descripcion: texto(500),
  cantidad: entero(),
  costoUnitario: doble(),
  subtotal: z.unknown().optional(),
});

export const OrdenCompraEntrada = z.strictObject({
  id: z.unknown().optional(),
  fecha: texto(30),
  observacion: texto(2000),
  proveedor: z.object({ id: largo() }).nullable().optional(),
  total: z.unknown().optional(),
  lineas: z.array(LineaOrdenEntrada).max(1000).nullable().optional(),
});

const num = () => z.number().nullable();
const str = () => z.string().nullable();

export const OrdenCompraSalida = z.object({
  id: z.number().int(),
  fecha: str(),
  observacion: str(),
  proveedor: z.object({ id: z.number().int(), nombre: str(), telefono: str(), correo: str(), direccion: str() }).nullable(),
  total: num(),
  lineas: z.array(z.object({
    id: z.number().int(), tipo: str(), productoId: num(), descripcion: str(),
    cantidad: num(), costoUnitario: num(), subtotal: num(),
  })),
});

export const OrdenesCompraPagina = PaginaSalida(OrdenCompraSalida);

/**
 * @param {z.infer<typeof OrdenCompraEntrada>} dto
 * @returns {import('./dominio.js').ComandoOrden}
 */
export const aComando = (dto) => ({
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  proveedorId: dto.proveedor?.id ?? null,
  lineas: dto.lineas?.map((l) => ({
    tipo: l.tipo ?? null, productoId: l.productoId, descripcion: l.descripcion ?? null,
    cantidad: l.cantidad, costoUnitario: l.costoUnitario,
  })) ?? null,
});
