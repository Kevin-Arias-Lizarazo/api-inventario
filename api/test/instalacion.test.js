// @ts-check
// C3 install endpoint: public and CSRF-exempt, so once installed it must be closed BEFORE the
// multipart body is read (up to 20 MB per anonymous request otherwise lands in /tmp, a tmpfs in prod).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearCasosInstalacion } from '../src/modulos/instalacion/casos-de-uso.js';
import { registrarRutasInstalacion } from '../src/modulos/instalacion/rutas.js';
import { iniciarAppPrueba } from './apoyo/app-prueba.js';

const LIMITE = 'limite-prueba';
const TOKEN_BUENO = 'token-de-instalacion-vigente';

/** @param {{ instalado: boolean }} estado */
const casosCon = (estado) => {
  const llamadas = { completar: 0 };
  const casos = crearCasosInstalacion(/** @type {any} */ ({
    usuarios: { usuarioRaizId: () => (estado.instalado ? 1 : null) },
    token: { valido: (/** @type {string | null | undefined} */ t) => t === TOKEN_BUENO, consumir: async () => {} },
    passwordMin: 8,
  }));
  const original = casos.completar;
  casos.completar = async (cmd, ctx) => {
    llamadas.completar++;
    return original(cmd, ctx);
  };
  return { casos, llamadas };
};

/**
 * Sends the multipart headers and only the first chunk of a large body, then waits for an answer.
 * Resolves with the status if the server answers before the body is complete, null on timeout.
 * @param {string} url
 * @param {Record<string, string>} [extra] additional request headers
 * @returns {Promise<{ status: number, cuerpo: string } | null>}
 */
const enviarCuerpoIncompleto = (url, extra = {}) =>
  new Promise((resolver) => {
    const total = 5 * 1024 * 1024;
    const req = http.request(`${url}/api/instalacion/completar`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${LIMITE}`, 'Content-Length': String(total), ...extra },
    });
    const temporizador = setTimeout(() => {
      req.destroy();
      resolver(null);
    }, 1500);
    req.on('response', (res) => {
      let cuerpo = '';
      res.on('data', (d) => { cuerpo += d; });
      res.on('end', () => {
        clearTimeout(temporizador);
        req.destroy();
        resolver({ status: res.statusCode ?? 0, cuerpo });
      });
    });
    req.on('error', () => {});
    req.write(`--${LIMITE}\r\nContent-Disposition: form-data; name="db"; filename="x.db"\r\nContent-Type: application/octet-stream\r\n\r\n`);
    req.write(Buffer.alloc(64 * 1024));
    // The rest of the 5 MB is never sent.
  });

test('install: once installed the endpoint answers before reading the upload', async () => {
  const { casos, llamadas } = casosCon({ instalado: true });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasInstalacion(ruta, casos) });
  try {
    const r = await enviarCuerpoIncompleto(app.url);
    assert.ok(r, 'the server must reject without waiting for the 5 MB body');
    assert.equal(r.status, 400);
    assert.deepEqual(JSON.parse(r.cuerpo), { mensaje: 'La instalación ya fue completada' });
    assert.equal(llamadas.completar, 0);
  } finally {
    await app.cerrar();
  }
});

test('install: while pending the request still reaches the token check (same contract)', async () => {
  const { casos, llamadas } = casosCon({ instalado: false });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasInstalacion(ruta, casos) });
  try {
    const fd = new FormData();
    fd.append('rootPassword', 'ClaveRoot123');
    fd.append('tokenInstalacion', 'incorrecto');
    const r = await fetch(`${app.url}/api/instalacion/completar`, { method: 'POST', body: fd });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { mensaje: 'Token de instalación inválido' });
    assert.equal(llamadas.completar, 1);
  } finally {
    await app.cerrar();
  }
});

test('install: a JSON body after installation keeps the previous answer', async () => {
  const { casos } = casosCon({ instalado: true });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasInstalacion(ruta, casos) });
  try {
    const r = await fetch(`${app.url}/api/instalacion/completar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rootPassword: 'x' }),
    });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { mensaje: 'La instalación ya fue completada' });
  } finally {
    await app.cerrar();
  }
});

test('install: while pending a wrong X-Install-Token is refused before reading the upload', async () => {
  const { casos, llamadas } = casosCon({ instalado: false });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasInstalacion(ruta, casos) });
  try {
    const r = await enviarCuerpoIncompleto(app.url, { 'X-Install-Token': 'incorrecto' });
    assert.ok(r, 'the server must reject without waiting for the 5 MB body');
    assert.equal(r.status, 403);
    assert.deepEqual(JSON.parse(r.cuerpo), { mensaje: 'Token de instalación inválido' });
    assert.equal(llamadas.completar, 0);
  } finally {
    await app.cerrar();
  }
});

test('install: a valid X-Install-Token lets the body through and is the token the use case checks', async () => {
  const { casos, llamadas } = casosCon({ instalado: false });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasInstalacion(ruta, casos) });
  try {
    const fd = new FormData();
    fd.append('rootPassword', 'corta');
    // A stale field value must not override the header that was already verified.
    fd.append('tokenInstalacion', 'viejo');
    const r = await fetch(`${app.url}/api/instalacion/completar`, {
      method: 'POST', body: fd, headers: { 'X-Install-Token': TOKEN_BUENO },
    });
    // Past the token check: the next rule (root password length) answers.
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { mensaje: 'La contraseña de root debe tener al menos 8 caracteres' });
    assert.equal(llamadas.completar, 1);
  } finally {
    await app.cerrar();
  }
});

test('install: a cross-origin SPA listed in CORS_ORIGENES may send X-Install-Token; others may not', async () => {
  const { casos } = casosCon({ instalado: false });
  const app = await iniciarAppPrueba({
    env: { CORS_ORIGENES: 'http://127.0.0.1:5173' },
    registrar: (ruta) => registrarRutasInstalacion(ruta, casos),
  });
  try {
    /** @param {string} origen */
    const preflight = (origen) => fetch(`${app.url}/api/instalacion/completar`, {
      method: 'OPTIONS',
      headers: { Origin: origen, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-install-token' },
    });
    const permitido = await preflight('http://127.0.0.1:5173');
    assert.match(permitido.headers.get('access-control-allow-headers') ?? '', /X-Install-Token/i);
    assert.equal(permitido.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
    const ajeno = await preflight('https://atacante.example');
    assert.equal(ajeno.headers.get('access-control-allow-origin'), null);
  } finally {
    await app.cerrar();
  }
});
