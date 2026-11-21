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

/** @param {{ instalado: boolean }} estado */
const casosCon = (estado) => {
  const llamadas = { completar: 0 };
  const casos = crearCasosInstalacion(/** @type {any} */ ({
    usuarios: { usuarioRaizId: () => (estado.instalado ? 1 : null) },
    token: { valido: () => false, consumir: async () => {} },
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
 * @returns {Promise<{ status: number, cuerpo: string } | null>}
 */
const enviarCuerpoIncompleto = (url) =>
  new Promise((resolver) => {
    const total = 5 * 1024 * 1024;
    const req = http.request(`${url}/api/instalacion/completar`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${LIMITE}`, 'Content-Length': String(total) },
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
