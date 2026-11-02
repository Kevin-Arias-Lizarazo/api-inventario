// @ts-check
// HTTP schemas for /api/compras (+ /pagos) and /api/pagos-compra (C6).
// Money crosses this boundary as pesos with at most 2 decimals and is converted here, and only
// here, to/from integer cents. The frontend sends whole objects on PUT (ids, nested supplier,
// computed fields such as subtotal/total/saldo/estadoPago/pagos): accepted and ignored. The
// supplier may come as proveedorId or as a nested { id }. Numbers follow Jackson's lenient
// coercion (numeric strings accepted, "" -> null, decimals truncated for Integer fields).
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';
import { invalido } from '#nucleo/errores.js';

/** @typedef {import('./dominio.js').CompraVista} CompraVista */
/** @typedef {import('./dominio.js').PagoCompra} PagoCompra */

export const MONTO_DECIMALES = 'El monto admite máximo 2 decimales';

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

/** Money in pesos as sent by the client (number or numeric string); converted by aCentavos. */
const pesos = () => z.union([z.number(), z.string().max(32), z.null()]).optional();

/** Nested supplier: only its id matters (other keys are dropped). */
const referencia = () => z.object({ id: largo() }).nullable().optional();

/** Computed or server-owned fields the frontend may echo back. */
const ignorado = () => z.unknown().optional();

const PESOS = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Pesos (max 2 decimals) -> integer cents, exactly (string arithmetic, no float rounding).
 * Empty -> null. More than 2 decimals -> 400 "El monto admite máximo 2 decimales".
 * @param {number | string | null | undefined} v
 * @returns {number | null}
 */
export const aCentavos = (v) => {
  if (vacio(v)) return null;
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v).trim();
  // Numbers like 1e-7 or 1e21 are not plain decimals: reject them as malformed amounts.
  const m = PESOS.exec(s);
  if (!m) {
    if (/^-?\d+(\.\d+)?e-\d+$/i.test(s)) throw invalido(MONTO_DECIMALES);
    throw invalido('Monto inválido');
  }
  const [, signo, enteros, decimales = ''] = m;
  if (decimales.replace(/0+$/, '').length > 2) throw invalido(MONTO_DECIMALES);
  const c = Number(enteros) * 100 + Number(decimales.slice(0, 2).padEnd(2, '0'));
  if (!Number.isSafeInteger(c)) throw invalido('Monto inválido');
  return signo === '-' ? -c : c;
};

/**
 * Integer cents -> pesos (exact for every safe integer: c / 100 is the closest double).
 * @param {number | null} c
 */
export const aPesos = (c) => (c == null ? null : c / 100);

// ---- Inputs ----

const LineaCompraEntrada = z.object({
  id: ignorado(),
  tipo: texto(20),
  productoId: largo(),
  producto: ignorado(),
  descripcion: texto(500),
  cantidad: entero(),
  costoUnitario: pesos(),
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
  monto: pesos(),
  observacion: texto(2000),
});

// ---- Outputs (pesos) ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();

const ProveedorSalida = z.object({ id: z.number().int(), nombre: str(), telefono: str(), correo: str(), direccion: str() });

export const PagoSalida = z.object({
  id: z.number().int(),
  compraId: z.number().int(),
  fecha: str(),
  monto: z.number(),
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
    costoUnitario: num(),
    subtotal: num(),
  })),
  total: num(),
  pagado: z.number(),
  saldo: z.number(),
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
    costoUnitarioCentavos: aCentavos(l.costoUnitario),
  })) ?? null,
});

/**
 * @param {z.infer<typeof PagoEntrada>} dto
 * @returns {import('./dominio.js').ComandoPago}
 */
export const aComandoPago = (dto) => ({
  fecha: dto.fecha ?? null,
  montoCentavos: aCentavos(dto.monto),
  observacion: dto.observacion ?? null,
});

// ---- Domain -> DTO ----

/** @param {PagoCompra} p */
export const aSalidaPago = (p) => ({
  id: p.id, compraId: p.compraId, fecha: p.fecha, monto: /** @type {number} */ (aPesos(p.montoCentavos)), observacion: p.observacion,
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
    costoUnitario: aPesos(l.costoUnitarioCentavos),
    subtotal: aPesos(l.subtotalCentavos),
  })),
  total: aPesos(c.totalCentavos),
  pagado: /** @type {number} */ (aPesos(c.pagadoCentavos)),
  saldo: /** @type {number} */ (aPesos(c.saldoCentavos)),
  estadoPago: c.estadoPago,
  pagos: c.pagos.map(aSalidaPago),
  notasMigracion: c.notasMigracion,
});

/**
 * @param {import('#nucleo/paginacion.js').Pagina<CompraVista>} p
 */
export const aSalidaPagina = (p) => ({ ...p, contenido: p.contenido.map(aSalidaCompra) });
