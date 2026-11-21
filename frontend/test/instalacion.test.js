// Install request (src/instalacion-api.js): the token must travel in X-Install-Token so the API
// can refuse a wrong token before reading the uploaded files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarInstalacion, MENSAJE_TOKEN_INVALIDO } from '../src/instalacion-api.js';

const respuesta = (estado, cuerpo) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });

test('sends the trimmed token in X-Install-Token and in the form field', async () => {
  const llamadas = [];
  const fetchFalso = async (url, opciones) => {
    llamadas.push({ url, opciones });
    return respuesta(200, { usuario: { username: 'root' } });
  };
  const db = new Blob(['SQLite format 3']);
  const r = await enviarInstalacion({ token: '  abc123  ', rootPassword: 'ClaveRoot123', db }, fetchFalso);
  assert.equal(r.ok, true);
  assert.equal(llamadas.length, 1);
  const { url, opciones } = llamadas[0];
  assert.equal(url, '/api/instalacion/completar');
  assert.equal(opciones.method, 'POST');
  assert.equal(opciones.headers['X-Install-Token'], 'abc123');
  assert.equal(opciones.body.get('tokenInstalacion'), 'abc123');
  assert.equal(opciones.body.get('rootPassword'), 'ClaveRoot123');
  assert.ok(opciones.body.get('db'));
  assert.equal(opciones.body.get('adminPassword'), null);
});

test('a 403 from the API is returned with its message (shown next to the token field)', async () => {
  const r = await enviarInstalacion(
    { token: 'viejo', rootPassword: 'ClaveRoot123' },
    async () => respuesta(403, { mensaje: MENSAJE_TOKEN_INVALIDO }),
  );
  assert.deepEqual(r, { ok: false, estado: 403, datos: { mensaje: MENSAJE_TOKEN_INVALIDO } });
});

test('a token that cannot travel in a header is refused locally, not as "server unreachable"', async () => {
  let llamado = false;
  const r = await enviarInstalacion({ token: 'tökén con espacios', rootPassword: 'ClaveRoot123' }, async () => {
    llamado = true;
    return respuesta(200, {});
  });
  assert.equal(llamado, false);
  assert.equal(r.estado, 403);
  assert.equal(r.datos.mensaje, MENSAJE_TOKEN_INVALIDO);
});

test('a network failure still rejects so the page can say the server is off', async () => {
  await assert.rejects(
    enviarInstalacion({ token: 'abc', rootPassword: 'ClaveRoot123' }, async () => { throw new TypeError('Failed to fetch'); }),
    TypeError,
  );
});
