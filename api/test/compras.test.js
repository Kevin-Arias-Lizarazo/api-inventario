// @ts-check
// Purchasing rules (pure domain): invoice/order totals, payment summary and state, payment and
// total checks with the Java 0.001 tolerance, and the Java Double.toString used in messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDominio } from '../src/nucleo/errores.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import {
  validarCompra, validarFactura, completarSubtotales, sumaPagos, resumenPagos, validarPago,
  validarTotalContraPagado, dobleJava, productosDistintos, etiquetaCompra,
} from '../src/modulos/compras/dominio.js';
import { validarOrden, completarOrden } from '../src/modulos/ordenes-compra/dominio.js';

const decimal = crearDecimal();

/**
 * @param {() => unknown} fn
 * @param {string} mensaje
 */
const lanza = (fn, mensaje) =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === 'invalido');

/** @param {number[]} montos */
const pagos = (...montos) => montos.map((monto, i) => ({ id: i + 1, facturaId: 1, fecha: '2026-08-15', monto, observacion: null }));

test('completarSubtotales: exact subtotals and total (no binary float noise)', () => {
  const { lineas, total } = completarSubtotales([
    { tipo: 'MATERIAL', productoId: 1, cantidad: 10, costoUnitario: 5000 },
    { tipo: 'ROPA', descripcion: 'Overol', cantidad: 3, costoUnitario: 0.1 },
    { tipo: 'EPP', productoId: 2, cantidad: 1, costoUnitario: 0.2 },
  ], decimal);
  assert.deepEqual(lineas.map((l) => l.subtotal), [50000, 0.3, 0.2]);
  assert.equal(total, 50000.5); // Java double arithmetic would give 50000.50000000001
  assert.equal(lineas[1].productoId, null);
});

test('resumenPagos: PENDIENTE without payments, saldo = total', () => {
  assert.deepEqual(resumenPagos(50000, [], decimal), { totalPagado: 0, saldo: 50000, estadoPago: 'PENDIENTE' });
  assert.deepEqual(resumenPagos(null, [], decimal), { totalPagado: 0, saldo: 0, estadoPago: 'PENDIENTE' });
});

test('resumenPagos: PARCIAL, then PAGADA (test-api.mjs flow)', () => {
  assert.deepEqual(resumenPagos(50000, pagos(20000), decimal), { totalPagado: 20000, saldo: 30000, estadoPago: 'PARCIAL' });
  assert.deepEqual(resumenPagos(50000, pagos(20000, 30000), decimal), { totalPagado: 50000, saldo: 0, estadoPago: 'PAGADA' });
});

test('resumenPagos: exact sums and the 0.001 tolerance', () => {
  assert.equal(resumenPagos(0.3, pagos(0.1, 0.2), decimal).estadoPago, 'PAGADA');
  assert.equal(resumenPagos(100, pagos(99.999), decimal).estadoPago, 'PAGADA'); // saldo 0.001 <= 0.001
  const casi = resumenPagos(100, pagos(99.998), decimal);
  assert.equal(casi.estadoPago, 'PARCIAL');
  assert.equal(casi.saldo, 0.002);
  assert.equal(resumenPagos(100, [{ ...pagos(1)[0], monto: null }], decimal).estadoPago, 'PENDIENTE');
});

test('sumaPagos is exact', () => {
  assert.equal(sumaPagos(pagos(0.1, 0.2), decimal), '0.3');
});

test('validarPago: Java order and messages; excess beyond 0.001 is rejected', () => {
  lanza(() => validarPago({ fecha: ' ', monto: 1 }, 100, '0', decimal), 'La fecha es obligatoria');
  lanza(() => validarPago({ fecha: '2026-08-15', monto: 0 }, 100, '0', decimal), 'El monto debe ser mayor a cero');
  lanza(() => validarPago({ fecha: '2026-08-15', monto: null }, 100, '0', decimal), 'El monto debe ser mayor a cero');
  lanza(() => validarPago({ fecha: '2026-08-15', monto: 999999 }, 50000, '20000', decimal), 'El pago excede el saldo pendiente');
  lanza(() => validarPago({ fecha: '2026-08-15', monto: 30000.002 }, 50000, '20000', decimal), 'El pago excede el saldo pendiente');
  assert.deepEqual(validarPago({ fecha: '2026-08-15', monto: 30000.001 }, 50000, '20000', decimal),
    { fecha: '2026-08-15', monto: 30000.001, observacion: null });
  assert.doesNotThrow(() => validarPago({ fecha: '2026-08-15', monto: 0.2 }, 0.3, '0.1', decimal));
});

test('validarTotalContraPagado: the new total cannot drop below what was paid (Java message)', () => {
  lanza(() => validarTotalContraPagado(10000, '20000', decimal), 'El total no puede ser menor a lo ya pagado (20000.0) de la factura');
  lanza(() => validarTotalContraPagado(1, '12500000', decimal), 'El total no puede ser menor a lo ya pagado (1.25E7) de la factura');
  assert.doesNotThrow(() => validarTotalContraPagado(19999.999, '20000', decimal));
});

test('dobleJava mirrors Java Double.toString', () => {
  assert.equal(dobleJava(0), '0.0');
  assert.equal(dobleJava(20000), '20000.0');
  assert.equal(dobleJava(0.5), '0.5');
  assert.equal(dobleJava(1234.56), '1234.56');
  assert.equal(dobleJava(1e7), '1.0E7');
  assert.equal(dobleJava(12345678.9), '1.23456789E7');
  assert.equal(dobleJava(0.0001), '1.0E-4');
});

test('validarCompra / validarFactura: Java order and messages', () => {
  lanza(() => validarCompra({ fecha: '', lineas: [] }), 'La fecha es obligatoria');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [] }), 'Debe agregar al menos un artículo');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 0 }] }), 'La cantidad debe ser mayor a cero');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: null, cantidad: 1 }] }), 'Tipo de producto no válido: null');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'ROPA', cantidad: 1 }] }), 'La ropa requiere una descripción');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'EPP', cantidad: 1 }] }), 'Seleccione un producto válido');
  lanza(() => validarFactura({ fecha: '2026-08-12', lineas: [{ tipo: 'EPP', productoId: 1, cantidad: 1, costoUnitario: -1 }] }),
    'El costo unitario es obligatorio y no puede ser negativo');
  const d = validarCompra({ fecha: '2026-08-12', proveedorId: 3, lineas: [{ tipo: 'ROPA', descripcion: 'Overol', cantidad: 4 }] });
  assert.deepEqual(d, { fecha: '2026-08-12', observacion: null, proveedorId: 3, facturaId: null, lineas: [{ tipo: 'ROPA', productoId: null, descripcion: 'Overol', cantidad: 4 }] });
});

test('productosDistintos skips clothing and de-duplicates (Java recalcularCostos)', () => {
  assert.deepEqual(productosDistintos([
    { tipo: 'MATERIAL', productoId: 1 }, { tipo: 'ROPA', productoId: null }, { tipo: 'MATERIAL', productoId: 1 }, { tipo: 'EPP', productoId: 1 },
  ]), [{ tipo: 'MATERIAL', productoId: 1 }, { tipo: 'EPP', productoId: 1 }]);
  assert.equal(etiquetaCompra(7), 'Compra #7');
});

test('ordenes de compra: Java validation and exact totals', () => {
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 0, costoUnitario: 1, descripcion: 'x' }] }), 'La cantidad debe ser mayor a cero');
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 1, costoUnitario: null, descripcion: 'x' }] }), 'El costo unitario es obligatorio');
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 1, costoUnitario: 1, descripcion: ' ' }] }), 'La descripción es obligatoria');
  const { lineas, total } = completarOrden(validarOrden({
    fecha: '2026-08-15',
    lineas: [{ tipo: 'MATERIAL', productoId: 1, descripcion: 'mat', cantidad: 2, costoUnitario: 1500 }, { descripcion: 'y', cantidad: 3, costoUnitario: 0.1 }],
  }), decimal);
  assert.equal(total, 3000.3);
  assert.deepEqual(lineas.map((l) => l.subtotal), [3000, 0.3]);
});
