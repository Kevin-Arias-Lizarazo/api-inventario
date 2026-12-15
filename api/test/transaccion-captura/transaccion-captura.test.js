// @ts-check
// S3 capture seam (plataforma/db/transaccion.js): a per-level buffer flushed to the capture port
// at the outermost commit, immediate flush outside a transaction, discard on rollback, one event
// per local transaction (P12), password_hash removal before storing, and a no-op default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { crearTransaccion } from '../../src/plataforma/db/transaccion.js';

/** @typedef {import('../../src/plataforma/db/transaccion.js').CambioCapturado} CambioCapturado */

/** @param {{ puerto?: boolean }} [opciones] */
const simple = ({ puerto = true } = {}) => {
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE t (v TEXT NOT NULL)');
  /** @type {string[]} */
  const publicados = [];
  /** @type {CambioCapturado[][]} */
  const eventos = [];
  const { transaccion, notificador, captura } = crearTransaccion({
    sqlite,
    publicar: (r) => { publicados.push(r); },
    ...(puerto ? { captura: { registrar: (cambios) => { eventos.push(cambios); } } } : {}),
  });
  /** @param {string} v */
  const insertar = (v) => { sqlite.prepare('INSERT INTO t (v) VALUES (?)').run(v); };
  const filas = () => /** @type {{ v: string }[]} */ (sqlite.prepare('SELECT v FROM t ORDER BY rowid').all()).map((f) => f.v);
  /** @param {string} v @returns {CambioCapturado} */
  const cambio = (v) => ({ tabla: 't', op: 'upsert', clave: { id: 1 }, fila: { id: 1, v } });
  return { transaccion, notificador, captura, publicados, eventos, insertar, filas, cambio };
};

test('outside any transaction each change flushes at once as its own event', () => {
  const { captura, eventos, cambio } = simple();
  captura.registrar(cambio('uno'));
  captura.registrar(cambio('dos'));
  assert.deepEqual(eventos, [[cambio('uno')], [cambio('dos')]]);
});

test('inside a transaction nothing is flushed before the commit, then the whole buffer flushes once', () => {
  const { transaccion, notificador, captura, publicados, eventos, cambio } = simple();
  const r = transaccion(() => {
    captura.registrar(cambio('uno'));
    captura.registrar(cambio('dos'));
    notificador.publicar('t');
    assert.deepEqual(eventos, []);
    assert.deepEqual(publicados, []);
    return 42;
  });
  assert.equal(r, 42);
  assert.deepEqual(eventos, [[cambio('uno'), cambio('dos')]]);
  assert.deepEqual(publicados, ['t']);
});

test('rollback discards the buffered changes and later writes flush normally', () => {
  const { transaccion, captura, eventos, insertar, filas, cambio } = simple();
  assert.throws(() => transaccion(() => {
    insertar('a');
    captura.registrar(cambio('a'));
    throw new Error('falla');
  }), /falla/);
  assert.deepEqual(eventos, []);
  assert.deepEqual(filas(), []);
  captura.registrar(cambio('b'));
  assert.deepEqual(eventos, [[cambio('b')]]);
});

test('nested savepoints: a released one merges into its parent, a failing one discards only its own', () => {
  const { transaccion, captura, eventos, cambio } = simple();
  transaccion(() => {
    captura.registrar(cambio('externa'));
    transaccion(() => { captura.registrar(cambio('interna-1')); });
    assert.throws(() => transaccion(() => {
      captura.registrar(cambio('interna-mala'));
      throw new Error('fila mala');
    }));
    transaccion(() => { captura.registrar(cambio('interna-2')); });
    assert.deepEqual(eventos, []);
  });
  assert.deepEqual(eventos, [[cambio('externa'), cambio('interna-1'), cambio('interna-2')]]);
});

test('a savepoint released inside an outer transaction that rolls back flushes nothing', () => {
  const { transaccion, captura, eventos, cambio } = simple();
  assert.throws(() => transaccion(() => {
    transaccion(() => captura.registrar(cambio('interna')));
    throw new Error('falla externa');
  }));
  assert.deepEqual(eventos, []);
});

test('password_hash is removed from fila at any depth without mutating the caller change', () => {
  const { captura, eventos } = simple();
  const cambio = /** @type {CambioCapturado} */ ({
    tabla: 'usuarios',
    op: 'upsert',
    clave: { id: 7 },
    fila: {
      id: 7,
      username: 'ana',
      password_hash: '$2b$12$falso',
      perfil: { password_hash: 'oculta', nombre: 'Ana' },
    },
  });
  captura.registrar(cambio);
  assert.equal(cambio.fila?.password_hash, '$2b$12$falso');
  assert.deepEqual(eventos, [[{
    tabla: 'usuarios',
    op: 'upsert',
    clave: { id: 7 },
    fila: { id: 7, username: 'ana', perfil: { nombre: 'Ana' } },
  }]]);
});

test('without a capture port the recorder is a no-op and the transaction behaves as before', () => {
  const { transaccion, notificador, captura, publicados, insertar, filas, cambio } = simple({ puerto: false });
  assert.equal(typeof captura.registrar, 'function');
  captura.registrar(cambio('fuera'));
  const r = transaccion(() => {
    insertar('a');
    notificador.publicar('t');
    captura.registrar(cambio('a'));
    return 7;
  });
  assert.equal(r, 7);
  assert.deepEqual(publicados, ['t']);
  assert.deepEqual(filas(), ['a']);
});
