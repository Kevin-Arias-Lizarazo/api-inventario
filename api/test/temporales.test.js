// @ts-check
// C18: DATA_DIR/tmp is the temp folder (multer uploads and staging), on disk instead of the
// /tmp tmpfs (RAM). It is private (0700), emptied at every start, and config keeps every
// persistent path out of it, including APP_UPLOADS_BACKUPS_DIR. (multer's use of it is covered
// in instalacion-subida.test.js; the uploads ZIP now lives in uploads-backups, see
// respaldo-uploads.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, statSync, existsSync, chmodSync, rmSync } from 'node:fs';
import { prepararDirTemporal } from '../src/plataforma/archivos/temporales.js';
import { cargarConfig, ErrorConfiguracion } from '../src/config/index.js';
import { crearRepositorioRespaldo } from '../src/modulos/respaldo/repositorio.js';

const DATOS = '/tmp/datos-prueba';

/** @param {(dir: string) => Promise<void>} fn */
const conDirectorio = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'temporales-'));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('startup: creates the temp folder with mode 0700', async () => {
  await conDirectorio(async (dir) => {
    const tmp = path.join(dir, 'datos', 'tmp');
    assert.equal(await prepararDirTemporal(tmp), 0);
    assert.ok(statSync(tmp).isDirectory());
    if (process.platform !== 'win32') assert.equal(statSync(tmp).mode & 0o777, 0o700);
  });
});

test('startup: empties leftovers (files and folders), fixes the mode and leaves the rest of DATA_DIR alone', async () => {
  await conDirectorio(async (dir) => {
    const tmp = path.join(dir, 'tmp');
    mkdirSync(path.join(tmp, 'carpeta'), { recursive: true });
    writeFileSync(path.join(tmp, 'subida-cortada'), 'x');
    writeFileSync(path.join(tmp, 'carpeta', 'inventario-zip.zip'), 'y');
    chmodSync(tmp, 0o755);
    writeFileSync(path.join(dir, 'inventario.db'), 'db');
    writeFileSync(path.join(dir, 'restaurar-pendiente.db'), 'staging');

    assert.equal(await prepararDirTemporal(tmp), 2);
    assert.deepEqual(readdirSync(tmp), []);
    if (process.platform !== 'win32') assert.equal(statSync(tmp).mode & 0o777, 0o700);
    // The database and a pending restore live next to the database, outside the temp folder.
    assert.ok(existsSync(path.join(dir, 'inventario.db')));
    assert.ok(existsSync(path.join(dir, 'restaurar-pendiente.db')));
  });
});

test('config: dirTemporal is DATA_DIR/tmp', () => {
  assert.equal(cargarConfig({ NODE_ENV: 'test', DATA_DIR: DATOS }).dirTemporal, path.join(path.resolve(DATOS), 'tmp'));
});

test('config: no persistent path may live inside DATA_DIR/tmp (it is emptied at every start)', () => {
  /** @type {[string, string][]} */
  const casos = [
    ['APP_UPLOADS_DIR', 'tmp'], ['APP_BACKUPS_DIR', 'tmp/backups'], ['APP_LOGS_DIR', 'tmp'],
    ['APP_UPLOADS_BACKUPS_DIR', 'tmp/uploads-backups'],
    ['INVENTARIO_DB', 'tmp/inventario.db'], ['SESIONES_DB', 'tmp/sesiones.db'], ['AUTH_SECRET_FILE', 'tmp/.env.auth'],
  ];
  for (const [variable, valor] of casos) {
    assert.throws(() => cargarConfig({ NODE_ENV: 'test', DATA_DIR: DATOS, [variable]: valor }), (/** @type {unknown} */ err) => {
      assert.ok(err instanceof ErrorConfiguracion);
      assert.match(err.message, new RegExp(`- ${variable}: no puede apuntar a DATA_DIR/tmp`));
      return true;
    }, variable);
  }
  // A sibling whose name only starts with "tmp" is fine.
  const c = cargarConfig({ NODE_ENV: 'test', DATA_DIR: DATOS, APP_BACKUPS_DIR: 'tmp-respaldos' });
  assert.equal(c.dirBackups, path.join(path.resolve(DATOS), 'tmp-respaldos'));
});

test('the temporary path helper keeps building inside the configured temp folder', () => {
  const repo = crearRepositorioRespaldo(/** @type {any} */ ({
    sqlite: null,
    rutaBd: '/datos/inventario.db',
    dirBackups: '/datos/backups',
    dirUploads: '/datos/uploads',
    dirTemporal: '/datos/tmp',
    dirUploadsBackups: '/datos/uploads-backups',
    zip: null,
    escritorZip: null,
    resumen: { sha256Archivo: async () => '' },
    aleatorio: { uuid: () => 'uuid-1' },
  }));
  assert.equal(repo.rutaTemporal('.zip'), path.join(path.resolve('/datos/tmp'), 'inventario-uuid-1.zip'));
});
