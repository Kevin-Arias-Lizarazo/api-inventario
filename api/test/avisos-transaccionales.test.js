// @ts-check
// C16: transactional change notifier (plataforma/db/transaccion.js). Notifications issued inside
// a transaction are published once per resource after the outermost commit and discarded on
// rollback; a failing savepoint (one import row) discards only its own. Plus a real purchase
// (inventory + compras use cases) and a real import over the helper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearTransaccion } from '../src/plataforma/db/transaccion.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import { crearRepositorioInventario } from '../src/modulos/inventario/repositorio.js';
import { crearCasosInventario } from '../src/modulos/inventario/casos-de-uso.js';
import { crearRepositorioCompras } from '../src/modulos/compras/repositorio.js';
import { crearCasosCompras } from '../src/modulos/compras/casos-de-uso.js';
import { crearCasosImportacion } from '../src/modulos/importacion/casos-de-uso.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = { actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 }, origen: { ip: null, requestId: null, ruta: null } };

/** In-memory database with one table and the helper publishing into an array. */
const simple = () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE t (v TEXT NOT NULL)');
  /** @type {string[]} */
  const publicados = [];
  const { transaccion, notificador } = crearTransaccion({ sqlite, publicar: (r) => { publicados.push(r); } });
  /** @param {string} v */
  const insertar = (v) => { sqlite.prepare('INSERT INTO t (v) VALUES (?)').run(v); };
  const filas = () => /** @type {{ v: string }[]} */ (sqlite.prepare('SELECT v FROM t ORDER BY rowid').all()).map((f) => f.v);
  return { transaccion, notificador, publicados, insertar, filas };
};

test('outside any transaction a notification is published at once', () => {
  const { notificador, publicados } = simple();
  notificador.publicar('proveedores');
  assert.deepEqual(publicados, ['proveedores']);
});

test('commit: nothing goes out before the commit, then one publish per distinct resource', () => {
  const { transaccion, notificador, publicados } = simple();
  const r = transaccion(() => {
    notificador.publicar('compras');
    notificador.publicar('materiales');
    notificador.publicar('compras');
    assert.deepEqual(publicados, []);
    return 42;
  });
  assert.equal(r, 42);
  assert.deepEqual(publicados, ['compras', 'materiales']);
});

test('rollback: nothing is published, the change is undone and later notifications go out normally', () => {
  const { transaccion, notificador, publicados, insertar, filas } = simple();
  assert.throws(() => transaccion(() => {
    insertar('a');
    notificador.publicar('materiales');
    throw new Error('falla');
  }), /falla/);
  assert.deepEqual(publicados, []);
  assert.deepEqual(filas(), []);
  notificador.publicar('epp');
  assert.deepEqual(publicados, ['epp']);
});

test('nested savepoints: a failing one discards only its own notifications; the rest go out once after the outer commit', () => {
  const { transaccion, notificador, publicados, insertar, filas } = simple();
  transaccion(() => {
    notificador.publicar('importar');
    transaccion(() => { insertar('fila 1'); notificador.publicar('materiales'); });
    assert.throws(() => transaccion(() => {
      insertar('fila 2');
      notificador.publicar('materiales');
      notificador.publicar('solo-fila-2');
      throw new Error('fila 2 inválida');
    }));
    transaccion(() => { insertar('fila 3'); notificador.publicar('materiales'); });
    assert.deepEqual(publicados, []);
  });
  assert.deepEqual(publicados, ['importar', 'materiales']);
  assert.deepEqual(filas(), ['fila 1', 'fila 3']);
});

test('a savepoint released inside an outer transaction that rolls back publishes nothing', () => {
  const { transaccion, notificador, publicados } = simple();
  assert.throws(() => transaccion(() => {
    transaccion(() => notificador.publicar('materiales'));
    throw new Error('falla externa');
  }));
  assert.deepEqual(publicados, []);
});

test('a purchase publishes each resource once, only after the commit, with one replay per product', () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec("INSERT INTO materiales (id, nombre, stock) VALUES (1, 'Cemento', 0); INSERT INTO epp (id, nombre, stock) VALUES (1, 'Casco', 0);");
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {string[]} */
  const publicados = [];
  const { transaccion, notificador } = crearTransaccion({ sqlite, publicar: (r) => { publicados.push(r); } });
  // Every audit event is written inside the transaction: nothing may have been published yet.
  const auditor = { registrar: () => { assert.deepEqual(publicados, []); } };
  const decimal = crearDecimal();
  const reloj = { ahoraIso: () => '2026-08-20T10:00:00Z', hoyLocal: () => '2026-08-20' };
  const repoCompras = crearRepositorioCompras(bd);
  /** @type {string[]} */
  const replays = [];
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
        replays.push(`${tipo}:${id}`);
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

  compras.compras.crear({
    fecha: '2026-08-12',
    lineas: [
      { tipo: 'MATERIAL', productoId: 1, cantidad: 2, costoUnitarioCentavos: 1000 },
      { tipo: 'MATERIAL', productoId: 1, cantidad: 3, costoUnitarioCentavos: 1000 },
      { tipo: 'EPP', productoId: 1, cantidad: 1, costoUnitarioCentavos: 5000 },
    ],
  }, CTX);
  assert.deepEqual([...publicados].sort(), ['compras', 'epp', 'materiales', 'movimientos-epp', 'movimientos-materiales']);
  assert.deepEqual(replays, ['MATERIAL:1', 'EPP:1']);
});

test('import: one outer transaction, one savepoint per row, one publish per resource after the commit', async () => {
  const { transaccion, notificador, publicados, insertar, filas } = simple();
  /** @param {{ nombre: string | null }} cmd */
  const crear = (cmd) => {
    insertar(cmd.nombre ?? '');
    notificador.publicar('materiales');
    if (cmd.nombre === 'Malo') {
      notificador.publicar('solo-de-la-fila-mala');
      throw new Error('nombre inválido');
    }
  };
  const importacion = crearCasosImportacion({
    leerCsv: async (texto) => texto.split('\n').map((l, i) => ({ linea: i + 1, celdas: l.split(',') })),
    creadores: { proveedor: crear, material: crear, consumible: crear, epp: crear },
    sha256: () => 'x',
    transaccion,
    // The import event is written before the outer commit: nothing published yet.
    auditor: { registrar: () => { assert.deepEqual(publicados, []); } },
  });
  const r = await importacion.importar('materiales', 'nombre\nCemento\nMalo\nArena', CTX);
  assert.deepEqual(r, { creados: 2, errores: ['Fila 3: nombre inválido'] });
  assert.deepEqual(publicados, ['materiales']);
  // the failing row's own insert was rolled back by its savepoint
  assert.deepEqual(filas(), ['Cemento', 'Arena']);
});
