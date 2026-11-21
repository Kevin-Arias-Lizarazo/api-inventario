// @ts-check
// Seams between the security and usability branches: network defaults per profile and rate limits
// that really apply where the code says they do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquemaSesiones from '../src/plataforma/db/esquema-sesiones.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearLimites } from '../src/plataforma/seguridad/limites.js';
import { crearCambios, registrarRutasCambios } from '../src/plataforma/cambios/sse.js';
import { cargarConfig } from '../src/config/index.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { iniciarAppPrueba } from './apoyo/app-prueba.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (/** @type {string} */ f) => readFileSync(path.join(RAIZ, f), 'utf8');

test('HOST: loopback by default (on-premise without Docker); empty is not "every interface"', () => {
  assert.equal(cargarConfig({}).host, '127.0.0.1');
  assert.equal(cargarConfig({ HOST: '' }).host, '127.0.0.1');
  assert.equal(cargarConfig({ HOST: '   ' }).host, '127.0.0.1');
  assert.equal(cargarConfig({ HOST: '0.0.0.0' }).host, '0.0.0.0');
});

test('Docker keeps working: images and compose files listen on 0.0.0.0 inside, publish on 127.0.0.1', () => {
  const dockerfile = leer('Dockerfile');
  for (const etapa of ['dev', 'final']) {
    const bloque = dockerfile.split(/^FROM /m).find((b) => new RegExp(`AS ${etapa}$`).test(b.split('\n')[0]));
    assert.ok(bloque, `stage ${etapa} not found`);
    assert.match(bloque, /HOST=0\.0\.0\.0/, `stage ${etapa} must set HOST=0.0.0.0`);
  }
  for (const archivo of ['docker-compose.prod.yml', 'docker-compose.dev.yml', 'docker-compose.test.yml']) {
    const compose = leer(archivo);
    assert.match(compose, /^ {6}HOST: 0\.0\.0\.0$/m, `${archivo}: api must set HOST explicitly`);
    for (const publicado of compose.matchAll(/^ {6}- "([^"]+:\d+:\d+)"$/gm)) {
      assert.match(publicado[1], /^127\.0\.0\.1:/, `${archivo}: ports must be published on loopback`);
    }
  }
  // restart: "no" stays (CLAUDE.md).
  assert.match(leer('docker-compose.prod.yml'), /restart: "no"/);
});

test('global rate limit applies to the SSE subscription mounted under /api (no dead exemption)', async () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, path.join(RAIZ, 'drizzle', 'sesiones'), crearRelojSistema('America/Bogota'));
  const bdSesiones = drizzle({ client: sqlite, schema: esquemaSesiones });
  const limites = crearLimites({ bdSesiones, globalPorMinuto: 10, authPorMinuto: 5 });
  const registro = /** @type {any} */ ({ debug() {}, info() {}, warn() {}, error() {} });
  const cambios = crearCambios({ registro, sesionVigente: () => false });
  const app = await iniciarAppPrueba({
    limites,
    registrar: (ruta) => registrarRutasCambios(ruta, cambios, /** @type {any} */ ({ porSse: () => null })),
  });
  try {
    const estados = [];
    for (let i = 0; i < 11; i++) {
      const r = await fetch(`${app.url}/api/cambios/suscripcion`);
      estados.push(r.status);
      await r.body?.cancel();
    }
    assert.deepEqual(estados.slice(0, 10), Array(10).fill(401), 'anonymous subscriptions are refused');
    assert.equal(estados[10], 429, 'the 11th anonymous subscription in the window is rate limited');
  } finally {
    await app.cerrar();
    cambios.cerrar();
    sqlite.close();
  }
});
