// @ts-check
// SEG-2: GET /api/auth/csrf reuses a validly signed XSRF-TOKEN cookie instead of overwriting it,
// so opening or reloading another tab no longer breaks the writes of the tabs already open.
// Real HTTP over the real ruta() chain (CSRF check included) with cookie-parser, as in app.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import { crearRegistroRutas } from '../src/plataforma/http/ruta.js';
import { manejadorErrores } from '../src/plataforma/http/errores.js';
import { crearCsrf, COOKIE_CSRF } from '../src/plataforma/seguridad/csrf.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { registrarRutasAuth } from '../src/modulos/auth/rutas.js';

const resumen = crearResumenNode();
const aleatorio = crearAleatorioNode();
const SECRETO = 'x'.repeat(40);

/** @type {import('../src/dependencias/contratos.js').Registro} */
const silencioso = {
  trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, fatal: () => {},
  hijo: () => silencioso,
  nativo: null,
};

/** Auth routes plus a public write guarded by CSRF, on an ephemeral port. */
const levantar = async () => {
  const csrf = crearCsrf({ secreto: SECRETO, resumen, aleatorio });
  const rutas = crearRegistroRutas({ csrf, registro: silencioso, dirTemporal: os.tmpdir() });
  // GET /api/auth/csrf does not touch the use cases.
  registrarRutasAuth(rutas.ruta, /** @type {any} */ ({}), csrf);
  rutas.ruta({ metodo: 'POST', path: '/api/prueba', acceso: 'publico', entrada: {}, salida: null, handler: () => {} });
  const app = express();
  app.use(cookieParser());
  rutas.montar(app);
  app.use(manejadorErrores(silencioso));
  const servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address());
  return {
    port,
    csrf,
    cerrar: () => {
      servidor.closeAllConnections();
      servidor.close();
    },
  };
};

/**
 * @param {number} port
 * @param {string} metodo
 * @param {string} ruta
 * @param {Record<string, string>} [cabeceras]
 * @returns {Promise<{ estado: number, cookies: string[], cuerpo: string }>}
 */
const pedir = (port, metodo, ruta, cabeceras = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, method: metodo, path: ruta, headers: cabeceras }, (res) => {
    let cuerpo = '';
    res.setEncoding('utf8');
    res.on('data', (/** @type {string} */ c) => { cuerpo += c; });
    res.on('end', () => resolve({ estado: res.statusCode ?? 0, cookies: res.headers['set-cookie'] ?? [], cuerpo }));
  });
  req.on('error', reject);
  req.end();
});

/**
 * GET /api/auth/csrf, optionally sending the shared cookie as a browser tab would.
 * @param {number} port
 * @param {string | null} cookie
 * @returns {Promise<{ token: string, fijada: string | null }>} fijada: XSRF-TOKEN value set by the response, if any
 */
const pedirToken = async (port, cookie) => {
  const r = await pedir(port, 'GET', '/api/auth/csrf', cookie == null ? {} : { Cookie: `${COOKIE_CSRF}=${cookie}` });
  assert.equal(r.estado, 200);
  const { token } = /** @type {{ token: string }} */ (JSON.parse(r.cuerpo));
  const linea = r.cookies.find((c) => c.startsWith(`${COOKIE_CSRF}=`));
  const fijada = linea ? decodeURIComponent(linea.split(';')[0].slice(COOKIE_CSRF.length + 1)) : null;
  return { token, fijada };
};

test('SEG-2: csrf.vigente only accepts a token signed with this secret', () => {
  const csrf = crearCsrf({ secreto: SECRETO, resumen, aleatorio });
  const t = csrf.emitir();
  const [valor, firma] = t.split('.');
  assert.equal(csrf.vigente(t), t);
  assert.equal(csrf.vigente(undefined), null);
  assert.equal(csrf.vigente(''), null);
  assert.equal(csrf.vigente(valor), null);
  assert.equal(csrf.vigente(`.${firma}`), null);
  assert.equal(csrf.vigente(`${valor}.firmaFalsa`), null);
  assert.equal(csrf.vigente(['a', 'b']), null);
  assert.equal(csrf.vigente(crearCsrf({ secreto: 'y'.repeat(40), resumen, aleatorio }).emitir()), null);
  // The double-submit check is unchanged.
  assert.ok(csrf.valido(t, t));
  assert.ok(!csrf.valido(t, csrf.emitir()));
});

test('SEG-2: a validly signed cookie token is reused; a missing or invalid one is replaced', async () => {
  const srv = await levantar();
  try {
    const primero = await pedirToken(srv.port, null);
    assert.equal(primero.fijada, primero.token, 'a new token is also set as the cookie');
    assert.ok(srv.csrf.valido(primero.token, primero.token));

    // Another tab loads: same token, cookie left as it is.
    const segundo = await pedirToken(srv.port, primero.token);
    assert.equal(segundo.token, primero.token);
    assert.equal(segundo.fijada, null);

    // Tampered signature: a new valid token replaces it.
    const alterado = `${primero.token.split('.')[0]}.firmaFalsa`;
    const tercero = await pedirToken(srv.port, alterado);
    assert.notEqual(tercero.token, alterado);
    assert.notEqual(tercero.token, primero.token);
    assert.equal(tercero.fijada, tercero.token);
    assert.ok(srv.csrf.valido(tercero.token, tercero.token));

    // Signed with another secret (e.g. before a secret rotation): replaced too.
    const ajeno = crearCsrf({ secreto: 'y'.repeat(40), resumen, aleatorio }).emitir();
    const cuarto = await pedirToken(srv.port, ajeno);
    assert.notEqual(cuarto.token, ajeno);
    assert.equal(cuarto.fijada, cuarto.token);
  } finally {
    srv.cerrar();
  }
});

test('SEG-2: writes of the first tab still pass CSRF after another tab fetched the token', async () => {
  const srv = await levantar();
  try {
    const pestana1 = await pedirToken(srv.port, null);
    const pestana2 = await pedirToken(srv.port, pestana1.token); // the shared cookie travels with it
    /** @param {string} cabecera @param {string} cookie */
    const escribir = async (cabecera, cookie) => (await pedir(srv.port, 'POST', '/api/prueba', {
      'X-XSRF-TOKEN': cabecera, Cookie: `${COOKIE_CSRF}=${cookie}`, 'Content-Length': '0',
    })).estado;
    assert.equal(await escribir(pestana1.token, pestana1.token), 204);
    assert.equal(await escribir(pestana2.token, pestana1.token), 204);
    // Header and cookie must still match and be signed.
    const otro = await pedirToken(srv.port, null);
    assert.equal(await escribir(otro.token, pestana1.token), 403);
  } finally {
    srv.cerrar();
  }
});
