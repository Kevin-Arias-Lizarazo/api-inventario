// @ts-check
// C15a: the operational log (pino-http) never carries signed-URL credentials (exp/sig) nor secret
// headers, and SPA static files are not logged. Real HTTP with the real logger writing to memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { setTimeout as esperar } from 'node:timers/promises';
import express from 'express';
import { crearRegistroPino } from '../src/dependencias/registro-pino.js';
import { crearAleatorioNode } from '../src/dependencias/cripto-node.js';
import {
  crearRegistroHttp, esRecursoEstatico, limpiarUrl, serializarPeticion,
} from '../src/plataforma/http/registro-peticiones.js';

test('limpiarUrl removes exp and sig (any case or escaping) and keeps the rest in order', () => {
  assert.equal(limpiarUrl('/archivos/a.jpg?exp=1700000000&sig=abc'), '/archivos/a.jpg');
  assert.equal(limpiarUrl('/archivos/a.jpg?v=2&sig=abc&exp=1&x=3'), '/archivos/a.jpg?v=2&x=3');
  assert.equal(limpiarUrl('/archivos/a.jpg?SIG=abc&%73ig=def&exp'), '/archivos/a.jpg');
  assert.equal(limpiarUrl('http://equipo:8080/archivos/a.pdf?exp=1&sig=abc'), 'http://equipo:8080/archivos/a.pdf');
  assert.equal(limpiarUrl('/api/proveedores?pagina=0&q=sigma'), '/api/proveedores?pagina=0&q=sigma');
  assert.equal(limpiarUrl('/api/x?%E0%A4%A=1'), '/api/x?%E0%A4%A=1');
  assert.equal(limpiarUrl('/sin-consulta'), '/sin-consulta');
});

test('serializarPeticion cleans url, query and referer without touching the live request objects', () => {
  const query = { exp: '1', sig: 'abc', v: '2' };
  const headers = { referer: 'http://equipo/archivos/a.jpg?exp=1&sig=abc', host: 'equipo' };
  const r = serializarPeticion({ url: '/archivos/a.jpg?exp=1&sig=abc&v=2', query, headers });
  assert.equal(r.url, '/archivos/a.jpg?v=2');
  assert.deepEqual(r.query, { v: '2' });
  assert.deepEqual(r.headers, { referer: 'http://equipo/archivos/a.jpg', host: 'equipo' });
  assert.deepEqual(query, { exp: '1', sig: 'abc', v: '2' });
  assert.equal(headers.referer, 'http://equipo/archivos/a.jpg?exp=1&sig=abc');
});

test('esRecursoEstatico: SPA bundles and root files, GET/HEAD only; pages, API and signed files are logged', () => {
  assert.ok(esRecursoEstatico('GET', '/assets/index-4f3a2b1c.js'));
  assert.ok(esRecursoEstatico('HEAD', '/assets/logo.svg?v=1'));
  assert.ok(esRecursoEstatico('GET', '/favicon.ico'));
  assert.ok(!esRecursoEstatico('GET', '/'));
  assert.ok(!esRecursoEstatico('GET', '/index.html'));
  assert.ok(!esRecursoEstatico('GET', '/inventario/herramientas'));
  assert.ok(!esRecursoEstatico('GET', '/archivos/a.jpg?exp=1&sig=x'));
  assert.ok(!esRecursoEstatico('GET', '/api/proveedores'));
  assert.ok(!esRecursoEstatico('POST', '/assets/x.js'));
  assert.ok(!esRecursoEstatico(undefined, undefined));
});

/** Express app with the real HTTP logger writing its JSON lines to memory. */
const levantar = async () => {
  /** @type {string[]} */
  const lineas = [];
  const registro = crearRegistroPino({ nivel: 'info', destino: { write: (linea) => { lineas.push(linea); } } });
  const app = express();
  app.use(crearRegistroHttp({ registro, aleatorio: crearAleatorioNode() }));
  app.use((_req, res) => {
    res.json({ ok: true });
  });
  const servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address());
  return {
    port,
    lineas,
    cerrar: () => {
      servidor.closeAllConnections();
      servidor.close();
    },
  };
};

/**
 * GET with arbitrary headers (fetch does not allow setting Cookie everywhere).
 * @param {number} port @param {string} ruta @param {Record<string, string>} [cabeceras]
 * @returns {Promise<void>}
 */
const pedir = (port, ruta, cabeceras = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: ruta, headers: cabeceras }, (res) => {
    res.resume();
    res.on('end', () => resolve());
  }).on('error', reject);
});

/** @param {() => boolean} condicion */
const hasta = async (condicion) => {
  for (let i = 0; i < 100 && !condicion(); i++) await esperar(10);
};

test('request log: secret headers redacted, exp/sig removed from url, query and referer', async () => {
  const srv = await levantar();
  try {
    const secretos = ['firma-secreta-1', 'token-secreto-2', 'token-secreto-3', 'token-secreto-4', 'token-secreto-5', 'firma-secreta-6'];
    await pedir(srv.port, `/archivos/a.jpg?exp=1700000000&sig=${secretos[0]}&v=2`, {
      authorization: `Bearer ${secretos[1]}`,
      cookie: `refresh_token=${secretos[2]}`,
      'x-install-token': secretos[3],
      'x-xsrf-token': secretos[4],
      referer: `http://127.0.0.1/archivos/b.jpg?exp=1&sig=${secretos[5]}`,
    });
    await hasta(() => srv.lineas.length >= 1);
    assert.equal(srv.lineas.length, 1);
    const texto = srv.lineas[0];
    for (const s of secretos) assert.ok(!texto.includes(s), `${s} must not reach the log`);
    assert.ok(!/[?&]exp=/.test(texto), 'exp must not reach the log');

    const linea = JSON.parse(texto);
    assert.equal(linea.req.url, '/archivos/a.jpg?v=2');
    assert.deepEqual(linea.req.query, { v: '2' });
    assert.equal(linea.req.headers.referer, 'http://127.0.0.1/archivos/b.jpg');
    for (const c of ['authorization', 'cookie', 'x-install-token', 'x-xsrf-token']) {
      assert.equal(linea.req.headers[c], '[REDACTADO]', c);
    }
  } finally {
    srv.cerrar();
  }
});

test('request log: SPA static files are not logged, API calls are', async () => {
  const srv = await levantar();
  try {
    await pedir(srv.port, '/assets/index-4f3a2b1c.js');
    await pedir(srv.port, '/favicon.ico');
    await pedir(srv.port, '/api/proveedores');
    await hasta(() => srv.lineas.length >= 1);
    // Leave time for any late line of the static requests.
    await esperar(50);
    assert.equal(srv.lineas.length, 1);
    assert.equal(JSON.parse(srv.lineas[0]).req.url, '/api/proveedores');
  } finally {
    srv.cerrar();
  }
});
