// @ts-check
// C03: an uploaded backup is validated before it is left pending: no schema objects the app does
// not create, canonical auditoria triggers, a valid audit chain and only migrations this app has
// (same digest, any line ending). The legacy Java database stays rejected. At startup the
// canonical auditoria triggers are restored. Real SQLite files and the real migrations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRespaldoBd, NOMBRE_STAGING } from '../src/plataforma/db/respaldo.js';
import { asegurarTriggersAuditoria, TRIGGERS_AUDITORIA } from '../src/plataforma/db/integridad.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '../src/plataforma/auditoria/bitacora.js';
import { validarInspeccion } from '../src/modulos/respaldo/dominio.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const reloj = crearRelojSistema('America/Bogota');
const resumen = crearResumenNode();
const aleatorio = crearAleatorioNode();

const MENSAJE_VERSION = /versión más nueva o distinta de la aplicación/;
const MENSAJE_OBJETOS = /tablas, índices, triggers o vistas que la aplicación no crea/;
const MENSAJE_TRIGGERS = /protección de solo inserción de la auditoría/;
const MENSAJE_CADENA = /bitácora de auditoría del backup fue alterada/;

/**
 * Like a genuine backup: migrated, with a root user and three chained audit events.
 * @param {import('better-sqlite3').Database} db
 * @param {string} dirMigraciones
 */
const poblar = (db, dirMigraciones) => {
  migrar(db, dirMigraciones, reloj);
  db.prepare("INSERT INTO usuarios (username, password_hash, nombre, nivel_acceso, activo) VALUES ('root', 'x', 'Root', 'ROOT', 1)").run();
  db.prepare("UPDATE niveles_acceso SET usuario_raiz_id = (SELECT id FROM usuarios WHERE username = 'root') WHERE codigo = 'ROOT'").run();
  const bitacora = crearBitacora({ bd: drizzle({ client: db, schema: esquema }), resumen, reloj, aleatorio });
  for (let i = 0; i < 3; i++) db.transaction(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y', motivo: `m${i}` }))();
};

/**
 * @typedef {{
 *   dir: string,
 *   staging: string,
 *   respaldo: import('../src/plataforma/db/respaldo.js').RespaldoBd,
 *   restaurar: (alterar?: (db: import('better-sqlite3').Database) => void, dirMigraciones?: string) => Promise<void>,
 * }} Escenario
 */

/**
 * Temp folder + live in-memory database (the schema a backup is compared against). `restaurar`
 * writes a genuine backup, lets `alterar` tamper with it and tries to leave it pending.
 * @param {(e: Escenario) => Promise<void>} fn
 */
const escenario = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'restauracion-'));
  const vivo = new Database(':memory:');
  try {
    migrar(vivo, DIR, reloj);
    const respaldo = crearRespaldoBd({
      sqlite: vivo, rutaBd: path.join(dir, 'inventario.db'), dirBackups: path.join(dir, 'backups'),
      dirMigraciones: DIR, sha256: resumen.sha256,
    });
    let n = 0;
    /** @type {Escenario['restaurar']} */
    const restaurar = async (alterar, dirMigraciones = DIR) => {
      const ruta = path.join(dir, `respaldo-${n++}.db`);
      const db = new Database(ruta);
      try {
        poblar(db, dirMigraciones);
        alterar?.(db);
      } finally {
        db.close();
      }
      await respaldo.dejarPendiente(ruta, validarInspeccion);
    };
    await fn({ dir, staging: path.join(dir, NOMBRE_STAGING), respaldo, restaurar });
  } finally {
    vivo.close();
    rmSync(dir, { recursive: true, force: true });
  }
};

/** @param {string} texto */
const sha = (texto) => createHash('sha256').update(texto).digest('hex');

test('C03: a genuine backup is left pending', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await restaurar();
    assert.ok(existsSync(staging));
  });
});

test('cross-branch: a backup from this tree (with 0010) restores here and carries the 0010 version and indexes', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await restaurar();
    assert.ok(existsSync(staging));
    const bd = new Database(staging, { readonly: true });
    try {
      assert.equal(bd.prepare("SELECT COUNT(*) FROM esquema_version WHERE version = '0010_indices_nombre'").pluck().get(), 1);
      for (const tabla of ['herramientas', 'materiales', 'consumibles', 'epp', 'empleados', 'proyectos', 'categorias_gasto']) {
        assert.ok(
          bd.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(`${tabla}_nombre_lower_idx`),
          `${tabla}_nombre_lower_idx is present in the restored backup`,
        );
      }
    } finally {
      bd.close();
    }
  });
});

test('C03: a backup from an older schema version (fewer objects and versions) is accepted', async () => {
  await escenario(async ({ dir, staging, restaurar }) => {
    const viejas = path.join(dir, 'migraciones-viejas');
    mkdirSync(viejas);
    for (const f of readdirSync(DIR).filter((a) => a.endsWith('.sql')).sort().slice(0, -1)) {
      copyFileSync(path.join(DIR, f), path.join(viejas, f));
    }
    await restaurar(undefined, viejas);
    assert.ok(existsSync(staging));
  });
});

test('C03: an extra trigger, view or table is rejected and nothing is left pending', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await assert.rejects(restaurar((db) => db.exec(
      "CREATE TRIGGER escalar AFTER INSERT ON usuarios BEGIN UPDATE usuarios SET nivel_acceso = 'ADMIN' WHERE id = NEW.id; END",
    )), { message: MENSAJE_OBJETOS });
    await assert.rejects(restaurar((db) => db.exec('CREATE VIEW resumen_usuarios AS SELECT username FROM usuarios')), { message: MENSAJE_OBJETOS });
    await assert.rejects(restaurar((db) => db.exec('CREATE TABLE intrusa (x TEXT)')), { message: MENSAJE_OBJETOS });
    // Same name as a live index, on another table.
    await assert.rejects(restaurar((db) => db.exec(
      'DROP INDEX auditoria_fecha_idx; CREATE INDEX auditoria_fecha_idx ON usuarios (username)',
    )), { message: MENSAJE_OBJETOS });
    assert.ok(!existsSync(staging));
  });
});

test('C03: a missing or altered auditoria trigger is rejected', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await assert.rejects(restaurar((db) => db.exec('DROP TRIGGER auditoria_sin_delete')), { message: MENSAJE_TRIGGERS });
    await assert.rejects(restaurar((db) => db.exec(
      'DROP TRIGGER auditoria_sin_update; CREATE TRIGGER auditoria_sin_update BEFORE UPDATE ON auditoria BEGIN SELECT 1; END',
    )), { message: MENSAJE_TRIGGERS });
    assert.ok(!existsSync(staging));
    // Only whitespace differs (e.g. a CRLF checkout): still the canonical trigger.
    await restaurar((db) => db.exec(`DROP TRIGGER auditoria_sin_delete; ${TRIGGERS_AUDITORIA[1].sql.replace(' BEGIN', '\r\n  BEGIN')}`));
    assert.ok(existsSync(staging));
  });
});

test('C03: a tampered audit chain is rejected even with the triggers put back', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await assert.rejects(restaurar((db) => {
      db.exec('DROP TRIGGER auditoria_sin_update');
      db.prepare("UPDATE auditoria SET motivo = 'alterado' WHERE seq = 2").run();
      db.exec(TRIGGERS_AUDITORIA[0].sql);
    }), { message: MENSAJE_CADENA });
    assert.ok(!existsSync(staging));
  });
});

test('C03: a newer or modified migration is rejected; a CRLF-only digest is accepted', async () => {
  await escenario(async ({ staging, restaurar }) => {
    await assert.rejects(restaurar((db) => db.prepare(
      "INSERT INTO esquema_version (version, aplicada_en, sha256) VALUES ('9999_futura', '2026-11-26T00:00:00Z', 'abc')",
    ).run()), { message: MENSAJE_VERSION });
    await assert.rejects(restaurar((db) => db.prepare(
      "UPDATE esquema_version SET sha256 = 'otro' WHERE version = '0003_inventario'",
    ).run()), { message: MENSAJE_VERSION });
    assert.ok(!existsSync(staging));

    const lf = readFileSync(path.join(DIR, '0001_auditoria_seguridad.sql'), 'utf8').replaceAll('\r\n', '\n');
    await restaurar((db) => db.prepare("UPDATE esquema_version SET sha256 = ? WHERE version = '0001_auditoria_seguridad'")
      .run(sha(lf.replaceAll('\n', '\r\n'))));
    assert.ok(existsSync(staging));
  });
});

test('C03: the legacy Java database (no esquema_version, no auditoria) stays rejected', async () => {
  await escenario(async ({ dir, staging, respaldo }) => {
    const ruta = path.join(dir, 'java.db');
    const db = new Database(ruta);
    try {
      db.exec(`CREATE TABLE usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL);
        CREATE TABLE niveles_acceso (id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT NOT NULL UNIQUE, usuario_raiz_id INTEGER);
        INSERT INTO usuarios (username, password_hash) VALUES ('root', 'x');
        INSERT INTO niveles_acceso (codigo, usuario_raiz_id) VALUES ('ROOT', 1);`);
    } finally {
      db.close();
    }
    await assert.rejects(respaldo.dejarPendiente(ruta, validarInspeccion), { message: /esquema_version/ });
    assert.ok(!existsSync(staging));
  });
});

test('C03: startup recreates a missing auditoria trigger and replaces an altered one (transactional, idempotent)', () => {
  const db = new Database(':memory:');
  try {
    migrar(db, DIR, reloj);
    assert.deepEqual(asegurarTriggersAuditoria(db), []);
    db.exec('DROP TRIGGER auditoria_sin_delete');
    db.exec('DROP TRIGGER auditoria_sin_update; CREATE TRIGGER auditoria_sin_update BEFORE UPDATE ON auditoria BEGIN SELECT 1; END');

    // The repair and its audit event commit together: a failing event rolls the repair back.
    assert.throws(() => asegurarTriggersAuditoria(db, () => { throw new Error('auditoria no disponible'); }), /auditoria no disponible/);
    assert.equal(db.prepare("SELECT COUNT(*) FROM sqlite_master WHERE name = 'auditoria_sin_delete'").pluck().get(), 0);

    /** @type {unknown[]} */
    const auditados = [];
    assert.deepEqual(asegurarTriggersAuditoria(db, (r) => auditados.push(r)), [
      { nombre: 'auditoria_sin_update', accion: 'reemplazado' },
      { nombre: 'auditoria_sin_delete', accion: 'creado' },
    ]);
    assert.equal(auditados.length, 1);
    assert.deepEqual(asegurarTriggersAuditoria(db), []);

    db.prepare("INSERT INTO auditoria (id, fecha, accion, cambios, resultado, hash_previo, hash) VALUES ('e1', 'f', 'x.y', '[]', 'OK', 'p', 'h')").run();
    assert.throws(() => db.prepare("UPDATE auditoria SET accion = 'z.z'").run(), /solo insercion/);
    assert.throws(() => db.prepare('DELETE FROM auditoria').run(), /solo insercion/);
  } finally {
    db.close();
  }
});
