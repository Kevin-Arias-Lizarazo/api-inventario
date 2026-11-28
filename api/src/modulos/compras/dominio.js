// @ts-check
// Purchases (C6): the purchase IS the supplier invoice. Pure rules.
// - Each non-clothing line writes an INGRESO labelled "Compra #id"; voiding (C4) or editing the
//   purchase voids those movements with compensation.
// - Money is integer cents (Centavos). Subtotal = cantidad * costo unitario rounded half-up to
//   the cent through the Decimal port; total = sum of subtotals. Payments and debt belong to the
//   whole document, never to its lines.
// - A purchase whose lines have no prices at all is "sin precio" (invoice pending): it moves
//   stock but cannot receive payments until its prices are filled in.
// - C05: a purchase migrated from a legacy invoice without purchase (0007, migradaDeFacturaId)
//   never moved stock: editing it never writes nor voids movements, and its products and
//   quantities are fixed (only prices, header data and payments change).
import { invalido } from '#nucleo/errores.js';
import { centavos } from '#nucleo/tipos.js';

/** @typedef {import('#nucleo/tipos.js').Centavos} Centavos */
/** @typedef {'HERRAMIENTA' | 'EPP' | 'CONSUMIBLE' | 'MATERIAL' | 'ROPA'} TipoLinea */
/** @typedef {'HERRAMIENTA' | 'EPP' | 'CONSUMIBLE' | 'MATERIAL'} TipoProducto */
/** @typedef {'PENDIENTE' | 'PARCIAL' | 'PAGADA' | 'SIN_PRECIO'} EstadoPago */

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 * }} Aritmetica
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 * }} Proveedor
 */

/**
 * @typedef {{
 *   id: number, tipo: string | null, productoId: number | null, producto: { id: number, nombre: string | null } | null,
 *   descripcion: string | null, cantidad: number | null,
 *   costoUnitarioCentavos: Centavos | null, subtotalCentavos: Centavos | null,
 * }} LineaCompra
 */

/**
 * @typedef {{
 *   id: number, compraId: number, fecha: string | null, montoCentavos: Centavos, observacion: string | null,
 * }} PagoCompra
 */

/**
 * Purchase as stored (non-voided payments and migration notes included).
 * migradaDeFacturaId: legacy invoice it was created from by 0007 (no stock movements), else null.
 * @typedef {{
 *   id: number, fecha: string | null, observacion: string | null, proveedor: Proveedor | null,
 *   numeroFactura: string | null, sinPrecio: boolean, totalCentavos: Centavos | null,
 *   lineas: LineaCompra[], pagos: PagoCompra[], notasMigracion: string[],
 *   migradaDeFacturaId: number | null,
 * }} Compra
 */

/** @typedef {{ pagadoCentavos: Centavos, saldoCentavos: Centavos, estadoPago: EstadoPago }} ResumenPagos */

/** Purchase as the API serializes it. @typedef {Compra & ResumenPagos} CompraVista */

/**
 * @typedef {{
 *   tipo: string | null, productoId: number | null, descripcion: string | null, cantidad: number | null,
 *   costoUnitarioCentavos: Centavos | null, subtotalCentavos: Centavos | null,
 * }} DatosLineaCompra
 */

/**
 * @typedef {{
 *   fecha: string, observacion: string | null, proveedorId: number | null, numeroFactura: string | null,
 *   sinPrecio: boolean, totalCentavos: Centavos | null, lineas: DatosLineaCompra[],
 * }} DatosCompra
 */

/** @typedef {{ compraId: number, fecha: string, montoCentavos: Centavos, observacion: string | null }} DatosPago */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/**
 * @typedef {{
 *   tipo?: string | null, productoId?: number | null, descripcion?: string | null, cantidad?: number | null,
 *   costoUnitarioCentavos?: number | null,
 * }} ComandoLineaCompra
 */

/**
 * @typedef {{
 *   fecha?: string | null, observacion?: string | null, proveedorId?: number | null, numeroFactura?: string | null,
 *   lineas?: ComandoLineaCompra[] | null,
 * }} ComandoCompra
 */

/** @typedef {{ fecha?: string | null, montoCentavos?: number | null, observacion?: string | null }} ComandoPago */

export const COSTO_OBLIGATORIO = 'El costo unitario es obligatorio y no puede ser negativo';
export const TOTAL_MENOR_QUE_PAGADO = 'El total no puede ser menor que lo pagado';
export const PAGO_EXCEDE_SALDO = 'El pago excede el saldo pendiente';
export const PAGO_SIN_PRECIO = 'La compra no tiene precios: registre los costos de la factura antes de pagar';
export const ANULE_PAGOS = 'Anule primero los pagos de la compra';
export const COMPRA_MIGRADA = 'No se pueden modificar productos ni cantidades de una compra migrada de factura';

/** @param {string | null | undefined} tipo @returns {tipo is TipoLinea} */
export const esTipoLinea = (tipo) =>
  tipo === 'HERRAMIENTA' || tipo === 'EPP' || tipo === 'CONSUMIBLE' || tipo === 'MATERIAL' || tipo === 'ROPA';

/** @param {string | null | undefined} tipo @returns {tipo is TipoProducto} */
export const esTipoProducto = (tipo) => esTipoLinea(tipo) && tipo !== 'ROPA';

/** @param {string | null | undefined} s */
const vacio = (s) => s == null || s.trim() === '';

/**
 * Observation that links the movements generated by a purchase.
 * @param {number} compraId
 */
export const etiquetaCompra = (compraId) => `Compra #${compraId}`;

/** @param {ComandoLineaCompra} l */
const validarTipoYProducto = (l) => {
  if (!esTipoLinea(l.tipo)) throw invalido(`Tipo de producto no válido: ${l.tipo == null ? 'null' : l.tipo}`);
  if (l.tipo === 'ROPA') {
    if (vacio(l.descripcion)) throw invalido('La ropa requiere una descripción');
  } else if (l.productoId == null) {
    throw invalido('Seleccione un producto válido');
  }
};

/**
 * Subtotal of a line in cents: cantidad * costo, rounded half-up to the cent.
 * @param {number} cantidad
 * @param {number} costoCentavos
 * @param {Aritmetica} decimal
 * @returns {Centavos}
 */
export const subtotalCentavos = (cantidad, costoCentavos, decimal) =>
  centavos(Number(decimal.escalarMitadArriba(decimal.multiplicar(cantidad, costoCentavos), 0)));

/**
 * Validates a purchase command and computes subtotals and total (in cents).
 * Prices are all-or-nothing: every line priced, or none (purchase "sin precio").
 * @param {ComandoCompra} cmd
 * @param {Aritmetica} decimal
 * @returns {DatosCompra}
 */
export const validarCompra = (cmd, decimal) => {
  if (vacio(cmd.fecha)) throw invalido('La fecha es obligatoria');
  if (cmd.lineas == null || cmd.lineas.length === 0) throw invalido('Debe agregar al menos un artículo');
  for (const l of cmd.lineas) {
    if (l.cantidad == null || l.cantidad <= 0) throw invalido('La cantidad debe ser mayor a cero');
    validarTipoYProducto(l);
  }
  const conPrecio = cmd.lineas.filter((l) => l.costoUnitarioCentavos != null).length;
  const sinPrecio = conPrecio === 0;
  if (!sinPrecio && conPrecio !== cmd.lineas.length) throw invalido(COSTO_OBLIGATORIO);
  let total = 0;
  const lineas = cmd.lineas.map((l) => {
    const cantidad = /** @type {number} */ (l.cantidad);
    /** @type {Centavos | null} */
    let costo = null;
    /** @type {Centavos | null} */
    let subtotal = null;
    if (!sinPrecio) {
      const c = /** @type {number} */ (l.costoUnitarioCentavos);
      if (c < 0) throw invalido(COSTO_OBLIGATORIO);
      costo = centavos(c);
      subtotal = subtotalCentavos(cantidad, costo, decimal);
      total += subtotal;
    }
    return {
      tipo: l.tipo ?? null,
      productoId: l.tipo === 'ROPA' ? null : (l.productoId ?? null),
      descripcion: l.descripcion ?? null,
      cantidad,
      costoUnitarioCentavos: costo,
      subtotalCentavos: subtotal,
    };
  });
  return {
    fecha: /** @type {string} */ (cmd.fecha),
    observacion: cmd.observacion ?? null,
    proveedorId: cmd.proveedorId ?? null,
    numeroFactura: vacio(cmd.numeroFactura) ? null : /** @type {string} */ (cmd.numeroFactura).trim(),
    sinPrecio,
    totalCentavos: sinPrecio ? null : centavos(total),
    lineas,
  };
};

/**
 * Sum of the (non-voided) payments.
 * @param {PagoCompra[]} pagos
 * @returns {Centavos}
 */
export const sumaPagos = (pagos) => centavos(pagos.reduce((acc, p) => acc + p.montoCentavos, 0));

/**
 * Paid amount, balance (never negative) and payment state of a purchase.
 * @param {{ sinPrecio: boolean, totalCentavos: number | null, pagos: PagoCompra[] }} c
 * @returns {ResumenPagos}
 */
export const resumenPagos = (c) => {
  const pagado = sumaPagos(c.pagos);
  const total = c.totalCentavos ?? 0;
  const saldo = centavos(Math.max(0, total - pagado));
  /** @type {EstadoPago} */
  let estadoPago;
  if (c.sinPrecio) estadoPago = 'SIN_PRECIO';
  else if (saldo === 0) estadoPago = 'PAGADA';
  else if (pagado === 0) estadoPago = 'PENDIENTE';
  else estadoPago = 'PARCIAL';
  return { pagadoCentavos: pagado, saldoCentavos: saldo, estadoPago };
};

/**
 * Payment checks against the purchase.
 * @param {ComandoPago} cmd
 * @param {Compra} compra
 * @returns {Omit<DatosPago, 'compraId'>}
 */
export const validarPago = (cmd, compra) => {
  if (vacio(cmd.fecha)) throw invalido('La fecha es obligatoria');
  if (cmd.montoCentavos == null || cmd.montoCentavos <= 0) throw invalido('El monto debe ser mayor a cero');
  if (compra.sinPrecio) throw invalido(PAGO_SIN_PRECIO);
  if (cmd.montoCentavos > resumenPagos(compra).saldoCentavos) throw invalido(PAGO_EXCEDE_SALDO);
  return { fecha: /** @type {string} */ (cmd.fecha), montoCentavos: centavos(cmd.montoCentavos), observacion: cmd.observacion ?? null };
};

/**
 * True when two line sets move exactly the same stock (same products and quantities, any order).
 * @param {{ tipo: string | null, productoId: number | null, cantidad: number | null }[]} a
 * @param {{ tipo: string | null, productoId: number | null, cantidad: number | null }[]} b
 */
export const mismasCantidades = (a, b) => {
  /** @param {typeof a} lineas */
  const resumen = (lineas) => {
    /** @type {Map<string, number>} */
    const m = new Map();
    for (const l of lineas) {
      if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
      const k = `${l.tipo}:${l.productoId}`;
      m.set(k, (m.get(k) ?? 0) + (l.cantidad ?? 0));
    }
    return m;
  };
  const ma = resumen(a);
  const mb = resumen(b);
  if (ma.size !== mb.size) return false;
  for (const [k, v] of ma) if (mb.get(k) !== v) return false;
  return true;
};

/**
 * Distinct non-clothing (tipo, productoId) pairs of some lines, in first-seen order.
 * @param {{ tipo: string | null, productoId: number | null }[]} lineas
 * @returns {{ tipo: TipoProducto, productoId: number }[]}
 */
export const productosDistintos = (lineas) => {
  /** @type {Map<string, { tipo: TipoProducto, productoId: number }>} */
  const mapa = new Map();
  for (const l of lineas) {
    if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
    const k = `${l.tipo}:${l.productoId}`;
    if (!mapa.has(k)) mapa.set(k, { tipo: l.tipo, productoId: l.productoId });
  }
  return [...mapa.values()];
};
