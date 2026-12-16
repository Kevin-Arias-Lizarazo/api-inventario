// @ts-check
// S2 (P12): outbox queue for cloud sync. Its own SQLite file (WAL) with its own migrations and the
// `cambios` table; one row per local transaction event, pendiente until the cloud confirms its seq.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { ESQUEMA_VERSION, HASH_GENESIS } from '../../src/modulos/sincronizacion-nube/dominio.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';

const resumen = crearResumenNode();
/** @type {(eventoSinHash: { seq: number, hashPrevio: string, cambios: unknown }) => string} */
const encadenar = (eventoSinHash) => resumen.sha256(JSON.stringify(eventoSinHash));
const reloj = { ahoraIso: () => '2026-12-15T10:00:00.000Z' };
const HEX64 = /^[0-9a-f]{64}$/;
const DIR_MIGRACIONES_COLA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'nube-cola');

/** @param {(ruta: string) => Promise<void> | void} fn */
const conDirectorio = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cola-sync-'));
  try {
    await fn(path.join(dir, 'nube', 'cola.db'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** @typedef {import('../../src/modulos/sincronizacion-nube/dominio.js').CambioCola} CambioCola */

/** @param {string} tabla @returns {CambioCola} */
const upsert = (tabla) => ({
  tabla,
  op: 'upsert',
  clave: { id: 3 },
  fila: { id: 3, nombre: 'Cemento' },
});

test('ESQUEMA_VERSION is 1 (P14) and the genesis link is 64 zeros', () => {
  assert.equal(ESQUEMA_VERSION, 1);
  assert.equal(HASH_GENESIS, '0'.repeat(64));
});

test('queue migrations live in api/drizzle/nube-cola and only create the queue schema', async () => {
  const archivo = path.join(DIR_MIGRACIONES_COLA, '0000_cambios.sql');
  assert.ok(existsSync(archivo), `missing migration ${archivo}`);
  assert.match(readFileSync(archivo, 'utf8'), /CREATE TABLE cambios/);
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    cola.cerrar();
    const cruda = new Database(ruta, { readonly: true });
    try {
      const tablas = /** @type {{ name: string }[]} */ (
        cruda.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).map((t) => t.name);
      assert.ok(tablas.includes('cambios'));
      assert.ok(!tablas.includes('estado_emisor'), 'the queue database must not get the state schema');
    } finally {
      cruda.close();
    }
  });
});

test('the queue is a separate SQLite file in WAL with its own migrations and the cambios table', async () => {
  await conDirectorio(async (ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      cola.registrar({ cambios: [upsert('proveedores')] });
    } finally {
      cola.cerrar();
    }
    const cruda = new Database(ruta, { readonly: true });
    try {
      assert.equal(cruda.pragma('journal_mode', { simple: true }), 'wal');
      const versiones = /** @type {{ version: string }[]} */ (
        cruda.prepare('SELECT version FROM esquema_version ORDER BY version').all());
      assert.deepEqual(versiones.map((v) => v.version), ['0000_cambios']);
      const columnas = /** @type {{ name: string }[]} */ (cruda.prepare('PRAGMA table_info(cambios)').all())
        .map((c) => c.name);
      for (const columna of ['seq', 'instalacion_id', 'hash_previo', 'hash', 'cambios', 'estado', 'creado_en', 'confirmado_en']) {
        assert.ok(columnas.includes(columna), `missing column ${columna}`);
      }
    } finally {
      cruda.close();
    }
    // Reopening does not reapply the migrations nor lose the queue.
    const reabierta = crearColaNube({ ruta, reloj, encadenar });
    try {
      assert.equal(reabierta.pendientes().length, 1);
      const versiones = new Database(ruta, { readonly: true });
      try {
        assert.equal(/** @type {{ n: number }} */ (versiones.prepare('SELECT COUNT(*) AS n FROM esquema_version').get()).n, 1);
      } finally {
        versiones.close();
      }
    } finally {
      reabierta.cerrar();
    }
  });
});

test('one row per local transaction event: contiguous seq from 1, chain links and payload kept as sent', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      const cambios1 = [upsert('proveedores')];
      const primero = cola.registrar({ cambios: cambios1 });
      assert.equal(primero.seq, 1);
      assert.equal(primero.hashPrevio, HASH_GENESIS);
      assert.match(primero.hash, HEX64);
      assert.deepEqual(primero.cambios, cambios1);

      /** @type {CambioCola[]} */
      const cambios2 = [
        upsert('materiales'),
        { tabla: 'herramientas', op: 'borrar', clave: { id: 9 } },
      ];
      const segundo = cola.registrar({ cambios: cambios2 });
      assert.equal(segundo.seq, 2);
      assert.equal(segundo.hashPrevio, primero.hash);
      assert.match(segundo.hash, HEX64);
      assert.notEqual(segundo.hash, primero.hash);
      assert.deepEqual(segundo.cambios, cambios2);

      assert.equal(cola.ultimoSeq(), 2);
      const pendientes = cola.pendientes();
      assert.deepEqual(pendientes.map((e) => e.seq), [1, 2]);
      assert.deepEqual(pendientes[1].cambios, cambios2);
      assert.equal(pendientes[0].hash, primero.hash);
    } finally {
      cola.cerrar();
    }
  });
});

test('encadenar receives the event without hash and its result is the stored hash', async () => {
  await conDirectorio((ruta) => {
    /** @type {unknown[]} */
    const recibidos = [];
    /** @type {(e: { seq: number, hashPrevio: string, cambios: unknown }) => string} */
    const espia = (e) => { recibidos.push(e); return encadenar(e); };
    const cola = crearColaNube({ ruta, reloj, encadenar: espia });
    try {
      const cambios = [upsert('proveedores')];
      const evento = cola.registrar({ cambios });
      assert.equal(recibidos.length, 1);
      assert.deepEqual(recibidos[0], { seq: 1, hashPrevio: HASH_GENESIS, cambios });
      assert.equal(evento.hash, encadenar({ seq: 1, hashPrevio: HASH_GENESIS, cambios }));
      assert.equal(cola.evento(1)?.hash, evento.hash);
    } finally {
      cola.cerrar();
    }
  });
});

test('instalacionId is stored when given and null otherwise', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      cola.registrar({ cambios: [upsert('proveedores')], instalacionId: '7d0a4c2e-1b2f-4c3d-9e8f-0a1b2c3d4e5f' });
      cola.registrar({ cambios: [upsert('proveedores')] });
      assert.equal(cola.evento(1)?.instalacionId, '7d0a4c2e-1b2f-4c3d-9e8f-0a1b2c3d4e5f');
      assert.equal(cola.evento(2)?.instalacionId, null);
      assert.equal(cola.evento(99), null);
      assert.equal(cola.ultimoSeq(), 2);
    } finally {
      cola.cerrar();
    }
  });
});

test('marcarConfirmados confirms pending events up to a seq only and keeps the confirmed rows for chain repair', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      const e1 = cola.registrar({ cambios: [upsert('proveedores')] });
      const e2 = cola.registrar({ cambios: [upsert('materiales')] });
      cola.registrar({ cambios: [upsert('proyectos')] });

      assert.equal(cola.marcarConfirmados(2), 2);
      assert.deepEqual(cola.pendientes().map((e) => e.seq), [3]);
      assert.equal(cola.evento(1)?.hash, e1.hash);
      assert.equal(cola.evento(2)?.hash, e2.hash);
      // Confirming again is idempotent and never rewrites what was already confirmed.
      assert.equal(cola.marcarConfirmados(2), 0);
      assert.equal(cola.marcarConfirmados(3), 1);
      assert.deepEqual(cola.pendientes(), []);
      assert.equal(cola.ultimoSeq(), 3);
    } finally {
      cola.cerrar();
    }
  });
});

test('a rejected marcarConfirmados leaves the queue untouched', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      cola.registrar({ cambios: [upsert('proveedores')] });
      assert.throws(() => cola.marcarConfirmados(-1), TypeError);
      assert.throws(() => cola.marcarConfirmados(1.5), TypeError);
      assert.throws(() => cola.marcarConfirmados(/** @type {any} */ ('1')), TypeError);
      assert.deepEqual(cola.pendientes().map((e) => e.seq), [1]);
    } finally {
      cola.cerrar();
    }
  });
});

test('rejects an empty cambios list or a payload with password_hash without storing anything or advancing the chain', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar });
    try {
      assert.throws(() => cola.registrar({ cambios: [] }), /al menos un cambio/);
      assert.throws(() => cola.registrar({ cambios: [
        { tabla: 'usuarios', op: 'upsert', clave: { id: 1 }, fila: { id: 1, password_hash: '$2b$12$secreto' } },
      ] }), /password_hash/);
      assert.throws(() => cola.registrar({ cambios: [
        { tabla: 'usuarios', op: 'upsert', clave: { id: 1 }, fila: { id: 1, extra: [{ password_hash: 'x' }] } },
      ] }), /password_hash/);
      assert.equal(cola.ultimoSeq(), 0);
      assert.deepEqual(cola.pendientes(), []);

      const primero = cola.registrar({ cambios: [upsert('proveedores')] });
      assert.equal(primero.seq, 1);
      assert.equal(primero.hashPrevio, HASH_GENESIS);
    } finally {
      cola.cerrar();
    }
  });
});

test('rejects a hash that is not 64 lowercase hex and stores nothing', async () => {
  await conDirectorio((ruta) => {
    const cola = crearColaNube({ ruta, reloj, encadenar: () => 'no-es-un-hash' });
    try {
      assert.throws(() => cola.registrar({ cambios: [upsert('proveedores')] }), /hash/i);
      assert.equal(cola.ultimoSeq(), 0);
      assert.deepEqual(cola.pendientes(), []);
    } finally {
      cola.cerrar();
    }
  });
});

test('pending state and the chain survive closing and reopening the queue file', async () => {
  await conDirectorio((ruta) => {
    const primera = crearColaNube({ ruta, reloj, encadenar });
    /** @type {{ hash: string }} */
    let segundo;
    try {
      primera.registrar({ cambios: [upsert('proveedores')] });
      segundo = primera.registrar({ cambios: [upsert('materiales')] });
      primera.marcarConfirmados(1);
    } finally {
      primera.cerrar();
    }
    const reabierta = crearColaNube({ ruta, reloj, encadenar });
    try {
      assert.deepEqual(reabierta.pendientes().map((e) => e.seq), [2]);
      const tercero = reabierta.registrar({ cambios: [upsert('proyectos')] });
      assert.equal(tercero.seq, 3);
      assert.equal(tercero.hashPrevio, segundo.hash);
    } finally {
      reabierta.cerrar();
    }
  });
});
