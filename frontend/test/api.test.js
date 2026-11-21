// Behavior of the shared API client (src/api.js) with a stubbed fetch. Runs on Node's built-in
// test runner: `npm test` (no extra dependencies).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const eventos = [];
globalThis.window = {
  dispatchEvent: (e) => {
    eventos.push(e);
    return true;
  },
};
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class extends Event {
    constructor(tipo, init) {
      super(tipo);
      this.detail = init?.detail;
    }
  };
}

const { get, post, MENSAJE_SIN_CONEXION, MENSAJE_SESION_EXPIRADA, ErrorApi } = await import('../src/api.js');
const token = await import('../src/auth/token.js');

const json = (estado, cuerpo, cabeceras = {}) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', ...cabeceras } });

/** Queue of responses (or functions) consumed in order by the stubbed fetch. */
let cola = [];
let llamadas = [];
globalThis.fetch = async (url, opciones = {}) => {
  llamadas.push({ url, opciones });
  const siguiente = cola.shift();
  if (!siguiente) throw new Error(`unexpected fetch ${url}`);
  return typeof siguiente === 'function' ? siguiente() : siguiente;
};

beforeEach(() => {
  cola = [];
  llamadas = [];
  eventos.length = 0;
  token.setAccessToken('acceso');
  token.setCsrfToken('csrf');
});

test('server off: a network failure becomes a Spanish message, not "Failed to fetch"', async () => {
  cola = [() => { throw new TypeError('Failed to fetch'); }];
  await assert.rejects(get('/api/proveedores'), (e) => e instanceof ErrorApi && e.message === MENSAJE_SIN_CONEXION && e.estado === 0);
});

test('proxy down (502 HTML page): says the server is unavailable', async () => {
  cola = [new Response('<html>Bad Gateway</html>', { status: 502 })];
  await assert.rejects(get('/api/proveedores'), /El servidor no está disponible/);
});

test('500 keeps the API message and appends the support code (requestId)', async () => {
  cola = [json(500, { mensaje: 'Error interno del servidor', requestId: 'abc-123' })];
  await assert.rejects(get('/api/x'), (e) => e.message === 'Error interno del servidor (código de soporte: abc-123)' && e.requestId === 'abc-123');
});

test('4xx keeps the API message unchanged (validation errors stay in context)', async () => {
  cola = [json(400, { mensaje: 'El nombre es obligatorio' })];
  await assert.rejects(post('/api/proveedores', {}), (e) => e.message === 'El nombre es obligatorio' && e.estado === 400);
});

test('expired access token is renewed silently and the request is retried', async () => {
  cola = [json(401, { mensaje: 'No autorizado' }), json(200, { accessToken: 'nuevo' }), json(200, { ok: true })];
  assert.deepEqual(await get('/api/proveedores'), { ok: true });
  assert.equal(llamadas[1].url, '/api/auth/renovar');
  assert.equal(llamadas[2].opciones.headers.Authorization, 'Bearer nuevo');
  // No logout; the live-update stream is told the session was renewed (fresh sse_token).
  assert.deepEqual(eventos.map((e) => e.type), ['auth:renovada']);
});

test('refresh refused: emits auth:cerrada (motivo expirada) and throws the expired-session message', async () => {
  cola = [json(401, { mensaje: 'No autorizado' }), json(401, { mensaje: 'No autorizado' })];
  await assert.rejects(get('/api/proveedores'), (e) => e.message === MENSAJE_SESION_EXPIRADA);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].type, 'auth:cerrada');
  assert.equal(eventos[0].detail.motivo, 'expirada');
  assert.equal(token.getAccessToken(), null);
});

test('network failure while renewing does NOT log the user out', async () => {
  cola = [json(401, { mensaje: 'No autorizado' }), () => { throw new TypeError('Failed to fetch'); }];
  await assert.rejects(get('/api/proveedores'), (e) => e.message === MENSAJE_SIN_CONEXION);
  assert.equal(eventos.length, 0);
  assert.equal(token.getAccessToken(), 'acceso');
});

test('missing CSRF token (server was down at page load) is fetched before the first write', async () => {
  token.setCsrfToken(null);
  cola = [json(200, { token: 'csrf-nuevo' }), json(201, { id: 1 })];
  assert.deepEqual(await post('/api/proveedores', { nombre: 'A' }), { id: 1 });
  assert.equal(llamadas[0].url, '/api/auth/csrf');
  assert.equal(llamadas[1].opciones.headers['X-XSRF-TOKEN'], 'csrf-nuevo');
});
