// @ts-check
// HTTP schemas for /api/compras, /api/facturas (+ pagos) and /api/pagos-factura.
// The frontend sends whole objects on PUT (ids, nested supplier, computed fields such as
// subtotal/total/saldo/estadoPago/pagos): accepted and ignored. The nested supplier is reduced
// to its id. Numbers follow Jackson's lenient coercion (numeric strings accepted, "" -> null,
// decimals truncated for Integer fields).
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

/** Java Double (money): number or numeric string; must be finite. */
const doble = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Number(v)))
    .pipe(z.number().finite().nullable());

/** Nested supplier: only its id matters (other keys are dropped). */
const referencia = () => z.object({ id: largo() }).nullable().optional();

/** Computed or server-owned fields the frontend may echo back. */
const ignorado = () => z.unknown().optional();

// ---- Inputs ----

const LineaCompraEntrada = z.strictObject({
  id: ignorado(),
  tipo: texto(20),
  productoId: largo(),
  descripcion: texto(500),
  cantidad: entero(),
});

export const CompraEntrada = z.strictObject({
  id: ignorado(),
  fecha: texto(30),
  observacion: texto(2000),
  proveedor: referencia(),
  facturaId: largo(),
  lineas: z.array(LineaCompraEntrada).max(1000).nullable().optional(),
});

const LineaFacturaEntrada = z.strictObject({
  id: ignorado(),
  tipo: texto(20),
  productoId: largo(),
  descripcion: texto(500),
  cantidad: entero(),
  costoUnitario: doble(),
  subtotal: ignorado(),
});

export const FacturaEntrada = z.strictObject({
  id: ignorado(),
  numero: texto(100),
  fecha: texto(30),
  observacion: texto(2000),
  proveedor: referencia(),
  compraId: largo(),
  crearCompra: z.boolean().nullable().optional(),
  lineas: z.array(LineaFacturaEntrada).max(1000).nullable().optional(),
  total: ignorado(),
  totalPagado: ignorado(),
  saldo: ignorado(),
  estadoPago: ignorado(),
  pagos: ignorado(),
});

/** facturaId comes from the path (Java overwrites the body value). */
export const PagoEntrada = z.strictObject({
  id: ignorado(),
  facturaId: ignorado(),
  fecha: texto(30),
  monto: doble(),
  observacion: texto(2000),
});

// ---- Outputs ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();

const ProveedorSalida = z.object({ id: z.number().int(), nombre: str(), telefono: str(), correo: str(), direccion: str() });

export const CompraSalida = z.object({
  id: z.number().int(),
  fecha: str(),
  observacion: str(),
  proveedor: ProveedorSalida.nullable(),
  facturaId: num(),
  lineas: z.array(z.object({ id: z.number().int(), tipo: str(), productoId: num(), descripcion: str(), cantidad: num() })),
});

export const ComprasPagina = PaginaSalida(CompraSalida);

export const PagoSalida = z.object({
  id: z.number().int(),
  facturaId: num(),
  fecha: str(),
  monto: num(),
  observacion: str(),
});

export const FacturaSalida = z.object({
  id: z.number().int(),
  numero: str(),
  fecha: str(),
  observacion: str(),
  proveedor: ProveedorSalida.nullable(),
  compraId: num(),
  total: num(),
  crearCompra: z.boolean(),
  lineas: z.array(z.object({
    id: z.number().int(), tipo: str(), productoId: num(), descripcion: str(),
    cantidad: num(), costoUnitario: num(), subtotal: num(),
  })),
  totalPagado: num(),
  saldo: num(),
  estadoPago: str(),
  pagos: z.array(PagoSalida),
});

export const FacturasPagina = PaginaSalida(FacturaSalida);

// ---- DTO -> command ----

/**
 * @param {z.infer<typeof CompraEntrada>} dto
 * @returns {import('./dominio.js').ComandoCompra}
 */
export const aComandoCompra = (dto) => ({
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  proveedorId: dto.proveedor?.id ?? null,
  facturaId: dto.facturaId ?? null,
  lineas: dto.lineas?.map((l) => ({
    tipo: l.tipo ?? null, productoId: l.productoId, descripcion: l.descripcion ?? null, cantidad: l.cantidad,
  })) ?? null,
});

/**
 * @param {z.infer<typeof FacturaEntrada>} dto
 * @returns {import('./dominio.js').ComandoFactura}
 */
export const aComandoFactura = (dto) => ({
  numero: dto.numero ?? null,
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  proveedorId: dto.proveedor?.id ?? null,
  compraId: dto.compraId ?? null,
  crearCompra: dto.crearCompra ?? false,
  lineas: dto.lineas?.map((l) => ({
    tipo: l.tipo ?? null, productoId: l.productoId, descripcion: l.descripcion ?? null,
    cantidad: l.cantidad, costoUnitario: l.costoUnitario,
  })) ?? null,
});

/**
 * @param {z.infer<typeof PagoEntrada>} dto
 * @returns {import('./dominio.js').ComandoPago}
 */
export const aComandoPago = (dto) => ({
  fecha: dto.fecha ?? null,
  monto: dto.monto,
  observacion: dto.observacion ?? null,
});
