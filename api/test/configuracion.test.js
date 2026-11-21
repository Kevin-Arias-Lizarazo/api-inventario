// @ts-check
// Deployment configuration: both profiles (on-premise loopback and server behind a TLS proxy)
// must start from validated environment variables only, with on-premise as the safe default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cargarConfig } from '../src/config/index.js';
import { resolverSecretoFirma } from '../src/plataforma/seguridad/secreto-firma.js';
import { crearAleatorioNode } from '../src/dependencias/cripto-node.js';

const aleatorio = crearAleatorioNode();
/** @type {any[]} */
const registros = [];
/** @type {import('../src/dependencias/contratos.js').Registro} */
const registro = /** @type {any} */ ({
  info: (/** @type {unknown} */ o, /** @type {string} */ m) => registros.push({ o, m }),
  warn: () => {}, error: () => {}, debug: () => {}, trace: () => {}, fatal: () => {},
});

const DEV_PUBLICO = 'dev-solo-local-cambiar-0123456789abcdef0123456789abcdef';

/** @param {(dir: string) => Promise<void>} fn */
const conDirTemporal = async (fn) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inv-config-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

test('config: SECRETO_FIRMA is optional and defaults to a file inside DATA_DIR', () => {
  const c = cargarConfig({ NODE_ENV: 'production', DATA_DIR: '/data' });
  assert.equal(c.secretoFirma, null);
  assert.equal(c.archivoSecretoFirma, path.resolve('/data', '.secreto-firma'));
});

test('config: a public example SECRETO_FIRMA stops production startup without echoing it', () => {
  assert.throws(
    () => cargarConfig({ NODE_ENV: 'production', SECRETO_FIRMA: DEV_PUBLICO }),
    (/** @type {Error} */ e) => /SECRETO_FIRMA/.test(e.message) && !e.message.includes(DEV_PUBLICO),
  );
  assert.throws(() => cargarConfig({ NODE_ENV: 'production', SECRETO_FIRMA: 'x'.repeat(40) }), /SECRETO_FIRMA/);
  // Development keeps working with the committed dev value.
  assert.equal(cargarConfig({ NODE_ENV: 'development', SECRETO_FIRMA: DEV_PUBLICO }).secretoFirma, DEV_PUBLICO);
});

test('config: a short SECRETO_FIRMA is rejected in every environment', () => {
  assert.throws(() => cargarConfig({ SECRETO_FIRMA: 'corto' }), /at least 32 characters/);
});

test('signing secret: generated once, persisted with 0600 and stable across restarts', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, 'sub', '.secreto-firma');
    const a = await resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro });
    assert.ok(a.length >= 32);
    assert.equal((await readFile(archivo, 'utf8')).trim(), a);
    if (process.platform !== 'win32') assert.equal((await stat(archivo)).mode & 0o777, 0o600);
    const b = await resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro });
    assert.equal(b, a);
    assert.ok(registros.every((r) => !JSON.stringify(r).includes(a)), 'the secret is never logged');
  });
});

test('signing secret: the environment value wins and no file is written', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, '.secreto-firma');
    const env = 'z'.repeat(10) + aleatorio.token(32);
    assert.equal(await resolverSecretoFirma({ desdeEntorno: env, archivo, aleatorio, registro }), env);
    await assert.rejects(stat(archivo), { code: 'ENOENT' });
  });
});

test('signing secret: a corrupt file stops startup instead of silently rotating', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, '.secreto-firma');
    await writeFile(archivo, 'abc\n');
    await assert.rejects(resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro }), /corrupt/);
  });
});
