// @ts-check
// C25a: after an upgrade the browser must never keep an old index.html whose hashed /assets/*
// bundles no longer exist. index.html (direct, "/" and the client-route fallback) is revalidated;
// hashed assets are cached for a year as immutable. Real HTTP against a temporary SPA folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import express from 'express';
import { cacheSpa, montarSpa } from '../src/plataforma/http/spa.js';

test('cacheSpa: index.html no-cache, assets immutable, other root files one hour', () => {
  assert.equal(cacheSpa('index.html'), 'no-cache');
  assert.equal(cacheSpa('/index.html'), 'no-cache');
  assert.equal(cacheSpa('assets/index-4f3a2b1c.js'), 'public, max-age=31536000, immutable');
  assert.equal(cacheSpa('assets\\index-4f3a2b1c.css'), 'public, max-age=31536000, immutable');
  assert.equal(cacheSpa('favicon.ico'), 'public, max-age=3600');
});

test('montarSpa does not mount without index.html and logs one Spanish notice per configured dir', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'spa-vacia-'));
  try {
    /** @type {string[]} */
    const avisos = [];
    const avisar = (/** @type {string} */ mensaje) => avisos.push(mensaje);
    const inexistente = path.join(dir, 'no-existe');
    assert.equal(montarSpa(express(), dir, avisar), false);
    assert.equal(montarSpa(express(), inexistente, avisar), false);
    assert.equal(montarSpa(express(), '', avisar), false);
    assert.deepEqual(avisos, [
      `Cliente web no montado: falta ${path.join(dir, 'index.html')}. La API continúa funcionando sin la interfaz web.`,
      `Cliente web no montado: falta ${path.join(inexistente, 'index.html')}. La API continúa funcionando sin la interfaz web.`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('served headers: "/", /index.html and client routes revalidate; /assets/* is immutable', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'spa-'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Inventario</title>');
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'assets', 'index-4f3a2b1c.js'), 'console.log(1);');
  writeFileSync(path.join(dir, 'favicon.ico'), 'icono');

  const app = express();
  assert.equal(montarSpa(app, dir, () => assert.fail('must not log a notice when index.html exists')), true);
  const servidor = app.listen(0, '127.0.0.1');
  try {
    await once(servidor, 'listening');
    const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address());
    /** @param {string} ruta */
    const pedir = async (ruta) => {
      const r = await fetch(`http://127.0.0.1:${port}${ruta}`);
      const cuerpo = await r.text();
      return { estado: r.status, cache: r.headers.get('cache-control'), cuerpo };
    };

    for (const ruta of ['/', '/index.html', '/inventario/herramientas']) {
      const r = await pedir(ruta);
      assert.equal(r.estado, 200, ruta);
      assert.equal(r.cache, 'no-cache', ruta);
      assert.match(r.cuerpo, /<title>Inventario<\/title>/, ruta);
    }

    const asset = await pedir('/assets/index-4f3a2b1c.js');
    assert.equal(asset.estado, 200);
    assert.equal(asset.cache, 'public, max-age=31536000, immutable');

    assert.equal((await pedir('/favicon.ico')).cache, 'public, max-age=3600');
    // A bundle removed by an upgrade is a 404, never the index.html (that would hide the problem).
    assert.equal((await pedir('/assets/index-viejo.js')).estado, 404);
  } finally {
    servidor.closeAllConnections();
    servidor.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
