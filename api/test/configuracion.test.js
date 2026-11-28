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
import { z } from 'zod';
import { iniciarAppPrueba } from './apoyo/app-prueba.js';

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
  assert.equal(c.secretoFirmaEntorno, null);
  assert.equal(c.archivoSecretoFirma, path.resolve('/data', 'secreto-firma'));
});

test('config: a public example SECRETO_FIRMA stops production startup without echoing it', () => {
  assert.throws(
    () => cargarConfig({ NODE_ENV: 'production', SECRETO_FIRMA: DEV_PUBLICO }),
    (/** @type {Error} */ e) => /SECRETO_FIRMA/.test(e.message) && !e.message.includes(DEV_PUBLICO),
  );
  assert.equal(cargarConfig({ NODE_ENV: 'production', SECRETO_FIRMA: 'x'.repeat(40) }).secretoFirmaEntorno, 'x'.repeat(40));
  // Development keeps working with the committed dev value.
  assert.equal(cargarConfig({ NODE_ENV: 'development', SECRETO_FIRMA: DEV_PUBLICO }).secretoFirmaEntorno, DEV_PUBLICO);
});

test('config: a short SECRETO_FIRMA is rejected in every environment', () => {
  assert.throws(() => cargarConfig({ SECRETO_FIRMA: 'corto' }), /al menos 32 caracteres/);
});

test('signing secret: generated once, persisted with 0600 and stable across restarts', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, 'sub', 'secreto-firma');
    const a = await resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro });
    assert.ok(a.secreto.length >= 32);
    assert.equal((await readFile(archivo, 'utf8')).trim(), a.secreto);
    if (process.platform !== 'win32') assert.equal((await stat(archivo)).mode & 0o777, 0o600);
    const b = await resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro });
    assert.deepEqual(b, { secreto: a.secreto, origen: 'archivo' });
    assert.ok(registros.every((r) => !JSON.stringify(r).includes(a.secreto)), 'the secret is never logged');
  });
});

test('signing secret: the environment value wins and no file is written', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    const env = 'z'.repeat(10) + aleatorio.token(32);
    assert.deepEqual(
      await resolverSecretoFirma({ desdeEntorno: env, archivo, aleatorio, registro }),
      { secreto: env, origen: 'entorno' },
    );
    await assert.rejects(stat(archivo), { code: 'ENOENT' });
  });
});

test('signing secret: a corrupt file stops startup instead of silently rotating', async () => {
  await conDirTemporal(async (dir) => {
    const archivo = path.join(dir, 'secreto-firma');
    await writeFile(archivo, 'abc\n');
    await assert.rejects(resolverSecretoFirma({ desdeEntorno: null, archivo, aleatorio, registro }), /vacío o dañado/);
  });
});

// ---- Iteration 2: server profile (TRUST_PROXY and CORS_ORIGENES) ----

test('config: TRUST_PROXY accepts only IPs, CIDR ranges and proxy-addr keywords', () => {
  const ok = cargarConfig({ TRUST_PROXY: '10.0.0.5, 172.18.0.0/16,::1,loopback' });
  assert.deepEqual(ok.trustProxy, ['10.0.0.5', '172.18.0.0/16', '::1', 'loopback']);
  for (const malo of ['true', '*', '1', '10.0.0.0/33', 'proxy.local', '10.0.0.1/8/2']) {
    assert.throws(() => cargarConfig({ TRUST_PROXY: malo }), /TRUST_PROXY/, malo);
  }
});

test('config: CORS_ORIGENES accepts only exact http(s) origins', () => {
  const ok = cargarConfig({ CORS_ORIGENES: 'https://inventario.empresa.com,http://127.0.0.1:5173' });
  assert.deepEqual(ok.corsOrigenes, ['https://inventario.empresa.com', 'http://127.0.0.1:5173']);
  for (const malo of ['*', 'null', 'https://x.com/', 'https://x.com/app', 'ftp://x.com', 'x.com']) {
    assert.throws(() => cargarConfig({ CORS_ORIGENES: malo }), /CORS_ORIGENES/, malo);
  }
});

test('config: on-premise default trusts no proxy and allows no cross origin', () => {
  const c = cargarConfig({});
  assert.deepEqual(c.trustProxy, []);
  assert.deepEqual(c.corsOrigenes, []);
});

/** @param {import('../src/plataforma/http/ruta.js').Ruta} ruta */
const rutaIp = (ruta) => ruta({
  metodo: 'GET', path: '/api/prueba/ip', acceso: 'publico', entrada: {},
  salida: z.object({ ip: z.string() }), handler: (_d, ctx) => ({ ip: ctx.ip }),
});

/** @param {string} url @param {Record<string, string>} [cabeceras] @returns {Promise<string>} */
const ipVista = async (url, cabeceras = {}) => {
  const r = await fetch(`${url}/api/prueba/ip`, { headers: cabeceras });
  return /** @type {{ ip: string }} */ (await r.json()).ip;
};

test('http: without TRUST_PROXY a forwarded header is ignored and the operator is warned once', async () => {
  const app = await iniciarAppPrueba({ registrar: rutaIp });
  try {
    assert.match(await ipVista(app.url, { 'X-Forwarded-For': '203.0.113.9' }), /127\.0\.0\.1/);
    await ipVista(app.url, { 'X-Forwarded-For': '203.0.113.10' });
    const avisos = app.avisos.filter((a) => /TRUST_PROXY/.test(a.mensaje ?? ''));
    assert.equal(avisos.length, 1);
    assert.ok(!JSON.stringify(avisos).includes('203.0.113'), 'client addresses are not logged');
  } finally {
    await app.cerrar();
  }
});

test('http: with TRUST_PROXY the real client IP comes from the trusted proxy only', async () => {
  const confiable = await iniciarAppPrueba({ env: { TRUST_PROXY: 'loopback' }, registrar: rutaIp });
  const ajeno = await iniciarAppPrueba({ env: { TRUST_PROXY: '10.0.0.5' }, registrar: rutaIp });
  try {
    assert.equal(await ipVista(confiable.url, { 'X-Forwarded-For': '203.0.113.9' }), '203.0.113.9');
    assert.equal(confiable.avisos.length, 0);
    // A client that is not the configured proxy cannot spoof its address.
    assert.match(await ipVista(ajeno.url, { 'X-Forwarded-For': '203.0.113.9' }), /127\.0\.0\.1/);
  } finally {
    await confiable.cerrar();
    await ajeno.cerrar();
  }
});
