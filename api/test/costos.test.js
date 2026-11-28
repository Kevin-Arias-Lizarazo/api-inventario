// @ts-check
// Weighted average cost (0008): pure replay rules and the real inventory + purchases use cases
// over an in-memory database (purchases at different prices, egreso in between, voided purchase,
// ingreso without cost) plus the migration seed from ultimo_costo.
// C07: opening balance (initial stock valued at costo_base / last cost), recompute on manual
// movements with the "EGRESO appended last" pruning, assignment snapshots untouched, audit.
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
import {
  costoPromedioReplay, preciosPorCompra, compraDeEtiqueta, saldoInicial, existenciasParaCosto, cambiaCostoPromedio,
} from '../src/modulos/inventario/dominio.js';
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

test('C07 opening balance: stock minus non-voided movements, valued at the base or adopting the first price', () => {
  assert.equal(saldoInicial(16, [mov(1, 'INGRESO', 10, 'Compra #1'), mov(2, 'EGRESO', 4, 'uso')], decimal), '10');
  assert.equal(existenciasParaCosto('HERRAMIENTA', { cantidadTotal: 7 }), 7);
  assert.equal(existenciasParaCosto('MATERIAL', { stock: null }), 0);
  /** @param {number} id */
  const precios = (id) => /** @type {Record<number, string>} */ ({ 1: '600000' })[id] ?? null;
  // 10 opening units at 5000 + 10 bought at 6000 -> 5500 (ignoring the opening units gave 6000)
  assert.equal(costoPromedioReplay(500000, [mov(1, 'INGRESO', 10, 'Compra #1')], precios, decimal, '10'), 550000);
  // no base: the opening units adopt the first purchase price instead of diluting the average to 0
  assert.equal(costoPromedioReplay(null, [mov(1, 'INGRESO', 10, 'Compra #1')], precios, decimal, '10'), 600000);
  // no base and no priced ingreso: still no cost
  assert.equal(costoPromedioReplay(null, [mov(1, 'INGRESO', 10, 'Ajuste #1')], precios, decimal, '10'), null);
});

test('C07 pruning: only an EGRESO that is and stays last in (fecha, id) skips the replay', () => {
  /** @param {string} tipo */
  const ultimo = (tipo) => ({ tipo, ultimo: true });
  /** @param {string} tipo */
  const medio = (tipo) => ({ tipo, ultimo: false });
  assert.equal(cambiaCostoPromedio(null, ultimo('EGRESO')), false); // appended last
  assert.equal(cambiaCostoPromedio(null, medio('EGRESO')), true); // back-dated
  assert.equal(cambiaCostoPromedio(null, ultimo('INGRESO')), true); // any ingreso
  assert.equal(cambiaCostoPromedio(ultimo('EGRESO'), ultimo('EGRESO')), false); // edited, still last
  assert.equal(cambiaCostoPromedio(medio('EGRESO'), ultimo('EGRESO')), true); // was intermediate
  assert.equal(cambiaCostoPromedio(ultimo('EGRESO'), medio('EGRESO')), true); // moved back in time
  assert.equal(cambiaCostoPromedio(ultimo('INGRESO'), ultimo('EGRESO')), true); // type changed
  assert.equal(cambiaCostoPromedio(ultimo('EGRESO'), null), false); // last egreso voided
  assert.equal(cambiaCostoPromedio(medio('EGRESO'), null), true); // intermediate voided
});

// ---- Use cases over a real database ----

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec("INSERT INTO materiales (id, nombre, stock) VALUES (1, 'Cemento', 0), (2, 'Arena', 0);");
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {string[]} */
  const acciones = [];
  /** @type {any[]} */
  const eventos = [];
  // An audit action set here throws: checks that the recompute shares the change's transaction.
  const fallo = { accion: /** @type {string | null} */ (null) };
  const transaccion = /** @type {import('../src/nucleo/puertos.js').Transaccion} */ ((fn) => sqlite.transaction(fn)());
  const auditor = {
    registrar: (/** @type {any} */ _c, /** @type {{ accion: string }} */ e) => {
      if (e.accion === fallo.accion) throw new Error(`audit failure: ${e.accion}`);
      acciones.push(e.accion);
      eventos.push(e);
    },
  };
  const notificador = { publicar: () => {} };
  const reloj = { ahoraIso: () => '2026-08-20T10:00:00Z', hoyLocal: () => '2026-08-20' };
  const repoCompras = crearRepositorioCompras(bd);
  // Every recompute reads the purchase lines of its product exactly once: this counts replays.
  const replays = { n: 0 };
  const inventario = crearCasosInventario({
    repo: crearRepositorioInventario(bd, {
      existeTabla: (t) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t),
      existeColumna: (t, c) => !!sqlite.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(t, c),
    }),
    asignaciones: { activasPorHerramienta: () => new Map(), activas: () => 0, tieneActiva: () => false, desvincular: () => {}, paginar: () => ({ contenido: [], pagina: 0, tamano: 50, total: 0, totalPaginas: 0 }) },
    devoluciones: { tieneProducto: () => false },
    entregasEpp: { tieneEpp: () => false, conVencimiento: () => [] },
    preciosCompra: {
      lineasDeProducto: (tipo, id) => {
        replays.n++;
        return repoCompras.compras.lineasDeProducto(tipo, id);
      },
    },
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
  return { sqlite, inventario, compras, comprar, acciones, eventos, fallo, replays };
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

/**
 * @param {import('better-sqlite3').Database} sqlite
 * @param {number} id
 */
const baseDe = (sqlite, id) =>
  /** @type {{ b: number | null }} */ (sqlite.prepare('SELECT costo_base_centavos AS b FROM costos_materiales WHERE material_id = ?').get(id)).b;

test('C07: initial stock with a cost is the opening balance; the first purchase averages with it (audited)', () => {
  const { sqlite, inventario, comprar, eventos } = preparar();
  const m = inventario.materiales.crear({ nombre: 'Grava', stock: 10, ultimoCosto: 500000 }, CTX);
  // costo_base is filled on creation and the average starts there
  assert.equal(baseDe(sqlite, m.id), 500000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', m.id), 500000);
  comprar(m.id, '2026-04-01', 10, 600000);
  // (10 * 5000 + 10 * 6000) / 20 = 5500 (before C07 the 10 initial units were ignored: 6000)
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', m.id), 550000);
  const ultimo = eventos.filter((e) => e.accion === 'costos.recalcular').at(-1);
  assert.deepEqual(ultimo.entidad, { tipo: 'materiales', id: m.id });
  assert.deepEqual(ultimo.antes, { costoPromedioCentavos: 500000 });
  assert.deepEqual(ultimo.despues, { costoPromedioCentavos: 550000 });
});

test('C07: a product without cost row takes its last cost as base, frozen before purchases overwrite it', () => {
  const { sqlite, inventario, comprar, eventos } = preparar();
  // Created before C07: initial stock and last cost, but no cost row.
  sqlite.exec("INSERT INTO materiales (id, nombre, stock, ultimo_costo_centavos) VALUES (3, 'Grava', 10, 500000);");
  comprar(3, '2026-04-01', 10, 600000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 3), 550000);
  assert.equal(baseDe(sqlite, 3), 500000);
  const fijada = eventos.find((e) => e.accion === 'costos.recalcular' && e.entidad.id === 3);
  assert.deepEqual(fijada.despues, { costoPromedioCentavos: 550000, costoBaseCentavos: 500000 });
  // the purchase overwrote the last cost, the base stays: (10*5000 + 10*6000 + 10*7000) / 30 = 6000
  assert.equal(inventario.materiales.obtener(3).ultimoCosto, 600000);
  comprar(3, '2026-04-02', 10, 700000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 3), 600000);
  assert.equal(baseDe(sqlite, 3), 500000);
});

test('C07: manual movements recompute; an EGRESO appended last does not replay but keeps the right value', () => {
  const { inventario, comprar, replays } = preparar();
  comprar(1, '2026-05-01', 10, 500000);
  comprar(1, '2026-05-03', 10, 700000);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 600000);
  const mov = inventario.movimientos.MATERIAL;

  // manual INGRESO: replayed (enters at the current average)
  let n = replays.n;
  mov.registrar(1, { tipo: 'INGRESO', cantidad: 5, fecha: '2026-05-04', observacion: 'sobrante' }, CTX);
  assert.equal(replays.n, n + 1);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 600000);

  // EGRESO appended last, edited while it stays last, then voided: no replay, value still right
  n = replays.n;
  const ultimo = mov.registrar(1, { tipo: 'EGRESO', cantidad: 3, fecha: '2026-05-05', observacion: 'uso' }, CTX);
  mov.actualizar(ultimo.id, { tipo: 'EGRESO', cantidad: 2, fecha: '2026-05-05', observacion: 'uso' }, CTX);
  mov.anular(ultimo.id, CTX);
  assert.equal(replays.n, n);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 600000);

  // back-dated EGRESO between the purchases: 10 @ 5000, -5, +10 @ 7000 -> (5*5000 + 10*7000) / 15 = 6333.33
  const intermedio = mov.registrar(1, { tipo: 'EGRESO', cantidad: 5, fecha: '2026-05-02', observacion: 'uso' }, CTX);
  assert.equal(replays.n, n + 1);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 633333);

  // editing the intermediate movement: (2*5000 + 10*7000) / 12 = 6666.67
  mov.actualizar(intermedio.id, { tipo: 'EGRESO', cantidad: 8, fecha: '2026-05-02', observacion: 'uso' }, CTX);
  assert.equal(replays.n, n + 2);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 666667);

  // voiding it: back to 6000
  mov.anular(intermedio.id, CTX);
  assert.equal(replays.n, n + 3);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 600000);
});

test('C07: assignment cost snapshots are never touched; recompute and audit share the movement transaction', () => {
  const { sqlite, inventario, comprar, fallo } = preparar();
  comprar(1, '2026-06-01', 10, 500000);
  sqlite.exec(`INSERT INTO asignaciones_materiales (id, cantidad, fecha, material_id, proyecto_id, costo_unitario_centavos)
    VALUES (1, 2, '2026-06-02', 1, 1, 500000);`);
  comprar(1, '2026-06-03', 10, 700000);
  // back-dated EGRESO: (6*5000 + 10*7000) / 16 = 6250
  inventario.movimientos.MATERIAL.registrar(1, { tipo: 'EGRESO', cantidad: 4, fecha: '2026-06-02', observacion: 'uso' }, CTX);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 625000);
  const snapshot = /** @type {{ c: number }} */ (sqlite.prepare('SELECT costo_unitario_centavos AS c FROM asignaciones_materiales WHERE id = 1').get()).c;
  assert.equal(snapshot, 500000);

  // If the audit of the recompute fails, the whole manual movement rolls back.
  const stockAntes = inventario.materiales.obtener(1).stock;
  fallo.accion = 'costos.recalcular';
  assert.throws(() => inventario.movimientos.MATERIAL.registrar(1, { tipo: 'EGRESO', cantidad: 1, fecha: '2026-06-01', observacion: 'uso' }, CTX), /audit failure/);
  assert.equal(inventario.materiales.obtener(1).stock, stockAntes);
  assert.equal(inventario.movimientos.MATERIAL.listarDeProducto(1).length, 3);
  assert.equal(inventario.costos.costoPromedioCentavos('MATERIAL', 1), 625000);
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
