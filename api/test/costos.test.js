// @ts-check
// Weighted average cost (0008): pure replay rules and the real inventory + purchases use cases
// over an in-memory database (purchases at different prices, egreso in between, voided purchase,
// ingreso without cost) plus the migration seed from ultimo_costo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import { costoPromedioReplay, preciosPorCompra, compraDeEtiqueta } from '../src/modulos/inventario/dominio.js';
import { crearRepositorioInventario } from '../src/modulos/inventario/repositorio.js';
import { crearCasosInventario } from '../src/modulos/inventario/casos-de-uso.js';
import { crearRepositorioCompras } from '../src/modulos/compras/repositorio.js';
import { crearCasosCompras } from '../src/modulos/compras/casos-de-uso.js';

const decimal = crearDecimal();
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = { actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 }, origen: { ip: null, requestId: null, ruta: null } };

/**
 * @param {number} id @param {string} tipo @param {number} cantidad @param {string | null} observacion
 * @returns {import('../src/modulos/inventario/dominio.js').MovimientoCosto}
 */
const mov = (id, tipo, cantidad, observacion) => ({ id, tipo, cantidad, fecha: '2026-01-01', observacion });

// ---- Pure rules ----

test('compraDeEtiqueta and preciosPorCompra (weighted line price, unpriced purchase -> null)', () => {
  assert.equal(compraDeEtiqueta('Compra #12'), 12);
  assert.equal(compraDeEtiqueta('Ajuste #12'), null);
  assert.equal(compraDeEtiqueta(null), null);
  const p = preciosPorCompra([
    { compraId: 1, cantidad: 2, costoUnitarioCentavos: 100 },
    { compraId: 1, cantidad: 2, costoUnitarioCentavos: 200 },
    { compraId: 2, cantidad: 3, costoUnitarioCentavos: null },
  ], decimal);
  assert.equal(Number(p.get(1)), 150);
  assert.equal(p.get(2), null);
});

test('replay: two prices, egreso in between, ingreso without cost, negative stock, seed', () => {
  /** @param {number} id */
  const precios = (id) => /** @type {Record<number, string>} */ ({ 1: '500000', 2: '650000' })[id] ?? null;
  // 10 at 5000 then 5 at 6500 -> 5500
  assert.equal(costoPromedioReplay(null, [mov(1, 'INGRESO', 10, 'Compra #1'), mov(2, 'INGRESO', 5, 'Compra #2')], precios, decimal), 550000);
  // egreso of 4 before the second purchase: (6*5000 + 5*6500) / 11 = 5681.818... -> 5681.82
  assert.equal(costoPromedioReplay(null, [
    mov(1, 'INGRESO', 10, 'Compra #1'), mov(2, 'EGRESO', 4, 'uso'), mov(3, 'INGRESO', 5, 'Compra #2'),
  ], precios, decimal), 568182);
  // ingreso without cost enters at the current average (0 without seed)
  assert.equal(costoPromedioReplay(null, [mov(1, 'INGRESO', 10, 'Ajuste #1'), mov(2, 'INGRESO', 10, 'Compra #1')], precios, decimal), 250000);
  // negative stock before a priced ingreso -> its price
  assert.equal(costoPromedioReplay(100, [mov(1, 'EGRESO', 3, 'x'), mov(2, 'INGRESO', 5, 'Compra #2')], precios, decimal), 650000);
  // seed used as the starting average; no seed and no priced ingreso -> null
  assert.equal(costoPromedioReplay(300000, [mov(1, 'INGRESO', 10, 'Ajuste #1'), mov(2, 'INGRESO', 10, 'Compra #1')], precios, decimal), 400000);
  assert.equal(costoPromedioReplay(null, [mov(1, 'INGRESO', 10, 'Ajuste #1')], precios, decimal), null);
});

// ---- Use cases over a real database ----

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec("INSERT INTO materiales (id, nombre, stock) VALUES (1, 'Cemento', 0), (2, 'Arena', 0);");
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {string[]} */
  const acciones = [];
  const transaccion = /** @type {import('../src/nucleo/puertos.js').Transaccion} */ ((fn) => sqlite.transaction(fn)());
  const auditor = { registrar: (/** @type {any} */ _c, /** @type {{ accion: string }} */ e) => { acciones.push(e.accion); } };
  const notificador = { publicar: () => {} };
  const reloj = { ahoraIso: () => '2026-08-20T10:00:00Z', hoyLocal: () => '2026-08-20' };
  const repoCompras = crearRepositorioCompras(bd);
  const inventario = crearCasosInventario({
    repo: crearRepositorioInventario(bd, {
      existeTabla: (t) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t),
      existeColumna: (t, c) => !!sqlite.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(t, c),
    }),
    asignaciones: { activasPorHerramienta: () => new Map(), activas: () => 0, tieneActiva: () => false, desvincular: () => {}, paginar: () => ({ contenido: [], pagina: 0, tamano: 50, total: 0, totalPaginas: 0 }) },
    devoluciones: { tieneProducto: () => false },
    entregasEpp: { tieneEpp: () => false, conVencimiento: () => [] },
    preciosCompra: { lineasDeProducto: repoCompras.compras.lineasDeProducto },
    decimal,
    reloj,
    firmador: { firmar: (u) => u ?? null, normalizar: (u) => u ?? null },
    transaccion, auditor, notificador,
  });
  const compras = crearCasosCompras({
    repo: repoCompras,
    devoluciones: { tienePorCompra: () => false },
    inventario: {
      verificarProducto: () => {},
      registrarMovimientoEnTx: inventario.stock.registrarMovimientoEnTx,
      anularConEtiquetaEnTx: inventario.stock.anularConEtiquetaEnTx,
      actualizarUltimoCostoEnTx: inventario.costos.actualizarUltimoCostoEnTx,
    },
    costos: { recalcularPromedioEnTx: inventario.costos.recalcularCostoPromedioEnTx },
    decimal,
    reloj: { ahoraIso: reloj.ahoraIso },
    transaccion, auditor, notificador,
  });
  /** @param {number} productoId @param {string} fecha @param {number} cantidad @param {number | null} costo */
  const comprar = (productoId, fecha, cantidad, costo) =>
    compras.compras.crear({ fecha, lineas: [{ tipo: 'MATERIAL', productoId, cantidad, costoUnitarioCentavos: costo }] }, CTX);
  return { sqlite, inventario, compras, comprar, acciones };
};

test('purchases at different prices, egreso in between, voided purchase recalculates', () => {
  const { inventario, compras, comprar, acciones } = preparar();
  comprar(1, '2026-01-01', 10, 500000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 500000);
  inventario.movimientos.MATERIAL.registrar(1, { tipo: 'EGRESO', cantidad: 4, fecha: '2026-01-02', observacion: 'uso' }, CTX);
  const b = comprar(1, '2026-01-03', 5, 650000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 568182);
  assert.equal(inventario.materiales.obtener(1).costoPromedioCentavos, 568182);
  compras.compras.anular(b.id, CTX);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 500000);
  assert.equal(acciones.filter((a) => a === 'costos.recalcular').length, 3);
});

test('10 at 5000 then 5 at 6500 -> 5500; editing a purchase price recalculates', () => {
  const { inventario, compras, comprar } = preparar();
  comprar(2, '2026-02-01', 10, 500000);
  const b = comprar(2, '2026-02-02', 5, 650000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 2), 550000);
  compras.compras.actualizar(b.id, { fecha: '2026-02-02', lineas: [{ tipo: 'MATERIAL', productoId: 2, cantidad: 5, costoUnitarioCentavos: 500000 }] }, CTX);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 2), 500000);
});

test('ingreso without cost (manual and unpriced purchase) enters at the current average', () => {
  const { inventario, comprar, acciones } = preparar();
  inventario.movimientos.MATERIAL.registrar(1, { tipo: 'INGRESO', cantidad: 10, fecha: '2026-03-01', observacion: 'inicial' }, CTX);
  comprar(1, '2026-03-02', 10, 100000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 50000);
  const antes = acciones.filter((a) => a === 'costos.recalcular').length;
  comprar(1, '2026-03-03', 5, null);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 50000);
  // value unchanged -> no new audit entry
  assert.equal(acciones.filter((a) => a === 'costos.recalcular').length, antes);
});

test('migration seed: one cost row per existing product from ultimo_costo', () => {
  const sqlite = new Database(':memory:');
  const reloj = crearRelojSistema('America/Bogota');
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'migracion-costos-'));
  try {
    for (const f of readdirSync(DIR).filter((x) => /^000[0-7]_.*\.sql$/.test(x))) copyFileSync(path.join(DIR, f), path.join(tmp, f));
    migrar(sqlite, tmp, reloj);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  sqlite.exec("INSERT INTO materiales (id, nombre, ultimo_costo) VALUES (1, 'Cemento', 1234.5), (2, 'Arena', NULL);");
  assert.deepEqual(migrar(sqlite, DIR, reloj).slice(0, 2), ['0008_costos_y_gastos', '0009_dinero_centavos']);
  const filas = /** @type {any[]} */ (sqlite.prepare('SELECT material_id, costo_promedio_centavos, costo_base_centavos FROM costos_materiales ORDER BY material_id').all());
  assert.deepEqual(filas.map((f) => [f.material_id, f.costo_promedio_centavos, f.costo_base_centavos]), [[1, 123450, 123450], [2, null, null]]);
  // 0009: the seeded base and the last cost agree, both in cents.
  const ultimos = /** @type {any[]} */ (sqlite.prepare('SELECT id, ultimo_costo_centavos FROM materiales ORDER BY id').all());
  assert.deepEqual(ultimos.map((f) => [f.id, f.ultimo_costo_centavos]), [[1, 123450], [2, null]]);
  const categorias = /** @type {any[]} */ (sqlite.prepare('SELECT nombre FROM categorias_gasto ORDER BY id').all());
  assert.deepEqual(categorias.map((c) => c.nombre), ['Acarreo', 'Contratista', 'Alquiler', 'Transporte', 'Otro']);
});
