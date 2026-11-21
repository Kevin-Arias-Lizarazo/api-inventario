// @ts-check
// HTTP schemas for /api/compras (+ /pagos) and /api/pagos-compra (C6).
// Money crosses this boundary as integer cents in both directions (C5). The frontend sends whole objects on PUT (ids, nested supplier,
// computed fields such as subtotal/total/saldo/estadoPago/pagos): accepted and ignored. The
// supplier may come as proveedorId or as a nested { id }. Numbers follow Jackson's lenient
// coercion (numeric strings accepted, "" -> null, decimals truncated for Integer fields).
import { z } from 'zod';
import { PaginaSalida, CentavosEntrada } from '#plataforma/http/ruta.js';

/** @typedef {import('./dominio.js').CompraVista} CompraVista */
/** @typedef {import('./dominio.js').PagoCompra} PagoCompra */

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

/** Nested supplier: only its id matters (other keys are dropped). */
const referencia = () => z.object({ id: largo() }).nullable().optional();

/** Computed or server-owned fields the frontend may echo back. */
const ignorado = () => z.unknown().optional();

// ---- Inputs ----

const LineaCompraEntrada = z.object({
  id: ignorado(),
  tipo: texto(20),
  productoId: largo(),
  producto: ignorado(),
  descripcion: texto(500),
  cantidad: entero(),
  costoUnitario: CentavosEntrada(),
  subtotal: ignorado(),
});

export const CompraEntrada = z.object({
  id: ignorado(),
  proveedorId: largo(),
  proveedor: referencia(),
  numeroFactura: texto(100),
  fecha: texto(30),
  observacion: texto(2000),
  lineas: z.array(LineaCompraEntrada).max(1000).nullable().optional(),
  total: ignorado(),
  pagado: ignorado(),
  saldo: ignorado(),
  estadoPago: ignorado(),
  pagos: ignorado(),
  notasMigracion: ignorado(),
});

/** compraId comes from the path. */
export const PagoEntrada = z.object({
  id: ignorado(),
  compraId: ignorado(),
  fecha: texto(30),
  monto: CentavosEntrada(),
  observacion: texto(2000),
});

// ---- Outputs (integer cents) ----

const num = () => z.number().nullable();
const cent = () => z.number().int().nullable();
const str = () => z.string().nullable();

const ProveedorSalida = z.object({ id: z.number().int(), nombre: str(), telefono: str(), correo: str(), direccion: str() });

export const PagoSalida = z.object({
  id: z.number().int(),
  compraId: z.number().int(),
  fecha: str(),
  monto: z.number().int(),
  observacion: str(),
});

export const CompraSalida = z.object({
  id: z.number().int(),
  proveedor: ProveedorSalida.nullable(),
  numeroFactura: str(),
  fecha: str(),
  observacion: str(),
  lineas: z.array(z.object({
    id: z.number().int(),
    tipo: str(),
    productoId: num(),
    producto: z.object({ id: z.number().int(), nombre: str() }).nullable(),
    descripcion: str(),
    cantidad: num(),
    costoUnitario: cent(),
    subtotal: cent(),
  })),
  total: cent(),
  pagado: z.number().int(),
  saldo: z.number().int(),
  estadoPago: z.string(),
  pagos: z.array(PagoSalida),
  notasMigracion: z.array(z.string()),
});

export const ComprasPagina = PaginaSalida(CompraSalida);

// ---- DTO -> command ----

/**
 * @param {z.infer<typeof CompraEntrada>} dto
 * @returns {import('./dominio.js').ComandoCompra}
 */
export const aComandoCompra = (dto) => ({
  proveedorId: dto.proveedorId ?? dto.proveedor?.id ?? null,
  numeroFactura: dto.numeroFactura ?? null,
  fecha: dto.fecha ?? null,
  observacion: dto.observacion ?? null,
  lineas: dto.lineas?.map((l) => ({
    tipo: l.tipo ?? null,
    productoId: l.productoId,
    descripcion: l.descripcion ?? null,
    cantidad: l.cantidad,
    costoUnitarioCentavos: l.costoUnitario ?? null,
  })) ?? null,
});

/**
 * @param {z.infer<typeof PagoEntrada>} dto
 * @returns {import('./dominio.js').ComandoPago}
 */
export const aComandoPago = (dto) => ({
  fecha: dto.fecha ?? null,
  montoCentavos: dto.monto ?? null,
  observacion: dto.observacion ?? null,
});

// ---- Domain -> DTO ----

/** @param {PagoCompra} p */
export const aSalidaPago = (p) => ({
  id: p.id, compraId: p.compraId, fecha: p.fecha, monto: p.montoCentavos, observacion: p.observacion,
});

/** @param {CompraVista} c */
export const aSalidaCompra = (c) => ({
  id: c.id,
  proveedor: c.proveedor,
  numeroFactura: c.numeroFactura,
  fecha: c.fecha,
  observacion: c.observacion,
  lineas: c.lineas.map((l) => ({
    id: l.id,
    tipo: l.tipo,
    productoId: l.productoId,
    producto: l.producto,
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    costoUnitario: l.costoUnitarioCentavos,
    subtotal: l.subtotalCentavos,
  })),
  total: c.totalCentavos,
  pagado: c.pagadoCentavos,
  saldo: c.saldoCentavos,
  estadoPago: c.estadoPago,
  pagos: c.pagos.map(aSalidaPago),
  notasMigracion: c.notasMigracion,
});

/**
 * @param {import('#nucleo/paginacion.js').Pagina<CompraVista>} p
 */
export const aSalidaPagina = (p) => ({ ...p, contenido: p.contenido.map(aSalidaCompra) });
