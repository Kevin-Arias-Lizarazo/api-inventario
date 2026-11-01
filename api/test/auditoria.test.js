// @ts-check
// Audit trail: hash chain, append-only triggers and tamper detection (acceptance criterion).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '../src/plataforma/auditoria/bitacora.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

const preparar = () => {
  const sqlite = new Database(':memory:');
  const reloj = crearRelojSistema('America/Bogota');
  migrar(sqlite, DIR, reloj);
  const bd = drizzle({ client: sqlite, schema: esquema });
  const bitacora = crearBitacora({ bd, resumen: crearResumenNode(), reloj, aleatorio: crearAleatorioNode() });
  const transaccion = (/** @type {() => any} */ fn) => sqlite.transaction(fn)();
  return { sqlite, bitacora, transaccion };
};

test('events form a verifiable hash chain', () => {
  const { bitacora, transaccion } = preparar();
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.crear', entidad: { tipo: 'proveedores', id: 1 }, despues: { nombre: 'A', fecha: new Date(0) } }));
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.editar', entidad: { tipo: 'proveedores', id: 1 }, antes: { nombre: 'A' }, despues: { nombre: 'B', passwordHash: 'h' } }));
  const v = bitacora.verificar();
  assert.equal(v.valida, true);
  assert.equal(v.total, 2);
  const e2 = /** @type {any} */ (bitacora.porSeq(2));
  assert.equal(e2.hashPrevio, /** @type {any} */ (bitacora.porSeq(1)).hash);
  assert.ok(e2.cambios.some((/** @type {any} */ c) => c.path === '/passwordHash' && c.despues === '[REDACTADO]'));
});

test('UPDATE and DELETE on auditoria are aborted by triggers', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y' }));
  assert.throws(() => sqlite.prepare("UPDATE auditoria SET accion = 'z.z'").run(), /solo insercion/);
  assert.throws(() => sqlite.prepare('DELETE FROM auditoria').run(), /solo insercion/);
});

test('direct edits with triggers removed are detected by verificar()', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  for (let i = 0; i < 3; i++) transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y', motivo: `m${i}` }));
  sqlite.exec('DROP TRIGGER auditoria_sin_update');
  sqlite.prepare("UPDATE auditoria SET motivo = 'alterado' WHERE seq = 2").run();
  const v = bitacora.verificar();
  assert.equal(v.valida, false);
  assert.equal(v.primerRoto, 2);
});

test('a failed audit insert rolls back the change', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  assert.throws(() =>
    transaccion(() => {
      sqlite.prepare("INSERT INTO proveedores (nombre) VALUES ('P')").run();
      bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'ACCION INVALIDA' });
    }),
  );
  assert.equal(/** @type {any} */ (sqlite.prepare('SELECT COUNT(*) AS n FROM proveedores').get()).n, 0);
});

test('migrations are idempotent and tamper-evident', () => {
  const { sqlite } = preparar();
  const reloj = crearRelojSistema('America/Bogota');
  assert.deepEqual(migrar(sqlite, DIR, reloj), []);
  sqlite.prepare("UPDATE esquema_version SET sha256 = 'x' WHERE version = '0000_base_plataforma'").run();
  assert.throws(() => migrar(sqlite, DIR, reloj), /modified/);
});
