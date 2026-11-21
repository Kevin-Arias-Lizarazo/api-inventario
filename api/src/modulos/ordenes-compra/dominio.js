// @ts-check
// Purchase orders (Java OrdenCompra, LineaOrdenCompra): a quote-like document that never moves
// stock. Pure rules with the exact Java messages. Money (costoUnitario, subtotal, total) is
// integer cents (C5): subtotal = cantidad x costo rounded half-up to the cent, total = sum.
import { invalido } from '#nucleo/errores.js';

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 *   aNumero: (a: string | number) => number,
 * }} Aritmetica
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 * }} Proveedor
 */

/**
 * @typedef {{
 *   id: number, tipo: string | null, productoId: number | null, descripcion: string | null,
 *   cantidad: number | null, costoUnitario: number | null, subtotal: number | null,
 * }} LineaOrdenCompra
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, observacion: string | null, proveedor: Proveedor | null,
 *   total: number | null, lineas: LineaOrdenCompra[],
 * }} OrdenCompra
 */

/** @typedef {Omit<LineaOrdenCompra, 'id'>} DatosLineaOrden */

/**
 * @typedef {{
 *   fecha: string | null, observacion: string | null, proveedorId: number | null, total: number,
 *   lineas: DatosLineaOrden[],
 * }} DatosOrden
 */

/**
 * @typedef {{
 *   tipo?: string | null, productoId?: number | null, descripcion?: string | null,
 *   cantidad?: number | null, costoUnitario?: number | null,
 * }} ComandoLineaOrden
 */

/**
 * @typedef {{
 *   fecha?: string | null, observacion?: string | null, proveedorId?: number | null,
 *   lineas?: ComandoLineaOrden[] | null,
 * }} ComandoOrden
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/** @param {string | null | undefined} s */
const vacio = (s) => s == null || s.trim() === '';

/**
 * Java OrdenCompraAplicacion.validar (same order and messages).
 * @param {ComandoOrden} cmd
 * @returns {ComandoLineaOrden[]}
 */
export const validarOrden = (cmd) => {
  if (vacio(cmd.fecha)) throw invalido('La fecha es obligatoria');
  if (cmd.lineas == null || cmd.lineas.length === 0) throw invalido('Debe agregar al menos un artículo');
  for (const l of cmd.lineas) {
    if (l.cantidad == null || l.cantidad < 1) throw invalido('La cantidad debe ser mayor a cero');
    if (l.costoUnitario == null || l.costoUnitario < 0) throw invalido('El costo unitario es obligatorio');
    if (vacio(l.descripcion)) throw invalido('La descripción es obligatoria');
  }
  return cmd.lineas;
};

/**
 * Java OrdenCompraAplicacion.completar: subtotal = cantidad * costoUnitario (cents, half-up), total = sum.
 * @param {ComandoLineaOrden[]} lineas already validated
 * @param {Aritmetica} decimal
 * @returns {{ lineas: DatosLineaOrden[], total: number }}
 */
export const completarOrden = (lineas, decimal) => {
  let total = '0';
  const conSubtotal = lineas.map((l) => {
    const subtotal = decimal.escalarMitadArriba(decimal.multiplicar(/** @type {number} */ (l.cantidad), /** @type {number} */ (l.costoUnitario)), 0);
    total = decimal.sumar(total, subtotal);
    return {
      tipo: l.tipo ?? null,
      productoId: l.productoId ?? null,
      descripcion: l.descripcion ?? null,
      cantidad: l.cantidad ?? null,
      costoUnitario: l.costoUnitario ?? null,
      subtotal: decimal.aNumero(subtotal),
    };
  });
  return { lineas: conSubtotal, total: decimal.aNumero(total) };
};
