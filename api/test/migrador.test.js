// @ts-check
// C23: migration digests ignore line endings (Git for Windows with core.autocrlf=true checks the
// .sql files out with CRLF), but a real content change still aborts startup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { migrar, shasMigracion, migracionIntacta } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const reloj = crearRelojSistema('America/Bogota');
const ARCHIVO = '0000_prueba.sql';
const VERSION = '0000_prueba';
const LF = "-- Sample migration.\nCREATE TABLE prueba (\n  id INTEGER PRIMARY KEY,\n  nombre TEXT\n);\nINSERT INTO prueba (nombre) VALUES ('uno');\n";
const CRLF = LF.replaceAll('\n', '\r\n');

/** @param {string} texto */
const sha = (texto) => createHash('sha256').update(texto).digest('hex');

/** Runs `fn` with a fresh in-memory database and a temporary migrations folder. @param {(db: import('better-sqlite3').Database, escribir: (contenido: string) => void, dir: string) => void} fn */
const escenario = (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'migrador-'));
  try {
    fn(new Database(':memory:'), (contenido) => writeFileSync(path.join(dir, ARCHIVO), contenido), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** @param {import('better-sqlite3').Database} db */
const guardado = (db) => /** @type {{ sha256: string }} */ (db.prepare('SELECT sha256 FROM esquema_version WHERE version = ?').get(VERSION)).sha256;

test('shasMigracion: LF, CRLF and raw bytes share the canonical (LF) digest', () => {
  const lf = shasMigracion(LF);
  assert.equal(lf.canonico, sha(LF));
  assert.equal(shasMigracion(CRLF).canonico, lf.canonico);
  assert.equal(shasMigracion(Buffer.from(CRLF, 'utf8')).canonico, lf.canonico);
  assert.ok(lf.aceptados.includes(sha(CRLF)));
  assert.ok(shasMigracion(CRLF).aceptados.includes(sha(LF)));
  assert.ok(migracionIntacta(sha(CRLF), LF));
  assert.ok(migracionIntacta(sha(LF), Buffer.from(CRLF, 'utf8')));
  assert.ok(!migracionIntacta(sha(LF), LF.replace("'uno'", "'dos'")));
});

test('applied with LF, then checked out with CRLF: accepted, the LF digest is stored', () => {
  escenario((db, escribir, dir) => {
    escribir(LF);
    assert.deepEqual(migrar(db, dir, reloj), [VERSION]);
    assert.equal(guardado(db), sha(LF));
    escribir(CRLF);
    assert.deepEqual(migrar(db, dir, reloj), []);
  });
});

test('applied from a CRLF checkout: stores the LF digest and runs the same SQL', () => {
  escenario((db, escribir, dir) => {
    escribir(CRLF);
    assert.deepEqual(migrar(db, dir, reloj), [VERSION]);
    assert.equal(guardado(db), sha(LF));
    assert.equal(/** @type {{ nombre: string }} */ (db.prepare('SELECT nombre FROM prueba').get()).nombre, 'uno');
    escribir(LF);
    assert.deepEqual(migrar(db, dir, reloj), []);
  });
});

test('databases migrated before C23 from a Windows checkout (raw CRLF digest) keep starting', () => {
  escenario((db, escribir, dir) => {
    escribir(LF);
    migrar(db, dir, reloj);
    db.prepare('UPDATE esquema_version SET sha256 = ? WHERE version = ?').run(sha(CRLF), VERSION);
    assert.deepEqual(migrar(db, dir, reloj), []);
    escribir(CRLF);
    assert.deepEqual(migrar(db, dir, reloj), []);
  });
});

test('a real content change is still rejected, with either line ending', () => {
  escenario((db, escribir, dir) => {
    escribir(LF);
    migrar(db, dir, reloj);
    const cambiada = LF.replace("'uno'", "'dos'");
    escribir(cambiada);
    assert.throws(() => migrar(db, dir, reloj), /0000_prueba was modified/);
    escribir(cambiada.replaceAll('\n', '\r\n'));
    assert.throws(() => migrar(db, dir, reloj), /0000_prueba was modified/);
  });
});

test('sesiones.db upgrade: the old Java database (sesiones table, no esquema_version) migrates cleanly', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'sesiones');
  const sqlite = new Database(':memory:');
  try {
    // The Java backend created `sesiones` without sse_hash and never wrote esquema_version.
    sqlite.exec(`CREATE TABLE sesiones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      access_hash TEXT UNIQUE NOT NULL,
      refresh_hash TEXT UNIQUE NOT NULL,
      access_vence TEXT NOT NULL,
      usuario_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      rol TEXT NOT NULL,
      permisos TEXT,
      fecha_creacion TEXT NOT NULL,
      fecha_fin TEXT NOT NULL,
      bloqueada INTEGER NOT NULL DEFAULT 0)`);
    sqlite.prepare("INSERT INTO sesiones (access_hash, refresh_hash, access_vence, usuario_id, username, rol, fecha_creacion, fecha_fin) VALUES ('a','r','2026-01-01',2,'admin','ADMIN','2026-01-01','2026-01-02')").run();

    assert.deepEqual(migrar(sqlite, dir, reloj), ['0000_sesiones']);
    const columnas = /** @type {{ name: string }[]} */ (sqlite.prepare('SELECT name FROM pragma_table_info(?)').all('sesiones')).map((c) => c.name);
    assert.ok(columnas.includes('sse_hash'), 'the recreated table carries sse_hash');
    assert.ok(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'refresh_rotados'").get());
    assert.ok(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'limites'").get());
    assert.equal(sqlite.prepare("SELECT COUNT(*) FROM esquema_version WHERE version = '0000_sesiones'").pluck().get(), 1);
    // Idempotent on the next start.
    assert.deepEqual(migrar(sqlite, dir, reloj), []);
  } finally {
    sqlite.close();
  }
});
