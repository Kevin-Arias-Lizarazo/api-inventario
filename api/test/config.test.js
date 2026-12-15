// @ts-check
// SEG-3 and C10: environment validation (Spanish, value-free errors) and the signing key that is
// generated once and persisted in DATA_DIR when SECRETO_FIRMA is empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, writeFileSync, readFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { cargarConfig, ErrorConfiguracion } from '../src/config/index.js';
import { resolverSecretoFirma } from '../src/plataforma/seguridad/secreto-firma.js';
import { crearAleatorioNode } from '../src/dependencias/cripto-node.js';

const aleatorio = crearAleatorioNode();
const DEV = 'dev-solo-local-cambiar-0123456789abcdef0123456789abcdef';

/** @param {(dir: string) => Promise<void> | void} fn */
const conDirectorio = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'config-'));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** @param {NodeJS.ProcessEnv} env */
const config = (env) => cargarConfig({ NODE_ENV: 'test', DATA_DIR: '/tmp/datos-prueba', ...env });

/**
 * Asserts that the configuration is rejected with an ErrorConfiguracion that names the variable
 * and never echoes the given value.
 * @param {NodeJS.ProcessEnv} env @param {string} variable @param {RegExp} motivo
 */
const rechaza = (env, variable, motivo) => {
  assert.throws(() => config(env), (/** @type {unknown} */ err) => {
    assert.ok(err instanceof ErrorConfiguracion);
    assert.match(err.message, /^Configuración inválida/);
    assert.match(err.message, new RegExp(`- ${variable}: `));
    assert.match(err.message, motivo);
    for (const valor of Object.values(env)) if (valor && valor.length > 3) assert.ok(!err.message.includes(valor), 'value echoed');
    return true;
  });
};

// ---- SECRETO_FIRMA (C10) ----

test('SECRETO_FIRMA is optional: absent or blank -> null (the persisted key is used)', () => {
  const c = config({});
  assert.equal(c.secretoFirmaEntorno, null);
  assert.equal(c.archivoSecretoFirma, path.join(path.resolve('/tmp/datos-prueba'), 'secreto-firma'));
  assert.equal(config({ SECRETO_FIRMA: '' }).secretoFirmaEntorno, null);
  assert.equal(config({ SECRETO_FIRMA: '   ' }).secretoFirmaEntorno, null);
  assert.equal(config({ SECRETO_FIRMA: 'k'.repeat(40) }).secretoFirmaEntorno, 'k'.repeat(40));
});

test('SECRETO_FIRMA_FILE stays a path alias of the persisted key', () => {
  const c = config({ SECRETO_FIRMA_FILE: 'claves/firma.txt' });
  assert.equal(c.archivoSecretoFirma, path.join(path.resolve('/tmp/datos-prueba'), 'claves/firma.txt'));
  assert.equal(c.archivoSecretoFirmaAnterior, null);
});

test('SECRETO_FIRMA shorter than 32 characters is rejected without echoing it', () => {
  rechaza({ SECRETO_FIRMA: 'corta-pero-no-vacia' }, 'SECRETO_FIRMA', /al menos 32 caracteres/);
});

test('production rejects the published dev/test signing keys; development accepts them', () => {
  rechaza({ NODE_ENV: 'production', SECRETO_FIRMA: DEV }, 'SECRETO_FIRMA', /valor de ejemplo/);
  rechaza({ NODE_ENV: 'production', SECRETO_FIRMA: 'pruebas-0123456789abcdef0123456789abcdef0123456789' }, 'SECRETO_FIRMA', /valor de ejemplo/);
  assert.equal(config({ NODE_ENV: 'development', SECRETO_FIRMA: DEV }).secretoFirmaEntorno, DEV);
  assert.equal(config({ NODE_ENV: 'production' }).secretoFirmaEntorno, null);
  // Any other key of 32+ characters is accepted (base semantics: only published examples are banned).
  assert.equal(config({ NODE_ENV: 'production', SECRETO_FIRMA: 'x'.repeat(40) }).secretoFirmaEntorno, 'x'.repeat(40));
});

test('APP_UPLOADS_DIR cannot be the folder that holds the secrets (the uploads ZIP would carry them)', () => {
  rechaza({ APP_UPLOADS_DIR: '.' }, 'APP_UPLOADS_DIR', /secretos/);
  rechaza({ APP_UPLOADS_DIR: 'privado', AUTH_SECRET_FILE: 'privado/.env.auth' }, 'APP_UPLOADS_DIR', /secretos/);
  assert.equal(config({}).dirUploads, path.join(path.resolve('/tmp/datos-prueba'), 'uploads'));
});

test('persistent paths cannot live in DATA_DIR/tmp', () => {
  rechaza({ INVENTARIO_DB: 'tmp/inventario.db' }, 'INVENTARIO_DB', /temporal/);
  rechaza({ APP_LOGS_DIR: 'tmp/logs' }, 'APP_LOGS_DIR', /temporal/);
  rechaza({ APP_UPLOADS_BACKUPS_DIR: 'tmp/uploads-backups' }, 'APP_UPLOADS_BACKUPS_DIR', /temporal/);
  assert.equal(config({}).dirTemporal, path.join(path.resolve('/tmp/datos-prueba'), 'tmp'));
});

// ---- APP_UPLOADS_DIR must not overlap the other data folders ----

test('APP_UPLOADS_DIR cannot be or sit inside APP_BACKUPS_DIR, nor contain it', () => {
  rechaza({ APP_UPLOADS_DIR: 'backups', APP_BACKUPS_DIR: 'backups' }, 'APP_UPLOADS_DIR', /APP_BACKUPS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'backups/imagenes' }, 'APP_UPLOADS_DIR', /APP_BACKUPS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'datos-x', APP_BACKUPS_DIR: 'datos-x/backups' }, 'APP_UPLOADS_DIR', /APP_BACKUPS_DIR/);
});

test('APP_UPLOADS_DIR cannot be or sit inside APP_LOGS_DIR, nor contain it', () => {
  rechaza({ APP_UPLOADS_DIR: 'logs', APP_LOGS_DIR: 'logs' }, 'APP_UPLOADS_DIR', /APP_LOGS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'logs/imagenes' }, 'APP_UPLOADS_DIR', /APP_LOGS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'datos-x', APP_LOGS_DIR: 'datos-x/logs' }, 'APP_UPLOADS_DIR', /APP_LOGS_DIR/);
});

test('APP_UPLOADS_DIR cannot be or sit inside the sessions folder, nor contain it', () => {
  // The sessions folder is the directory of SESIONES_DB (default DATA_DIR/sesiones).
  rechaza({ APP_UPLOADS_DIR: 'sesiones' }, 'APP_UPLOADS_DIR', /SESIONES_DB/);
  rechaza({ APP_UPLOADS_DIR: 'sesiones/copias' }, 'APP_UPLOADS_DIR', /SESIONES_DB/);
  rechaza({ APP_UPLOADS_DIR: 'datos-x', SESIONES_DB: 'datos-x/sesiones/otra.db' }, 'APP_UPLOADS_DIR', /SESIONES_DB/);
});

test('APP_UPLOADS_DIR cannot be or sit inside APP_UPLOADS_BACKUPS_DIR, nor contain it', () => {
  rechaza({ APP_UPLOADS_DIR: 'uploads-backups' }, 'APP_UPLOADS_DIR', /APP_UPLOADS_BACKUPS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'uploads-backups/imagenes' }, 'APP_UPLOADS_DIR', /APP_UPLOADS_BACKUPS_DIR/);
  rechaza({ APP_UPLOADS_DIR: 'datos-x', APP_UPLOADS_BACKUPS_DIR: 'datos-x/copias' }, 'APP_UPLOADS_DIR', /APP_UPLOADS_BACKUPS_DIR/);
});

test('the overlap error names the variable and never echoes the configured paths', () => {
  assert.throws(
    () => config({ APP_UPLOADS_DIR: 'carpeta-del-cliente-7', APP_BACKUPS_DIR: 'carpeta-del-cliente-7' }),
    (/** @type {unknown} */ err) => {
      assert.ok(err instanceof ErrorConfiguracion);
      assert.match(err.message, /^Configuración inválida/);
      assert.match(err.message, /- APP_UPLOADS_DIR: /);
      assert.match(err.message, /APP_BACKUPS_DIR/);
      assert.ok(!err.message.includes('carpeta-del-cliente-7'), 'path echoed');
      return true;
    },
  );
});

test('the default folders and non-overlapping siblings still start', () => {
  const datos = path.resolve('/tmp/datos-prueba');
  const c = config({});
  assert.equal(c.dirUploads, path.join(datos, 'uploads'));
  assert.equal(c.dirBackups, path.join(datos, 'backups'));
  assert.equal(c.dirLogs, path.join(datos, 'logs'));
  assert.equal(c.dirUploadsBackups, path.join(datos, 'uploads-backups'));
  assert.equal(path.dirname(c.rutaBdSesiones), path.join(datos, 'sesiones'));
  // Prefix-sharing names are different folders, not nesting.
  const otro = config({ APP_LOGS_DIR: 'uploads2', APP_BACKUPS_DIR: 'backups-viejos', APP_UPLOADS_DIR: 'subidas' });
  assert.equal(otro.dirUploads, path.join(datos, 'subidas'));
  assert.equal(otro.dirLogs, path.join(datos, 'uploads2'));
});

// ---- APP_UPLOADS_BACKUPS_DIR (second destination for the uploaded-file backups) ----

test('APP_UPLOADS_BACKUPS_DIR: defaults to uploads-backups and accepts relative or absolute paths', () => {
  const datos = path.resolve('/tmp/datos-prueba');
  assert.equal(config({}).dirUploadsBackups, path.join(datos, 'uploads-backups'));
  assert.equal(config({ APP_UPLOADS_BACKUPS_DIR: 'copias/imagenes' }).dirUploadsBackups, path.join(datos, 'copias/imagenes'));
  const absoluta = path.resolve(os.tmpdir(), 'respaldos-uploads');
  assert.equal(config({ APP_UPLOADS_BACKUPS_DIR: absoluta }).dirUploadsBackups, absoluta);
  // The default does not disturb the other destinations.
  assert.equal(config({}).dirUploads, path.join(datos, 'uploads'));
  assert.equal(config({}).dirBackups, path.join(datos, 'backups'));
});

test('APP_UPLOADS_BACKUPS_DIR inside DATA_DIR/tmp is rejected without echoing the value', () => {
  rechaza({ APP_UPLOADS_BACKUPS_DIR: 'tmp/copias-de-imagenes' }, 'APP_UPLOADS_BACKUPS_DIR', /temporal/);
});

// ---- AUTH_RECOVERY_SECRET (SEG-3) ----

test('AUTH_RECOVERY_SECRET: empty, or at least 24 characters (trimmed)', () => {
  assert.equal(config({}).secretoRecuperacionEntorno, '');
  assert.equal(config({ AUTH_RECOVERY_SECRET: '   ' }).secretoRecuperacionEntorno, '');
  assert.equal(config({ AUTH_RECOVERY_SECRET: ` ${'r'.repeat(24)} ` }).secretoRecuperacionEntorno, 'r'.repeat(24));
  rechaza({ AUTH_RECOVERY_SECRET: 'clave-recuperacion-23ch' }, 'AUTH_RECOVERY_SECRET', /al menos 24 caracteres/);
  rechaza({ AUTH_RECOVERY_SECRET: ` ${'r'.repeat(23)} ` }, 'AUTH_RECOVERY_SECRET', /al menos 24 caracteres/);
});

test('other errors are Spanish too (INSTALL_TOKEN in production, invalid PORT)', () => {
  rechaza({ NODE_ENV: 'production', INSTALL_TOKEN: 'token-fijo-de-pruebas-123' }, 'INSTALL_TOKEN', /no se permite en producción/);
  rechaza({ PORT: 'ochenta' }, 'PORT', /número/);
});

// ---- NUBE_* (S1: cloud sync emitter disabled by default, no automatic start) ----

test('NUBE_SYNC_HABILITADA is false by default and only the literal true enables it', () => {
  const datos = path.resolve('/tmp/datos-prueba');
  const c = config({});
  assert.equal(c.nubeSyncHabilitada, false);
  assert.equal(config({ NUBE_SYNC_HABILITADA: 'false' }).nubeSyncHabilitada, false);
  assert.equal(config({ NUBE_SYNC_HABILITADA: 'true' }).nubeSyncHabilitada, true);
  assert.equal(c.rutaColaNube, path.join(datos, 'nube', 'cola.db'));
  assert.equal(c.archivoCredencialNube, path.join(datos, 'nube-credencial'));
});

test('NUBE_URL is the sync base URL, optional by default', () => {
  const c = config({});
  assert.equal(c.nubeUrl, '');
  assert.equal(config({ NUBE_URL: 'https://nube.ejemplo.com:9000/' }).nubeUrl, 'https://nube.ejemplo.com:9000');
});

test('NUBE_SYNC_HABILITADA rejects any value other than true or false without echoing it', () => {
  rechaza({ NUBE_SYNC_HABILITADA: 'sincronizar' }, 'NUBE_SYNC_HABILITADA', /debe ser uno de: true, false/);
  rechaza({ NUBE_SYNC_HABILITADA: '1' }, 'NUBE_SYNC_HABILITADA', /debe ser uno de: true, false/);
});

test('NUBE_COLA_FILE and NUBE_CREDENCIAL_FILE accept relative or absolute paths', () => {
  const datos = path.resolve('/tmp/datos-prueba');
  const c = config({ NUBE_COLA_FILE: 'sincronizacion/outbox.db', NUBE_CREDENCIAL_FILE: 'claves/nube.txt' });
  assert.equal(c.rutaColaNube, path.join(datos, 'sincronizacion/outbox.db'));
  assert.equal(c.archivoCredencialNube, path.join(datos, 'claves/nube.txt'));
  const absoluta = path.resolve(datos, 'fuera', 'credencial-nube');
  assert.equal(config({ NUBE_CREDENCIAL_FILE: absoluta }).archivoCredencialNube, absoluta);
  assert.equal(config({ NUBE_COLA_FILE: absoluta }).rutaColaNube, absoluta);
});

test('the sync queue and the cloud credential cannot live in DATA_DIR/tmp', () => {
  rechaza({ NUBE_COLA_FILE: 'tmp/cola.db' }, 'NUBE_COLA_FILE', /temporal/);
  rechaza({ NUBE_CREDENCIAL_FILE: 'tmp/credencial' }, 'NUBE_CREDENCIAL_FILE', /temporal/);
});

test('APP_UPLOADS_DIR cannot hold the cloud credential file and cannot be the queue folder', () => {
  rechaza({ APP_UPLOADS_DIR: 'claves-nube', NUBE_CREDENCIAL_FILE: 'claves-nube/credencial' }, 'APP_UPLOADS_DIR', /secretos/);
  rechaza({ APP_UPLOADS_DIR: 'nube' }, 'APP_UPLOADS_DIR', /NUBE_COLA_FILE/);
  rechaza({ APP_UPLOADS_DIR: 'otra' , NUBE_COLA_FILE: 'otra/cola.db' }, 'APP_UPLOADS_DIR', /NUBE_COLA_FILE/);
});

// ---- Persisted signing key (C10) ----

test('generates the key once: 32 random bytes, file created with mode 0600', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'datos', 'secreto-firma');
    const r = await resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio });
    assert.equal(r.origen, 'generado');
    assert.match(r.secreto, /^[A-Za-z0-9_-]{43}$/); // base64url of 32 bytes
    assert.equal(readFileSync(archivo, 'utf8').trim(), r.secreto);
    if (process.platform !== 'win32') assert.equal(statSync(archivo).mode & 0o777, 0o600);
  });
});

test('reuses the existing file on the next start', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    const primero = await resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio });
    const segundo = await resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio });
    assert.deepEqual(segundo, { secreto: primero.secreto, origen: 'archivo' });
  });
});

test('SECRETO_FIRMA from the environment wins and no file is written', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    writeFileSync(archivo, 'a'.repeat(43));
    assert.deepEqual(await resolverSecretoFirma({ archivo, desdeEntorno: 'e'.repeat(40), aleatorio }), { secreto: 'e'.repeat(40), origen: 'entorno' });
    const otro = path.join(dir, 'nunca-creado');
    await resolverSecretoFirma({ archivo: otro, desdeEntorno: 'e'.repeat(40), aleatorio });
    assert.ok(!existsSync(otro));
  });
});

test('race on first start (EEXIST): the key written by the other process is used', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    const rival = 'r'.repeat(43);
    // The "other process" creates the file between our read and our exclusive write.
    const carrera = { ...aleatorio, token: () => { writeFileSync(archivo, `${rival}\n`); return 'n'.repeat(43); } };
    assert.deepEqual(await resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio: carrera }), { secreto: rival, origen: 'archivo' });
    assert.equal(readFileSync(archivo, 'utf8').trim(), rival);
  });
});

test('the pre-C10 DATA_DIR/.secreto-firma is read when the canonical file is absent (no silent rotation)', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    const anterior = path.join(dir, '.secreto-firma');
    const viejo = 'v'.repeat(43);
    writeFileSync(anterior, `${viejo}\n`);
    assert.deepEqual(await resolverSecretoFirma({ archivo, archivoAnterior: anterior, desdeEntorno: null, aleatorio }), { secreto: viejo, origen: 'anterior' });
    assert.ok(!existsSync(archivo), 'the legacy key is not copied or rotated automatically');
    // The canonical file wins once it exists.
    writeFileSync(archivo, `${'c'.repeat(43)}\n`);
    assert.deepEqual(await resolverSecretoFirma({ archivo, archivoAnterior: anterior, desdeEntorno: null, aleatorio }), { secreto: 'c'.repeat(43), origen: 'archivo' });
  });
});

test('an empty or damaged key file stops startup with an actionable message (content not echoed)', async () => {
  await conDirectorio(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    writeFileSync(archivo, 'corta');
    await assert.rejects(resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio }), (/** @type {unknown} */ err) => {
      assert.ok(err instanceof ErrorConfiguracion);
      assert.match(err.message, /vacío o dañado/);
      assert.ok(!err.message.includes('corta'));
      return true;
    });
  });
});
