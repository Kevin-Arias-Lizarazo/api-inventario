// @ts-check
// Startup database steps (plataforma/db/arranque.js + the restore swap):
// - C04a: the swap reads the last seq/hash of the replaced audit chain; backup.restaurar carries it.
// - C30: a checked 0600 copy is made before pending migrations, never when up to date or on the
//   empty file of a first start; if it cannot be made, startup aborts before migrating.
// - C03: a restored database that cannot be migrated is rolled back to the previous one, startup
//   goes on and backup.restauracion_fallida is recorded on the database that stays.
// Real SQLite files (WAL, like the live database) in a temp folder; the real migrations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, readdirSync, copyFileSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { abrirSqlite, abrirBasesDeDatos } from '../src/plataforma/db/conexion.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { aplicarRestauracionPendiente, NOMBRE_STAGING } from '../src/plataforma/db/respaldo.js';
import { validarInspeccion } from '../src/modulos/respaldo/dominio.js';
import { prepararBaseDeDatos, eventosRestauracion, ErrorArranque } from '../src/plataforma/db/arranque.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '../src/plataforma/auditoria/bitacora.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const MARCA = '20261126120000';
const MENSAJE_VERSION = /versión más nueva o distinta/;
const reloj = crearRelojSistema('America/Bogota');
const resumen = crearResumenNode();
const aleatorio = crearAleatorioNode();

/** @type {import('../src/dependencias/contratos.js').Registro} */
const silencioso = {
  trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, fatal: () => {},
  hijo: () => silencioso,
  nativo: null,
};

/** @typedef {{ dir: string, rutaBd: string, rutaBdSesiones: string, dirBackups: string }} Rutas */

/** @param {(r: Rutas) => Promise<void>} fn */
const escenario = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'arranque-bd-'));
  try {
    await fn({
      dir,
      rutaBd: path.join(dir, 'inventario.db'),
      rutaBdSesiones: path.join(dir, 'sesiones', 'sesiones.db'),
      dirBackups: path.join(dir, 'backups'),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * @param {Rutas} r
 * @param {Partial<import('../src/plataforma/db/arranque.js').OpcionesArranque>} [extra]
 * @returns {import('../src/plataforma/db/arranque.js').OpcionesArranque}
 */
const opciones = (r, extra = {}) => ({
  restauracion: null,
  rutaBd: r.rutaBd,
  dirBackups: r.dirBackups,
  dirMigraciones: DIR,
  marcaTiempo: MARCA,
  abrir: () => abrirBasesDeDatos({ rutaBd: r.rutaBd, rutaBdSesiones: r.rutaBdSesiones }),
  reloj,
  registro: silencioso,
  ...extra,
});

/**
 * Migrated WAL database with a root user, one supplier named `marca` and `eventos` audit events.
 * @param {string} ruta
 * @param {string} marca
 * @param {number} [eventos]
 * @returns {{ seq: number, hash: string }} last audit event
 */
const crearBd = (ruta, marca, eventos = 2) => {
  const sqlite = abrirSqlite(ruta);
  try {
    migrar(sqlite, DIR, reloj);
    sqlite.prepare("INSERT INTO usuarios (username, password_hash, nombre, nivel_acceso, activo) VALUES ('root', 'x', 'Root', 'ROOT', 1)").run();
    sqlite.prepare("UPDATE niveles_acceso SET usuario_raiz_id = (SELECT id FROM usuarios WHERE username = 'root') WHERE codigo = 'ROOT'").run();
    sqlite.prepare('INSERT INTO proveedores (nombre) VALUES (?)').run(marca);
    const bitacora = crearBitacora({ bd: drizzle({ client: sqlite, schema: esquema }), resumen, reloj, aleatorio });
    let ultimo = { seq: 0, hash: '' };
    for (let i = 0; i < eventos; i++) {
      const e = sqlite.transaction(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y', motivo: `${marca} ${i}` }))();
      ultimo = { seq: e.seq, hash: e.hash };
    }
    return ultimo;
  } finally {
    sqlite.close();
  }
};

/**
 * Leaves a database with supplier `marca` as the pending restore (staging next to the live one).
 * @param {Rutas} r
 * @param {string} marca
 * @param {(db: import('better-sqlite3').Database) => void} [alterar]
 */
const dejarStaging = (r, marca, alterar) => {
  const ruta = path.join(r.dir, 'respaldo.db');
  crearBd(ruta, marca);
  if (alterar) {
    const db = abrirSqlite(ruta);
    try {
      alterar(db);
    } finally {
      db.close();
    }
  }
  copyFileSync(ruta, path.join(r.dir, NOMBRE_STAGING));
};

/**
 * Runs the startup restore step with the C03 validation wired like main.js.
 * @param {Rutas} r
 */
const llamarRestauracion = (r) => aplicarRestauracionPendiente({
  rutaBd: r.rutaBd, dirBackups: r.dirBackups, marcaTiempo: MARCA, sha256Archivo: resumen.sha256Archivo, registro: silencioso,
  dirMigraciones: DIR, sha256: resumen.sha256, validar: validarInspeccion,
});

/** @param {Rutas} r */
const aplicarSwap = async (r) => {
  const restauracion = await llamarRestauracion(r);
  assert.ok(restauracion?.aplicada, 'the pending restore was swapped in');
  return restauracion;
};

/**
 * Records the startup restore events as main.js does and returns the last event.
 * @param {import('../src/plataforma/db/arranque.js').BaseDeDatosPreparada} p
 * @param {import('../src/plataforma/db/respaldo.js').ResultadoRestauracion} restauracion
 */
const registrarEventos = (p, restauracion) => {
  const bitacora = crearBitacora({ bd: p.bases.bd, resumen, reloj, aleatorio });
  for (const e of eventosRestauracion(restauracion, p.reversion)) p.bases.sqlite.transaction(() => bitacora.registrar(CONTEXTO_SISTEMA, e))();
  const v = bitacora.verificar();
  assert.equal(v.valida, true, 'the chain stays valid');
  return /** @type {any} */ (bitacora.porSeq(v.total));
};

/**
 * A database left by the previous release: every migration but the last one.
 * @param {Rutas} r
 * @returns {string} the pending version
 */
const bdVersionAnterior = (r) => {
  const viejas = path.join(r.dir, 'migraciones-viejas');
  mkdirSync(viejas);
  const archivos = readdirSync(DIR).filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f)).sort();
  for (const f of archivos.slice(0, -1)) copyFileSync(path.join(DIR, f), path.join(viejas, f));
  const bd = abrirSqlite(r.rutaBd);
  try {
    migrar(bd, viejas, reloj);
  } finally {
    bd.close();
  }
  return archivos[archivos.length - 1].replace(/\.sql$/, '');
};

/**
 * @param {string} ruta
 * @param {string} version
 */
const tieneVersion = (ruta, version) => {
  const bd = new Database(ruta, { readonly: true });
  try {
    return bd.prepare('SELECT COUNT(*) FROM esquema_version WHERE version = ?').pluck().get(version) === 1;
  } finally {
    bd.close();
  }
};

test('C04a: the swap reads the last seq/hash of the replaced chain and backup.restaurar carries it', async () => {
  await escenario(async (r) => {
    const anterior = crearBd(r.rutaBd, 'ANTERIOR', 3);
    dejarStaging(r, 'RESTAURADA');
    const restauracion = await aplicarSwap(r);
    assert.deepEqual(restauracion.cadenaAnterior, anterior);
    assert.equal(restauracion.copiaAnteriorValida, true, 'a copy of a readable previous database is a valid rollback target');
    assert.ok(restauracion.copiaAnterior && existsSync(restauracion.copiaAnterior));
    if (process.platform !== 'win32') assert.equal(statSync(restauracion.copiaAnterior).mode & 0o777, 0o600);

    const p = await prepararBaseDeDatos(opciones(r, { restauracion }));
    try {
      assert.equal(p.reversion, null);
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['RESTAURADA']);
      const evento = registrarEventos(p, restauracion);
      assert.equal(evento.accion, 'backup.restaurar');
      const despues = evento.cambios[0].despues;
      assert.equal(despues.estado, 'aplicada');
      assert.equal(despues.ultimoSeqAnterior, anterior.seq);
      assert.equal(despues.ultimoHashAnterior, anterior.hash, 'the previous hash is recorded, not redacted');
    } finally {
      p.bases.cerrar();
    }
  });
});

test('C30: a checked 0600 copy is made before pending migrations; none when up to date', async () => {
  await escenario(async (r) => {
    const pendiente = bdVersionAnterior(r);
    const p = await prepararBaseDeDatos(opciones(r));
    const copia = path.join(r.dirBackups, `antes-de-migrar-${pendiente}.db`);
    try {
      assert.deepEqual(p.aplicadas, [pendiente]);
      assert.equal(p.copiaMigracion, copia);
    } finally {
      p.bases.cerrar();
    }
    if (process.platform !== 'win32') assert.equal(statSync(copia).mode & 0o777, 0o600);
    const c = new Database(copia, { readonly: true, fileMustExist: true });
    try {
      assert.equal(c.prepare('PRAGMA integrity_check').pluck().get(), 'ok');
    } finally {
      c.close();
    }
    assert.ok(!tieneVersion(copia, pendiente), 'the copy was taken before migrating');
    assert.ok(tieneVersion(r.rutaBd, pendiente));

    const antes = readdirSync(r.dirBackups);
    const q = await prepararBaseDeDatos(opciones(r));
    try {
      assert.deepEqual(q.aplicadas, []);
      assert.equal(q.copiaMigracion, null);
    } finally {
      q.bases.cerrar();
    }
    assert.deepEqual(readdirSync(r.dirBackups), antes, 'no copy when there is nothing to migrate');
  });
});

test('C30: an earlier copy with the same name is never overwritten', async () => {
  await escenario(async (r) => {
    const pendiente = bdVersionAnterior(r);
    mkdirSync(r.dirBackups);
    writeFileSync(path.join(r.dirBackups, `antes-de-migrar-${pendiente}.db`), 'copia anterior');
    const p = await prepararBaseDeDatos(opciones(r));
    try {
      assert.equal(p.copiaMigracion, path.join(r.dirBackups, `antes-de-migrar-${pendiente}-${MARCA}.db`));
    } finally {
      p.bases.cerrar();
    }
  });
});

test('C30: the empty database of a first start is migrated without a copy', async () => {
  await escenario(async (r) => {
    const p = await prepararBaseDeDatos(opciones(r));
    try {
      assert.ok(p.aplicadas.length > 0);
      assert.equal(p.copiaMigracion, null);
    } finally {
      p.bases.cerrar();
    }
    assert.ok(!existsSync(r.dirBackups));
  });
});

test('C30: if the copy cannot be made, startup aborts before migrating', async () => {
  await escenario(async (r) => {
    const pendiente = bdVersionAnterior(r);
    // The backups path is a file: the copy cannot be created.
    writeFileSync(r.dirBackups, 'no es una carpeta');
    await assert.rejects(prepararBaseDeDatos(opciones(r)), (err) => {
      assert.ok(err instanceof ErrorArranque);
      assert.match(err.message, /No se aplicó ninguna migración/);
      return true;
    });
    assert.ok(!tieneVersion(r.rutaBd, pendiente), 'nothing was migrated');
  });
});

test('C03: a restored database that fails to migrate is rolled back; startup goes on and the failure is audited', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'ANTERIOR');
    dejarStaging(r, 'RESTAURADA');
    const restauracion = await aplicarSwap(r);
    /** @type {NonNullable<import('../src/plataforma/db/arranque.js').OpcionesArranque['migrar']>} */
    const migrarQueFalla = (sqlite, dir, rl) => {
      if (sqlite.prepare("SELECT 1 FROM proveedores WHERE nombre = 'RESTAURADA'").get()) throw new Error('fallo simulado de migración');
      return migrar(sqlite, dir, rl);
    };

    const p = await prepararBaseDeDatos(opciones(r, { restauracion, migrar: migrarQueFalla }));
    try {
      assert.ok(p.reversion);
      assert.equal(p.reversion.copiaAnterior, restauracion.copiaAnterior);
      assert.match(p.reversion.error, /fallo simulado/);
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['ANTERIOR']);

      const evento = registrarEventos(p, restauracion);
      assert.equal(evento.accion, 'backup.restauracion_fallida');
      assert.equal(evento.resultado, 'FALLIDO');
      assert.equal(evento.cambios[0].despues.sha256, restauracion.sha256);
      assert.equal(evento.cambios[0].despues.estado, 'revertida');
      assert.equal(p.bases.sqlite.prepare("SELECT COUNT(*) FROM auditoria WHERE accion = 'backup.restaurar'").pluck().get(), 0);
    } finally {
      p.bases.cerrar();
    }
    assert.ok(restauracion.copiaAnterior && existsSync(restauracion.copiaAnterior), 'the pre-restore copy is kept');
  });
});

test('C03: a staging from a newer or different version is rejected at startup and the current database stays', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'ANTERIOR');
    dejarStaging(r, 'RESTAURADA', (db) => db.prepare(
      "INSERT INTO esquema_version (version, aplicada_en, sha256) VALUES ('9999_futura', '2026-11-26T00:00:00Z', 'abc')",
    ).run());
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion && restauracion.rechazada && !restauracion.aplicada);
    assert.ok(restauracion.motivo);
    assert.match(restauracion.motivo, MENSAJE_VERSION);
    assert.ok(restauracion.rechazado && existsSync(restauracion.rechazado), 'the rejected staging is kept');
    assert.ok(!existsSync(path.join(r.dir, NOMBRE_STAGING)), 'staging is no longer pending');
    const p = await prepararBaseDeDatos(opciones(r, { restauracion }));
    try {
      assert.equal(p.reversion, null);
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['ANTERIOR']);
      const evento = registrarEventos(p, restauracion);
      assert.equal(evento.accion, 'backup.restauracion_rechazada');
      assert.equal(evento.resultado, 'RECHAZADO');
      assert.equal(evento.cambios[0].despues.estado, 'rechazada');
    } finally {
      p.bases.cerrar();
    }
  });
});

test('C03: a manual staging that is not SQLite is rejected and renamed, never deleted', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'ACTUAL');
    writeFileSync(path.join(r.dir, NOMBRE_STAGING), 'esto no es una base de datos SQLite');
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion && restauracion.rechazada && !restauracion.aplicada);
    assert.ok(restauracion.motivo);
    assert.match(restauracion.motivo, /no es una base de datos SQLite/);
    assert.ok(restauracion.rechazado && existsSync(restauracion.rechazado), 'the rejected staging is kept');
    assert.ok(!existsSync(path.join(r.dir, NOMBRE_STAGING)));
    const p = await prepararBaseDeDatos(opciones(r, { restauracion }));
    try {
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['ACTUAL']);
    } finally {
      p.bases.cerrar();
    }
  });
});

test('C03: a manual staging with a foreign table is rejected and renamed; the rejection is audited', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'ACTUAL');
    dejarStaging(r, 'RESTAURADA', (db) => db.exec('CREATE TABLE intrusa (x TEXT)'));
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion && restauracion.rechazada && !restauracion.aplicada);
    assert.ok(restauracion.motivo);
    assert.match(restauracion.motivo, /que la aplicación no crea/);
    assert.ok(restauracion.rechazado && existsSync(restauracion.rechazado));
    const p = await prepararBaseDeDatos(opciones(r, { restauracion }));
    try {
      assert.equal(p.reversion, null);
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['ACTUAL']);
      const evento = registrarEventos(p, restauracion);
      assert.equal(evento.accion, 'backup.restauracion_rechazada');
      assert.equal(evento.cambios[0].despues.rechazado, restauracion.rechazado);
    } finally {
      p.bases.cerrar();
    }
  });
});

test('a valid manual staging recovers a corrupt live database; the corrupt file is set aside', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'CORRUPTA');
    writeFileSync(r.rutaBd, 'esto no es una base de datos SQLite');
    rmSync(`${r.rutaBd}-wal`, { force: true });
    rmSync(`${r.rutaBd}-shm`, { force: true });
    dejarStaging(r, 'RESTAURADA');
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion?.aplicada, 'the valid staging is applied even with a corrupt live database');
    assert.equal(restauracion.copiaAnteriorValida, false, 'a corrupt-aside copy is not a valid rollback target');
    assert.ok(restauracion.copiaAnterior && /\.corrupta-/.test(restauracion.copiaAnterior), 'the corrupt database is set aside with an identifiable name');
    assert.ok(existsSync(restauracion.copiaAnterior), 'the corrupt database is kept for inspection');
    const p = await prepararBaseDeDatos(opciones(r, { restauracion }));
    try {
      assert.equal(p.reversion, null);
      assert.deepEqual(p.bases.sqlite.prepare('SELECT nombre FROM proveedores').pluck().all(), ['RESTAURADA']);
    } finally {
      p.bases.cerrar();
    }
  });
});

test('a restored database that fails to migrate over a corrupt previous database is not rolled back; startup aborts and both files are kept', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'CORRUPTA');
    writeFileSync(r.rutaBd, 'esto no es una base de datos SQLite');
    rmSync(`${r.rutaBd}-wal`, { force: true });
    rmSync(`${r.rutaBd}-shm`, { force: true });
    dejarStaging(r, 'RESTAURADA');
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion?.aplicada);
    assert.equal(restauracion.copiaAnteriorValida, false);
    assert.ok(restauracion.copiaAnterior && existsSync(restauracion.copiaAnterior));
    /** @type {NonNullable<import('../src/plataforma/db/arranque.js').OpcionesArranque['migrar']>} */
    const migrarQueFalla = (sqlite, dir, rl) => {
      if (sqlite.prepare("SELECT 1 FROM proveedores WHERE nombre = 'RESTAURADA'").get()) throw new Error('fallo simulado de migración');
      return migrar(sqlite, dir, rl);
    };
    await assert.rejects(prepararBaseDeDatos(opciones(r, { restauracion, migrar: migrarQueFalla })), (err) => {
      assert.ok(err instanceof ErrorArranque);
      assert.match(err.message, /no se puede volver atrás/);
      assert.match(err.message, /intervenga a mano/);
      return true;
    });
    // Neither the restored database nor the corrupt-aside copy is replaced or deleted.
    assert.ok(existsSync(restauracion.copiaAnterior), 'the corrupt-aside copy is kept');
    const bd = abrirSqlite(r.rutaBd);
    try {
      assert.deepEqual(
        bd.prepare('SELECT nombre FROM proveedores').pluck().all(),
        ['RESTAURADA'],
        'the restored database was not replaced by the corrupt one',
      );
    } finally {
      bd.close();
    }
  });
});

test('a corrupt live database and an invalid staging leave everything in place and startup still fails on the corrupt database', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'CORRUPTA');
    const corrupto = Buffer.from('esto no es una base de datos SQLite', 'utf8');
    writeFileSync(r.rutaBd, corrupto);
    rmSync(`${r.rutaBd}-wal`, { force: true });
    rmSync(`${r.rutaBd}-shm`, { force: true });
    // A version mismatch is still rejected without a live schema (recovery validation).
    dejarStaging(r, 'RESTAURADA', (db) => db.prepare(
      "INSERT INTO esquema_version (version, aplicada_en, sha256) VALUES ('9999_futura', '2026-11-26T00:00:00Z', 'abc')",
    ).run());
    const restauracion = await llamarRestauracion(r);
    assert.ok(restauracion && restauracion.rechazada && !restauracion.aplicada);
    assert.ok(restauracion.motivo);
    assert.match(restauracion.motivo, MENSAJE_VERSION);
    assert.ok(restauracion.rechazado && existsSync(restauracion.rechazado), 'the rejected staging is kept');
    assert.ok(existsSync(r.rutaBd), 'the corrupt database is left in place');
    assert.deepEqual(readFileSync(r.rutaBd), corrupto, 'the corrupt database was not touched');
    // The corrupt database is still there and cannot be opened: startup fails (as today).
    await assert.rejects(prepararBaseDeDatos(opciones(r, { restauracion })));
  });
});

test('without a restore swap a migration failure still aborts startup', async () => {
  await escenario(async (r) => {
    crearBd(r.rutaBd, 'ACTUAL');
    const falla = () => { throw new Error('migración rota'); };
    await assert.rejects(prepararBaseDeDatos(opciones(r, { migrar: falla })), /migración rota/);
  });
});
