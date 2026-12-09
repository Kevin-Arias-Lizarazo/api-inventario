// @ts-check
// Purchases (C6: the purchase is the supplier invoice). Pure rules (cents, rounding, payment
// state) and the use cases over a real in-memory database with a fake inventory port:
// create -> stock + last cost, edit re-applies, payments vs balance, void blocked by payments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { ErrorDominio } from '../src/nucleo/errores.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import {
  validarCompra, subtotalCentavos, resumenPagos, validarPago, mismasCantidades, productosDistintos, etiquetaCompra,
  COSTO_OBLIGATORIO, PAGO_EXCEDE_SALDO, PAGO_SIN_PRECIO, ANULE_PAGOS, TOTAL_MENOR_QUE_PAGADO, COMPRA_MIGRADA,
} from '../src/modulos/compras/dominio.js';
import { aComandoCompra, CompraEntrada, PagoEntrada } from '../src/modulos/compras/esquemas.js';
import { MONTO_ENTERO } from '../src/nucleo/dinero.js';
import { crearRepositorioCompras } from '../src/modulos/compras/repositorio.js';
import { crearCasosCompras } from '../src/modulos/compras/casos-de-uso.js';
import { validarOrden, completarOrden } from '../src/modulos/ordenes-compra/dominio.js';

const decimal = crearDecimal();
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

/**
 * @param {() => unknown} fn
 * @param {string} mensaje
 * @param {string} [tipo]
 */
const lanza = (fn, mensaje, tipo = 'invalido') =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === tipo);

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = /** @type {any} */ ({
  actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: null },
  origen: { ip: null, requestId: 'test', ruta: 'test' },
});

/** @param {number} n */
const c = (n) => /** @type {import('../src/nucleo/tipos.js').Centavos} */ (n);

// ---- Pure rules ----

test('money input (C5): integer cents only, integer text accepted, "" -> null', () => {
  /** @param {unknown} monto */
  const monto = (monto) => PagoEntrada.parse({ monto }).monto;
  assert.equal(monto(500025), 500025);
  assert.equal(monto('500025'), 500025);
  assert.equal(monto(' 10 '), 10);
  assert.equal(monto(0), 0);
  assert.equal(monto(''), null);
  assert.equal(monto(null), null);
  assert.equal(monto(undefined), undefined);
  /** @param {unknown} v */
  const rechaza = (v) => {
    const r = PagoEntrada.safeParse({ monto: v });
    assert.equal(r.success, false);
    assert.equal(r.error?.issues[0].message, MONTO_ENTERO);
  };
  rechaza(5000.25);
  rechaza('5000.25');
  rechaza(1e-7);
  rechaza('1e3');
  rechaza('abc');
  rechaza(Number.MAX_SAFE_INTEGER + 2);
  rechaza(true);
});

test('subtotalCentavos rounds half-up to the cent', () => {
  assert.equal(subtotalCentavos(3, 33, decimal), 99);
  assert.equal(subtotalCentavos(1.5, 333, decimal), 500); // 499.5 -> 500
  assert.equal(subtotalCentavos(2.5, 1, decimal), 3); // half-up, not half-even (2)
});

test('validarCompra: totals in cents, all-or-nothing prices and Java messages', () => {
  lanza(() => validarCompra({ fecha: '', lineas: [] }, decimal), 'La fecha es obligatoria');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [] }, decimal), 'Debe agregar al menos un artículo');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 0 }] }, decimal), 'La cantidad debe ser mayor a cero');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: null, cantidad: 1 }] }, decimal), 'Tipo de producto no válido: null');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'ROPA', cantidad: 1 }] }, decimal), 'La ropa requiere una descripción');
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'EPP', cantidad: 1 }] }, decimal), 'Seleccione un producto válido');
  lanza(() => validarCompra({
    fecha: '2026-08-12',
    lineas: [{ tipo: 'EPP', productoId: 1, cantidad: 1, costoUnitarioCentavos: 100 }, { tipo: 'EPP', productoId: 2, cantidad: 1 }],
  }, decimal), COSTO_OBLIGATORIO);
  lanza(() => validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'EPP', productoId: 1, cantidad: 1, costoUnitarioCentavos: -1 }] }, decimal), COSTO_OBLIGATORIO);

  const d = validarCompra({
    fecha: '2026-08-12', numeroFactura: ' F-1 ', proveedorId: 3,
    lineas: [
      { tipo: 'MATERIAL', productoId: 1, cantidad: 10, costoUnitarioCentavos: 500000 },
      { tipo: 'ROPA', descripcion: 'Overol', cantidad: 3, costoUnitarioCentavos: 10 },
    ],
  }, decimal);
  assert.equal(d.numeroFactura, 'F-1');
  assert.equal(d.sinPrecio, false);
  assert.deepEqual(d.lineas.map((l) => l.subtotalCentavos), [5000000, 30]);
  assert.equal(d.totalCentavos, 5000030);

  const sp = validarCompra({ fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 2 }] }, decimal);
  assert.equal(sp.sinPrecio, true);
  assert.equal(sp.totalCentavos, null);
});

test('resumenPagos: PENDIENTE, PARCIAL, PAGADA and SIN_PRECIO (exact cents)', () => {
  /** @param {number[]} montos */
  const pagos = (...montos) => montos.map((m, i) => ({ id: i + 1, compraId: 1, fecha: '2026-08-15', montoCentavos: c(m), observacion: null }));
  assert.deepEqual(resumenPagos({ sinPrecio: false, totalCentavos: 5000000, pagos: [] }),
    { pagadoCentavos: 0, saldoCentavos: 5000000, estadoPago: 'PENDIENTE' });
  assert.deepEqual(resumenPagos({ sinPrecio: false, totalCentavos: 5000000, pagos: pagos(2000000) }),
    { pagadoCentavos: 2000000, saldoCentavos: 3000000, estadoPago: 'PARCIAL' });
  assert.equal(resumenPagos({ sinPrecio: false, totalCentavos: 30, pagos: pagos(10, 20) }).estadoPago, 'PAGADA');
  assert.equal(resumenPagos({ sinPrecio: false, totalCentavos: 0, pagos: [] }).estadoPago, 'PAGADA');
  assert.equal(resumenPagos({ sinPrecio: true, totalCentavos: null, pagos: [] }).estadoPago, 'SIN_PRECIO');
});

test('validarPago: order and messages', () => {
  const compra = /** @type {import('../src/modulos/compras/dominio.js').Compra} */ ({
    id: 1, fecha: '2026-08-15', observacion: null, proveedor: null, numeroFactura: null, sinPrecio: false,
    totalCentavos: c(5000000), lineas: [], notasMigracion: [], migradaDeFacturaId: null,
    pagos: [{ id: 1, compraId: 1, fecha: '2026-08-15', montoCentavos: c(2000000), observacion: null }],
  });
  lanza(() => validarPago({ fecha: ' ', montoCentavos: 1 }, compra), 'La fecha es obligatoria');
  lanza(() => validarPago({ fecha: '2026-08-15', montoCentavos: 0 }, compra), 'El monto debe ser mayor a cero');
  lanza(() => validarPago({ fecha: '2026-08-15', montoCentavos: 3000001 }, compra), PAGO_EXCEDE_SALDO);
  lanza(() => validarPago({ fecha: '2026-08-15', montoCentavos: 1 }, { ...compra, sinPrecio: true }), PAGO_SIN_PRECIO);
  assert.deepEqual(validarPago({ fecha: '2026-08-15', montoCentavos: 3000000 }, compra),
    { fecha: '2026-08-15', montoCentavos: 3000000, observacion: null });
});

test('mismasCantidades / productosDistintos / etiquetaCompra', () => {
  assert.equal(mismasCantidades(
    [{ tipo: 'MATERIAL', productoId: 1, cantidad: 2 }, { tipo: 'MATERIAL', productoId: 1, cantidad: 3 }, { tipo: 'ROPA', productoId: null, cantidad: 9 }],
    [{ tipo: 'MATERIAL', productoId: 1, cantidad: 5 }],
  ), true);
  assert.equal(mismasCantidades([{ tipo: 'MATERIAL', productoId: 1, cantidad: 2 }], [{ tipo: 'MATERIAL', productoId: 1, cantidad: 3 }]), false);
  assert.deepEqual(productosDistintos([
    { tipo: 'MATERIAL', productoId: 1 }, { tipo: 'ROPA', productoId: null }, { tipo: 'MATERIAL', productoId: 1 }, { tipo: 'EPP', productoId: 1 },
  ]), [{ tipo: 'MATERIAL', productoId: 1 }, { tipo: 'EPP', productoId: 1 }]);
  assert.equal(etiquetaCompra(7), 'Compra #7');
});

test('esquemas: PUT body echoing computed fields maps to a command in cents', () => {
  const dto = CompraEntrada.parse({
    id: 9, proveedor: { id: 4, nombre: 'X' }, numeroFactura: 'F-9', fecha: '2026-08-15', total: 1, saldo: 1, estadoPago: 'PAGADA',
    pagos: [], notasMigracion: [], lineas: [{ id: 1, tipo: 'MATERIAL', productoId: 2, producto: { id: 2 }, cantidad: '3', costoUnitario: '150050', subtotal: 1 }],
  });
  const cmd = aComandoCompra(dto);
  assert.equal(cmd.proveedorId, 4);
  assert.deepEqual(cmd.lineas, [{ tipo: 'MATERIAL', productoId: 2, descripcion: null, cantidad: 3, costoUnitarioCentavos: 150050 }]);
});

// ---- Use cases over a real database ----

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec("INSERT INTO materiales (id, nombre) VALUES (1, 'Cemento'), (2, 'Arena'); INSERT INTO proveedores (id, nombre) VALUES (1, 'Ferretería');");
  const bd = drizzle({ client: sqlite, schema: esquema });

  /** @type {Map<string, number>} */
  const stock = new Map();
  /** @type {Map<string, number | null>} */
  const costos = new Map();
  /** @type {{ k: string, cantidad: number, etiqueta: string, anulado: boolean }[]} */
  const movimientos = [];
  /** @type {Set<number>} */
  const conDevoluciones = new Set();

  const casos = crearCasosCompras({
    repo: crearRepositorioCompras(bd),
    devoluciones: { tienePorCompra: (id) => conDevoluciones.has(id) },
    inventario: {
      verificarProducto: () => {},
      registrarMovimientoEnTx: (tipo, id, d) => {
        const k = `${tipo}:${id}`;
        movimientos.push({ k, cantidad: d.cantidad, etiqueta: d.observacion, anulado: false });
        stock.set(k, (stock.get(k) ?? 0) + d.cantidad);
      },
      anularConEtiquetaEnTx: (tipo, id, etiqueta) => {
        const k = `${tipo}:${id}`;
        const lista = movimientos.filter((m) => m.k === k && m.etiqueta === etiqueta && !m.anulado);
        for (const m of lista) {
          m.anulado = true;
          stock.set(k, (stock.get(k) ?? 0) - m.cantidad);
        }
        return lista.length;
      },
      actualizarUltimoCostoEnTx: (tipo, id, costo) => { costos.set(`${tipo}:${id}`, costo); },
    },
    costos: { recalcularPromedioEnTx: () => {} },
    decimal,
    reloj: { ahoraIso: () => '2026-08-20T10:00:00Z' },
    transaccion: (fn) => sqlite.transaction(fn)(),
    auditor: { registrar: () => {} },
    notificador: { publicar: () => {} },
  });
  return { casos, stock, costos, movimientos, conDevoluciones, sqlite };
};

/**
 * A purchase as migration 0007 creates it from an invoice without purchase: priced lines, one
 * payment and NO stock movements.
 * @param {import('better-sqlite3').Database} sqlite
 */
const insertarMigrada = (sqlite) => {
  sqlite.exec(`
    INSERT INTO compras (id, fecha, proveedor_id, numero_factura, total_centavos, sin_precio, migrada_de_factura_id)
      VALUES (50, '2026-02-01', 1, 'F-2', 150075, 0, 2);
    INSERT INTO lineas_compras (compra_id, tipo, producto_id, cantidad, costo_unitario_centavos, subtotal_centavos)
      VALUES (50, 'MATERIAL', 1, 3, 50025, 150075);
    INSERT INTO pagos_compra (compra_id, fecha, monto_centavos) VALUES (50, '2026-02-02', 50000);
  `);
  return 50;
};

test('create: stock goes in, last cost = line price, total in cents, product name joined', () => {
  const { casos, stock, costos } = preparar();
  const v = casos.compras.crear({
    fecha: '2026-08-12', proveedorId: 1, numeroFactura: 'F-100',
    lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 10, costoUnitarioCentavos: 500025 }],
  }, CTX);
  assert.equal(stock.get('MATERIAL:1'), 10);
  assert.equal(costos.get('MATERIAL:1'), 500025);
  assert.equal(v.totalCentavos, 5000250);
  assert.equal(v.estadoPago, 'PENDIENTE');
  assert.equal(v.saldoCentavos, 5000250);
  assert.deepEqual(v.lineas[0].producto, { id: 1, nombre: 'Cemento' });
  assert.equal(v.proveedor?.nombre, 'Ferretería');
});

test('edit re-applies movements and recomputes the last cost', () => {
  const { casos, stock, costos, movimientos } = preparar();
  const v = casos.compras.crear({ fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 10, costoUnitarioCentavos: 500000 }] }, CTX);
  const e = casos.compras.actualizar(v.id, {
    fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 4, costoUnitarioCentavos: 450000 }],
  }, CTX);
  assert.equal(stock.get('MATERIAL:1'), 4);
  assert.equal(movimientos.filter((m) => m.etiqueta === `Compra #${v.id}` && !m.anulado).length, 1);
  assert.equal(costos.get('MATERIAL:1'), 450000);
  assert.equal(e.totalCentavos, 1800000);
});

test('edit of prices only keeps the movements even when the stock was already consumed', () => {
  const { casos, stock, costos, movimientos } = preparar();
  const v = casos.compras.crear({ fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 100, costoUnitarioCentavos: 100000 }] }, CTX);
  const antes = movimientos.length;
  const e = casos.compras.actualizar(v.id, {
    fecha: '2026-08-12', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 100, costoUnitarioCentavos: 120000 }],
  }, CTX);
  assert.equal(movimientos.length, antes);
  assert.equal(movimientos.filter((m) => m.anulado).length, 0);
  assert.equal(stock.get('MATERIAL:1'), 100);
  assert.equal(costos.get('MATERIAL:1'), 120000);
  assert.equal(e.totalCentavos, 12000000);
});

test('payments: balance, over-balance 400, total below paid 409, void blocked until payments are voided', () => {
  const { casos, stock, costos } = preparar();
  const v = casos.compras.crear({ fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 2, cantidad: 1, costoUnitarioCentavos: 5000000 }] }, CTX);
  const p1 = casos.pagos.crear(v.id, { fecha: '2026-08-15', montoCentavos: 2000000 }, CTX);
  let actual = casos.compras.obtener(v.id);
  assert.equal(actual.estadoPago, 'PARCIAL');
  assert.equal(actual.saldoCentavos, 3000000);
  lanza(() => casos.pagos.crear(v.id, { fecha: '2026-08-15', montoCentavos: 99999900 }, CTX), PAGO_EXCEDE_SALDO);
  lanza(() => casos.compras.actualizar(v.id, {
    fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 2, cantidad: 1, costoUnitarioCentavos: 100 }],
  }, CTX), TOTAL_MENOR_QUE_PAGADO, 'conflicto');
  const p2 = casos.pagos.crear(v.id, { fecha: '2026-08-16', montoCentavos: 3000000 }, CTX);
  actual = casos.compras.obtener(v.id);
  assert.equal(actual.estadoPago, 'PAGADA');
  assert.equal(actual.saldoCentavos, 0);

  lanza(() => casos.compras.anular(v.id, CTX), ANULE_PAGOS, 'conflicto');
  casos.pagos.anular(p1.id, CTX);
  casos.pagos.anular(p2.id, CTX);
  lanza(() => casos.pagos.anular(p2.id, CTX), 'Pago no encontrado', 'no-encontrado');
  casos.compras.anular(v.id, CTX);
  assert.equal(stock.get('MATERIAL:2'), 0);
  assert.equal(costos.get('MATERIAL:2'), null);
  lanza(() => casos.compras.obtener(v.id), 'Compra no encontrada', 'no-encontrado');
});

test('sin precio: no payments until the prices are filled in; prices cannot be removed later', () => {
  const { casos, stock } = preparar();
  const v = casos.compras.crear({ fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 3 }] }, CTX);
  assert.equal(v.estadoPago, 'SIN_PRECIO');
  assert.equal(stock.get('MATERIAL:1'), 3);
  lanza(() => casos.pagos.crear(v.id, { fecha: '2026-08-15', montoCentavos: 100 }, CTX), PAGO_SIN_PRECIO);
  const conPrecio = casos.compras.actualizar(v.id, {
    fecha: '2026-08-15', numeroFactura: 'F-7', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 3, costoUnitarioCentavos: 1000 }],
  }, CTX);
  assert.equal(conPrecio.sinPrecio, false);
  assert.equal(conPrecio.estadoPago, 'PENDIENTE');
  assert.equal(conPrecio.totalCentavos, 3000);
  assert.equal(stock.get('MATERIAL:1'), 3);
  lanza(() => casos.compras.actualizar(v.id, { fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 3 }] }, CTX), COSTO_OBLIGATORIO);
});

test('with returns only prices may change (stock untouched); voiding stays blocked', () => {
  const { casos, stock, conDevoluciones } = preparar();
  const v = casos.compras.crear({ fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 5, costoUnitarioCentavos: 100 }] }, CTX);
  conDevoluciones.add(v.id);
  lanza(() => casos.compras.actualizar(v.id, {
    fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 4, costoUnitarioCentavos: 100 }],
  }, CTX), 'No se puede modificar una compra con devoluciones', 'conflicto');
  const e = casos.compras.actualizar(v.id, {
    fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 5, costoUnitarioCentavos: 200 }],
  }, CTX);
  assert.equal(e.totalCentavos, 1000);
  assert.equal(stock.get('MATERIAL:1'), 5);
  lanza(() => casos.compras.anular(v.id, CTX), 'No se puede eliminar una compra con devoluciones', 'conflicto');
});

test('C05: editing only the prices of a migrated purchase leaves the stock untouched', () => {
  const { casos, sqlite, stock, movimientos, costos } = preparar();
  const id = insertarMigrada(sqlite);
  const e = casos.compras.actualizar(id, {
    fecha: '2026-02-01', proveedorId: 1, numeroFactura: 'F-2',
    lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 3, costoUnitarioCentavos: 60000 }],
  }, CTX);
  assert.equal(e.totalCentavos, 180000);
  assert.equal(e.estadoPago, 'PARCIAL');
  assert.equal(e.migradaDeFacturaId, 2);
  assert.equal(movimientos.length, 0, 'no INGRESO and no compensation');
  assert.equal(stock.get('MATERIAL:1'), undefined);
  assert.equal(costos.get('MATERIAL:1'), 60000, 'the last cost still follows the invoice price');
});

test('C05: changing products or quantities of a migrated purchase is a 409; voiding it moves no stock', () => {
  const { casos, sqlite, stock, movimientos } = preparar();
  const id = insertarMigrada(sqlite);
  /** @param {import('../src/modulos/compras/dominio.js').ComandoLineaCompra[]} lineas */
  const editar = (lineas) => () => casos.compras.actualizar(id, { fecha: '2026-02-01', lineas }, CTX);
  lanza(editar([{ tipo: 'MATERIAL', productoId: 1, cantidad: 4, costoUnitarioCentavos: 50025 }]), COMPRA_MIGRADA, 'conflicto');
  lanza(editar([{ tipo: 'MATERIAL', productoId: 2, cantidad: 3, costoUnitarioCentavos: 50025 }]), COMPRA_MIGRADA, 'conflicto');
  lanza(editar([
    { tipo: 'MATERIAL', productoId: 1, cantidad: 3, costoUnitarioCentavos: 50025 },
    { tipo: 'MATERIAL', productoId: 2, cantidad: 1, costoUnitarioCentavos: 100 },
  ]), COMPRA_MIGRADA, 'conflicto');
  assert.equal(movimientos.length, 0);

  // Payments first (C6), then the purchase: no compensating movement is written.
  casos.pagos.anular(casos.compras.obtener(id).pagos[0].id, CTX);
  casos.compras.anular(id, CTX);
  assert.equal(movimientos.length, 0);
  assert.equal(stock.get('MATERIAL:1'), undefined);
  lanza(() => casos.compras.obtener(id), 'Compra no encontrada', 'no-encontrado');
});

test('paged listing: estadoPago, conSaldo and numeroFactura filters', () => {
  const { casos } = preparar();
  const a = casos.compras.crear({ fecha: '2026-08-15', numeroFactura: 'A-1', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 1, costoUnitarioCentavos: 1000 }] }, CTX);
  const b = casos.compras.crear({ fecha: '2026-08-15', numeroFactura: 'B-1', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 1, costoUnitarioCentavos: 1000 }] }, CTX);
  casos.pagos.crear(b.id, { fecha: '2026-08-15', montoCentavos: 1000 }, CTX);
  const s = casos.compras.crear({ fecha: '2026-08-15', lineas: [{ tipo: 'MATERIAL', productoId: 1, cantidad: 1 }] }, CTX);
  /** @param {Record<string, string>} filtros */
  const ids = (filtros) => casos.compras.paginar({ pagina: 0, tamano: 50, q: null, orden: null, dir: null, filtros }).contenido.map((x) => x.id);
  assert.deepEqual(ids({ estadoPago: 'PENDIENTE' }), [a.id]);
  assert.deepEqual(ids({ estadoPago: 'PAGADA' }), [b.id]);
  assert.deepEqual(ids({ estadoPago: 'SIN_PRECIO' }), [s.id]);
  assert.deepEqual(ids({ conSaldo: 'true' }), [a.id]);
  assert.deepEqual(ids({ numeroFactura: 'b-' }), [b.id]);
});

// ---- Purchase orders (kept here: same purchasing area) ----

test('ordenes de compra: Java validation, totals in cents (subtotal half-up)', () => {
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 0, costoUnitario: 1, descripcion: 'x' }] }), 'La cantidad debe ser mayor a cero');
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 1, costoUnitario: null, descripcion: 'x' }] }), 'El costo unitario es obligatorio');
  lanza(() => validarOrden({ fecha: '2026-08-15', lineas: [{ cantidad: 1, costoUnitario: 1, descripcion: ' ' }] }), 'La descripción es obligatoria');
  const { lineas, total } = completarOrden(validarOrden({
    fecha: '2026-08-15',
    lineas: [{ tipo: 'MATERIAL', productoId: 1, descripcion: 'mat', cantidad: 2, costoUnitario: 150000 }, { descripcion: 'y', cantidad: 3, costoUnitario: 10 }],
  }), decimal);
  assert.equal(total, 300030);
  assert.deepEqual(lineas.map((l) => l.subtotal), [300000, 30]);
  // Fractional quantities (defensive): the subtotal is rounded half-up to the cent.
  const fraccion = completarOrden([{ descripcion: 'z', cantidad: 1.5, costoUnitario: 333 }], decimal);
  assert.deepEqual([fraccion.lineas[0].subtotal, fraccion.total], [500, 500]);
});
