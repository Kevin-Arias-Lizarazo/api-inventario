// @ts-check
// Migration 0007 (C6): facturas merged into compras. Builds a database with 0000-0006, inserts
// the legacy cases (purchase + invoice, invoice without purchase, purchase without invoice,
// voided and half-voided pairs, payments), applies 0007 and checks the result; then re-runs the
// data statements to prove they are idempotent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readdirSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const ARCHIVO_0007 = path.join(DIR, '0007_compras_unificadas.sql');

const preparar = () => {
  const reloj = crearRelojSistema('America/Bogota');
  const sqlite = new Database(':memory:');
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'migracion-compras-'));
  try {
    for (const f of readdirSync(DIR).filter((x) => /^000[0-6]_.*\.sql$/.test(x))) copyFileSync(path.join(DIR, f), path.join(tmp, f));
    migrar(sqlite, tmp, reloj);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  sqlite.exec(`
    INSERT INTO proveedores (id, nombre) VALUES (1, 'Ferretería');
    INSERT INTO materiales (id, nombre, stock) VALUES (1, 'Cemento', 10), (2, 'Arena', 12);

    -- Case 1: purchase 1 <-> invoice 1 (quantity of Arena differs; clothing matched by description).
    INSERT INTO compras (id, fecha, observacion, factura_id, proveedor_id) VALUES (1, '2026-01-10', NULL, 1, NULL);
    INSERT INTO lineas_compras (compra_id, tipo, producto_id, descripcion, cantidad) VALUES
      (1, 'MATERIAL', 1, NULL, 10), (1, 'MATERIAL', 2, NULL, 5), (1, 'ROPA', NULL, 'Overol', 2);
    INSERT INTO facturas (id, numero, fecha, observacion, compra_id, total, proveedor_id) VALUES (1, 'F-1', '2026-01-10', 'Factura uno', 1, 60000.5, 1);
    INSERT INTO lineas_facturas (factura_id, tipo, producto_id, descripcion, cantidad, costo_unitario, subtotal) VALUES
      (1, 'MATERIAL', 1, NULL, 10, 5000.05, 50000.5), (1, 'MATERIAL', 2, NULL, 4, 2500, 10000), (1, 'ROPA', NULL, 'overol ', 2, 1000, 2000);
    INSERT INTO pagos_factura (id, factura_id, fecha, monto, observacion, anulado_en, anulado_por, motivo_anulacion) VALUES
      (1, 1, '2026-01-11', 20000, 'abono', NULL, NULL, NULL),
      (2, 1, '2026-01-12', 100, 'error', '2026-01-12T10:00:00Z', 'admin', 'Anulado por el usuario');

    -- Case 2: invoice 2 without purchase (+ payment).
    INSERT INTO facturas (id, numero, fecha, compra_id, total, proveedor_id) VALUES (2, 'F-2', '2026-02-01', NULL, 1500.75, 1);
    INSERT INTO lineas_facturas (factura_id, tipo, producto_id, cantidad, costo_unitario, subtotal) VALUES (2, 'MATERIAL', 1, 3, 500.25, 1500.75);
    INSERT INTO pagos_factura (id, factura_id, fecha, monto) VALUES (3, 2, '2026-02-02', 500);

    -- Case 2, voided: invoice 3 voided, without purchase.
    INSERT INTO facturas (id, numero, fecha, compra_id, total, anulado_en, anulado_por, motivo_anulacion)
      VALUES (3, 'F-3', '2026-02-05', NULL, 100, '2026-02-06T00:00:00Z', 'admin', 'Anulado por el usuario');
    INSERT INTO lineas_facturas (factura_id, tipo, producto_id, cantidad, costo_unitario, subtotal) VALUES (3, 'MATERIAL', 2, 1, 100, 100);

    -- Case 3: purchase 2 without invoice.
    INSERT INTO compras (id, fecha, factura_id) VALUES (2, '2026-03-01', NULL);
    INSERT INTO lineas_compras (compra_id, tipo, producto_id, cantidad) VALUES (2, 'MATERIAL', 2, 7);

    -- Both voided and linked: purchase 3 <-> invoice 4.
    INSERT INTO compras (id, fecha, factura_id, anulado_en, anulado_por, motivo_anulacion) VALUES (3, '2026-03-05', 4, '2026-03-06T00:00:00Z', 'admin', 'x');
    INSERT INTO lineas_compras (compra_id, tipo, producto_id, cantidad) VALUES (3, 'MATERIAL', 1, 1);
    INSERT INTO facturas (id, numero, fecha, compra_id, total, anulado_en, anulado_por, motivo_anulacion) VALUES (4, 'F-4', '2026-03-05', 3, 200, '2026-03-06T00:00:00Z', 'admin', 'x');
    INSERT INTO lineas_facturas (factura_id, tipo, producto_id, cantidad, costo_unitario, subtotal) VALUES (4, 'MATERIAL', 1, 1, 200, 200);

    -- Purchase 4 voided (its invoice 5 was unlinked and stays live): not the same document anymore.
    INSERT INTO compras (id, fecha, factura_id, anulado_en, anulado_por, motivo_anulacion) VALUES (4, '2026-04-01', 5, '2026-04-02T00:00:00Z', 'admin', 'x');
    INSERT INTO lineas_compras (compra_id, tipo, producto_id, cantidad) VALUES (4, 'MATERIAL', 2, 2);
    INSERT INTO facturas (id, numero, fecha, compra_id, total) VALUES (5, 'F-5', '2026-04-01', NULL, 300);
    INSERT INTO lineas_facturas (factura_id, tipo, producto_id, cantidad, costo_unitario, subtotal) VALUES (5, 'MATERIAL', 2, 2, 150, 300);
  `);

  assert.deepEqual(migrar(sqlite, DIR, reloj).slice(0, 1), ['0007_compras_unificadas']);
  return sqlite;
};

/** @param {import('better-sqlite3').Database} db @param {string} q @param {...unknown} a */
const uno = (db, q, ...a) => /** @type {any} */ (db.prepare(q).get(...a));
/** @param {import('better-sqlite3').Database} db @param {string} q @param {...unknown} a */
const todos = (db, q, ...a) => /** @type {any[]} */ (db.prepare(q).all(...a));

test('case 1: the invoice data and payments move into its purchase; quantities stay the purchase\'s', () => {
  const db = preparar();
  const c = uno(db, 'SELECT * FROM compras WHERE id = 1');
  assert.equal(c.numero_factura, 'F-1');
  assert.equal(c.total_centavos, 6000050);
  assert.equal(c.sin_precio, 0);
  assert.equal(c.proveedor_id, 1);
  assert.equal(c.observacion, 'Factura uno');
  assert.equal(c.migrada_de_factura_id, null);

  const lineas = todos(db, 'SELECT cantidad, costo_unitario_centavos AS costo, subtotal_centavos AS subtotal FROM lineas_compras WHERE compra_id = 1 ORDER BY id');
  assert.deepEqual(lineas, [
    { cantidad: 10, costo: 500005, subtotal: 5000050 },
    { cantidad: 5, costo: 250000, subtotal: 1250000 },
    { cantidad: 2, costo: 100000, subtotal: 200000 },
  ]);

  const notas = todos(db, 'SELECT factura_id, nota FROM migracion_compras_notas WHERE compra_id = 1');
  assert.equal(notas.length, 1);
  assert.equal(notas[0].factura_id, 1);
  assert.match(notas[0].nota, /MATERIAL #2 tiene cantidad 5 en la compra y 4 en la factura/);

  const pagos = todos(db, 'SELECT monto_centavos, migrado_de_pago_id, anulado_en FROM pagos_compra WHERE compra_id = 1 ORDER BY id');
  assert.deepEqual(pagos.map((p) => [p.monto_centavos, p.migrado_de_pago_id, p.anulado_en != null]), [[2000000, 1, false], [10000, 2, true]]);
});

test('case 2: an invoice without purchase becomes a new purchase, without stock movements', () => {
  const db = preparar();
  const c = uno(db, 'SELECT * FROM compras WHERE migrada_de_factura_id = 2');
  assert.ok(c.id > 4);
  assert.equal(c.numero_factura, 'F-2');
  assert.equal(c.total_centavos, 150075);
  assert.equal(c.sin_precio, 0);
  assert.equal(c.anulado_en, null);
  assert.deepEqual(todos(db, 'SELECT tipo, producto_id, cantidad, costo_unitario_centavos AS costo, subtotal_centavos AS subtotal FROM lineas_compras WHERE compra_id = ?', c.id),
    [{ tipo: 'MATERIAL', producto_id: 1, cantidad: 3, costo: 50025, subtotal: 150075 }]);
  assert.deepEqual(todos(db, 'SELECT nota FROM migracion_compras_notas WHERE compra_id = ?', c.id).map((n) => n.nota),
    ['Factura #2 sin compra: su stock nunca ingresó']);
  assert.deepEqual(todos(db, 'SELECT monto_centavos FROM pagos_compra WHERE compra_id = ?', c.id).map((p) => p.monto_centavos), [50000]);
  assert.equal(uno(db, 'SELECT COUNT(*) AS n FROM movimientos_materiales').n, 0);
  assert.equal(uno(db, 'SELECT stock FROM materiales WHERE id = 1').stock, 10);

  const anulada = uno(db, 'SELECT * FROM compras WHERE migrada_de_factura_id = 3');
  assert.equal(anulada.anulado_en, '2026-02-06T00:00:00Z');
  assert.equal(anulada.motivo_anulacion, 'Anulado por el usuario');
});

test('case 3 and voided pairs: purchases without invoice are "sin precio"; voiding carries over', () => {
  const db = preparar();
  const c2 = uno(db, 'SELECT * FROM compras WHERE id = 2');
  assert.equal(c2.sin_precio, 1);
  assert.equal(c2.total_centavos, null);

  const c3 = uno(db, 'SELECT * FROM compras WHERE id = 3');
  assert.equal(c3.total_centavos, 20000);
  assert.equal(c3.sin_precio, 0);
  assert.equal(c3.anulado_en, '2026-03-06T00:00:00Z');
  assert.equal(uno(db, 'SELECT COUNT(*) AS n FROM compras WHERE migrada_de_factura_id = 4').n, 0);

  const c4 = uno(db, 'SELECT * FROM compras WHERE id = 4');
  assert.equal(c4.sin_precio, 1);
  assert.ok(c4.anulado_en != null);
  const f5 = uno(db, 'SELECT * FROM compras WHERE migrada_de_factura_id = 5');
  assert.equal(f5.anulado_en, null);
  assert.equal(f5.total_centavos, 30000);

  // Legacy tables stay untouched.
  assert.equal(uno(db, 'SELECT COUNT(*) AS n FROM facturas').n, 5);
  assert.equal(uno(db, 'SELECT COUNT(*) AS n FROM pagos_factura').n, 3);
});

test('the data statements are idempotent', () => {
  const db = preparar();
  const contar = () => ({
    compras: uno(db, 'SELECT COUNT(*) AS n FROM compras').n,
    lineas: uno(db, 'SELECT COUNT(*) AS n FROM lineas_compras').n,
    pagos: uno(db, 'SELECT COUNT(*) AS n FROM pagos_compra').n,
    notas: uno(db, 'SELECT COUNT(*) AS n FROM migracion_compras_notas').n,
    total1: uno(db, 'SELECT total_centavos AS t FROM compras WHERE id = 1').t,
  });
  const antes = contar();
  const sinAlter = readFileSync(ARCHIVO_0007, 'utf8').split('\n').filter((l) => !l.startsWith('ALTER TABLE')).join('\n');
  db.exec(sinAlter);
  assert.deepEqual(contar(), antes);
});
