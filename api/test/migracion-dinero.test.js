// @ts-check
// Migration 0009 (C5): every remaining REAL/NUMERIC pesos column becomes INTEGER cents
// (*_centavos, ROUND(x * 100)) and the old column is dropped. Builds a database with 0000-0008,
// inserts sample rows (decimals, NULLs, half-cent float noise), applies 0009 and checks values,
// dropped columns, preserved indexes/triggers/foreign keys and the 0008 cost seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const reloj = crearRelojSistema('America/Bogota');

/**
 * Applies only the migration files whose name matches `filtro` (from a temporary copy of DIR),
 * so later migrations (0010+) do not change what these tests compare.
 * @param {import('better-sqlite3').Database} sqlite @param {RegExp} filtro
 */
const migrarFiltradas = (sqlite, filtro) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'migracion-dinero-'));
  try {
    for (const f of readdirSync(DIR).filter((x) => filtro.test(x))) copyFileSync(path.join(DIR, f), path.join(tmp, f));
    return migrar(sqlite, tmp, reloj);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

/** Database migrated up to 0008 (inclusive). */
const hasta0008 = () => {
  const sqlite = new Database(':memory:');
  migrarFiltradas(sqlite, /^000[0-8]_.*\.sql$/);
  return sqlite;
};

/** @param {import('better-sqlite3').Database} db @param {string} tabla */
const columnas = (db, tabla) => /** @type {{ name: string, type: string }[]} */ (db.prepare(`PRAGMA table_info(${tabla})`).all());

/** @param {import('better-sqlite3').Database} db */
const objetos = (db) => /** @type {{ type: string, name: string }[]} */ (
  db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name").all());

/** @param {import('better-sqlite3').Database} db @param {string} sql */
const filas = (db, sql) => /** @type {any[]} */ (db.prepare(sql).all());

const CONVERTIDAS = /** @type {[string, string[], string[]][]} */ ([
  ['herramientas', ['ultimo_costo'], ['ultimo_costo_centavos']],
  ['materiales', ['ultimo_costo'], ['ultimo_costo_centavos']],
  ['consumibles', ['ultimo_costo'], ['ultimo_costo_centavos']],
  ['epp', ['ultimo_costo'], ['ultimo_costo_centavos']],
  ['ordenes_compra', ['total'], ['total_centavos']],
  ['lineas_ordenes_compra', ['costo_unitario', 'subtotal'], ['costo_unitario_centavos', 'subtotal_centavos']],
  ['contratos', ['remuneracion_mensual'], ['remuneracion_mensual_centavos']],
  ['contrato_prestacion_calculada', ['base', 'valor_mensual', 'valor_anual'], ['base_centavos', 'valor_mensual_centavos', 'valor_anual_centavos']],
  ['contrato_prestacion_extra', ['valor'], ['valor_centavos']],
  ['prestaciones', ['valor_base'], ['valor_base_centavos']],
  ['parametros_legales', ['smlmv', 'auxilio_transporte'], ['smlmv_centavos', 'auxilio_transporte_centavos']],
]);

test('0009: pesos -> integer cents, old columns dropped, indexes/triggers/FKs preserved', () => {
  const db = hasta0008();
  db.exec(`
    INSERT INTO herramientas (id, nombre, ultimo_costo) VALUES (1, 'Taladro', 250000.5), (2, 'Pala', NULL);
    INSERT INTO materiales (id, nombre, stock, ultimo_costo) VALUES (1, 'Cemento', 10, 1234.5), (2, 'Arena', 3, 0.29);
    INSERT INTO consumibles (id, nombre, stock, ultimo_costo) VALUES (1, 'Pintura', 1.5, 45000.99);
    INSERT INTO epp (id, nombre, stock, ultimo_costo) VALUES (1, 'Casco', 4, 0.1 + 0.2);
    INSERT INTO proveedores (id, nombre) VALUES (1, 'Ferretería');
    INSERT INTO ordenes_compra (id, fecha, total, proveedor_id) VALUES (1, '2026-01-01', 3000.3, 1), (2, '2026-01-02', NULL, NULL);
    INSERT INTO lineas_ordenes_compra (orden_id, tipo, descripcion, cantidad, costo_unitario, subtotal) VALUES
      (1, 'MATERIAL', 'mat', 2, 1500, 3000), (1, NULL, 'y', 3, 0.1, 0.30000000000000004), (2, NULL, 'z', 1, NULL, NULL);
    INSERT INTO empleados (id, nombre) VALUES (1, 'Ana');
    INSERT INTO contratos (id, fecha_inicio, estado, empleado_id, remuneracion_mensual) VALUES (1, '2026-01-01', 'ACTIVO', 1, 1300000), (2, '2026-01-01', 'ACTIVO', 1, NULL);
    INSERT INTO contrato_prestacion_calculada (contrato_id, concepto, base, porcentaje, valor_mensual, valor_anual) VALUES
      (1, 'Salud', 1300000.00, 8.5, 110500.00, 1326000.00), (1, 'Dotación', NULL, NULL, 85000.26, 1020003.12);
    INSERT INTO contrato_prestacion_extra (contrato_id, concepto, tipo, valor) VALUES (1, 'Bono', 'EVENTUAL', 50000.75);
    UPDATE prestaciones SET valor_base = 90000.5 WHERE id = (SELECT MIN(id) FROM prestaciones);
    DELETE FROM parametros_legales;
    INSERT INTO parametros_legales (anio, smlmv, auxilio_transporte, porcentaje_salud) VALUES (2026, 1423500, 200000.5, 8.5), (2025, 1300000, NULL, 8.5);
  `);
  const prestacionesAntes = filas(db, 'SELECT id, valor_base FROM prestaciones ORDER BY id');
  const costosAntes = filas(db, 'SELECT * FROM costos_materiales ORDER BY material_id');
  const objetosAntes = objetos(db);

  assert.deepEqual(migrarFiltradas(db, /^000\d_.*\.sql$/), ['0009_dinero_centavos']);

  for (const [tabla, viejas, nuevas] of CONVERTIDAS) {
    const cols = columnas(db, tabla);
    for (const v of viejas) assert.ok(!cols.some((c) => c.name === v), `${tabla}.${v} dropped`);
    for (const n of nuevas) assert.equal(cols.find((c) => c.name === n)?.type, 'INTEGER', `${tabla}.${n} INTEGER`);
  }

  assert.deepEqual(filas(db, 'SELECT id, ultimo_costo_centavos AS c FROM herramientas ORDER BY id').map((f) => [f.id, f.c]), [[1, 25000050], [2, null]]);
  assert.deepEqual(filas(db, 'SELECT id, ultimo_costo_centavos AS c FROM materiales ORDER BY id').map((f) => [f.id, f.c]), [[1, 123450], [2, 29]]);
  assert.deepEqual(filas(db, 'SELECT ultimo_costo_centavos AS c FROM consumibles').map((f) => f.c), [4500099]);
  assert.deepEqual(filas(db, 'SELECT ultimo_costo_centavos AS c FROM epp').map((f) => f.c), [30]);
  assert.deepEqual(filas(db, 'SELECT id, total_centavos AS t FROM ordenes_compra ORDER BY id').map((f) => [f.id, f.t]), [[1, 300030], [2, null]]);
  assert.deepEqual(filas(db, 'SELECT costo_unitario_centavos AS c, subtotal_centavos AS s FROM lineas_ordenes_compra ORDER BY id').map((f) => [f.c, f.s]),
    [[150000, 300000], [10, 30], [null, null]]);
  assert.deepEqual(filas(db, 'SELECT id, remuneracion_mensual_centavos AS r FROM contratos ORDER BY id').map((f) => [f.id, f.r]), [[1, 130000000], [2, null]]);
  assert.deepEqual(filas(db, 'SELECT base_centavos AS b, porcentaje AS p, valor_mensual_centavos AS m, valor_anual_centavos AS a FROM contrato_prestacion_calculada ORDER BY id')
    .map((f) => [f.b, f.p, f.m, f.a]), [[130000000, 8.5, 11050000, 132600000], [null, null, 8500026, 102000312]]);
  assert.deepEqual(filas(db, 'SELECT valor_centavos AS v FROM contrato_prestacion_extra').map((f) => f.v), [5000075]);
  assert.deepEqual(filas(db, 'SELECT id, valor_base_centavos AS v FROM prestaciones ORDER BY id').map((f) => [f.id, f.v]),
    prestacionesAntes.map((p) => [p.id, p.valor_base == null ? null : Math.round(p.valor_base * 100)]));
  assert.deepEqual(filas(db, 'SELECT anio, smlmv_centavos AS s, auxilio_transporte_centavos AS a, porcentaje_salud AS p FROM parametros_legales ORDER BY anio')
    .map((f) => [f.anio, f.s, f.a, f.p]), [[2025, 130000000, null, 8.5], [2026, 142350000, 20000050, 8.5]]);

  // The 0008 seed was already in cents and is not touched; it matches the converted last cost.
  assert.deepEqual(filas(db, 'SELECT * FROM costos_materiales ORDER BY material_id'), costosAntes);
  assert.deepEqual(objetos(db), objetosAntes);
  assert.deepEqual(filas(db, 'PRAGMA foreign_key_check'), []);
  assert.equal(filas(db, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
});

test('0009 on a fresh database: full replay leaves only cent columns', () => {
  const db = new Database(':memory:');
  const aplicadas = migrar(db, DIR, reloj);
  assert.ok(aplicadas.includes('0009_dinero_centavos'));
  for (const [tabla, viejas, nuevas] of CONVERTIDAS) {
    const cols = columnas(db, tabla).map((c) => c.name);
    for (const v of viejas) assert.ok(!cols.includes(v), `${tabla}.${v}`);
    for (const n of nuevas) assert.ok(cols.includes(n), `${tabla}.${n}`);
  }
  // Seeded benefits and legal parameters (0006) come out in cents.
  const p = filas(db, 'SELECT smlmv_centavos AS s FROM parametros_legales');
  assert.ok(p.length > 0 && p.every((f) => Number.isInteger(f.s) && f.s >= 100000000));
  assert.deepEqual(migrar(db, DIR, reloj), []);
});
