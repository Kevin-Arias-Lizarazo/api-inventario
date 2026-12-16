// @ts-check
// S7 HTTP activation: ADMIN-only, refuses while active, sends {token, etiqueta, identificador}
// through ClienteNube, returns no credential and saves it in a 0600 file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import { crearCustodiaNube, rutaIdentificadorMaquina } from '../../src/modulos/sincronizacion-nube/custodia.js';
import { crearCasosSincronizacion } from '../../src/modulos/sincronizacion-nube/casos-de-uso.js';
import { registrarRutasSincronizacion } from '../../src/modulos/sincronizacion-nube/rutas.js';
import { crearAleatorioNode } from '../../src/dependencias/cripto-node.js';
import { pedir, porAccess } from './apoyo.js';

const PATRON = /^[A-Za-z0-9._-]{8,128}$/;

const crearContexto = async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-activacion-'));
  const archivoCredencial = path.join(dir, 'nube', 'nube-credencial');
  const custodia = crearCustodiaNube({ archivoCredencial, aleatorio: crearAleatorioNode() });
  /** @type {import('../../src/dependencias/contratos.js').ResultadoActivacion} */
  let respuesta = {
    tipo: 'activada', estado: 201, instalacionId: 'inst-1', credencial: 'credencial-secreta-1',
  };
  /** @type {{ token: string, etiqueta: string, identificador: string }[]} */
  const llamadas = [];
  const cliente = /** @type {import('../../src/dependencias/contratos.js').ClienteNube} */ ({
    enviarLote: async () => { throw new Error('no usado'); },
    leerEstado: async () => { throw new Error('no usado'); },
    notificarDivergencia: async () => { throw new Error('no usado'); },
    activarInstalacion: async (datos) => {
      llamadas.push(datos);
      return respuesta;
    },
  });
  const casos = crearCasosSincronizacion(/** @type {any} */ ({
    cliente,
    custodia,
    reloj: { ahora: () => new Date('2026-12-15T10:00:00.000Z') },
    cola: {},
    estado: {},
    emisor: {},
  }));
  const app = await iniciarAppPrueba({
    sesiones: { porAccess },
    registrar: (ruta) => registrarRutasSincronizacion(ruta, casos),
  });
  return {
    dir,
    archivoCredencial,
    rutaIdentificador: rutaIdentificadorMaquina(archivoCredencial),
    cliente,
    custodia,
    llamadas,
    app,
    setRespuesta: (/** @type {import('../../src/dependencias/contratos.js').ResultadoActivacion} */ r) => { respuesta = r; },
    cerrar: async () => {
      await app.cerrar();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

test('activation role matrix: anonymous 401, non-ADMIN 403, ADMIN allowed', async () => {
  const ctx = await crearContexto();
  try {
    const ruta = '/api/activacion/instalacion';
    const anonimo = await pedir(ctx.app, { metodo: 'POST', ruta, csrf: true, cuerpo: { token: 't' } });
    assert.equal(anonimo.status, 401);
    assert.deepEqual(anonimo.json, { mensaje: 'No autorizado' });

    for (const token of ['supervisor', 'usuario', 'lector', 'root']) {
      const r = await pedir(ctx.app, { metodo: 'POST', ruta, token, csrf: true, cuerpo: { token: 't' } });
      assert.equal(r.status, 403, token);
      const mensajeEsperado = token === 'lector' ? 'El rol LECTOR solo puede consultar información' : 'Acceso denegado';
      assert.deepEqual(r.json, { mensaje: mensajeEsperado });
    }
    assert.equal(ctx.llamadas.length, 0);
    assert.equal(existsSync(ctx.archivoCredencial), false);

    const admin = await pedir(ctx.app, {
      metodo: 'POST', ruta, token: 'admin', csrf: true, cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(admin.status, 201);
    assert.deepEqual(admin.json, { instalacionId: 'inst-1' });
    assert.equal(ctx.llamadas.length, 1);
    assert.equal(ctx.llamadas[0].token, 'token-bueno');
    assert.equal(ctx.llamadas[0].etiqueta, 'Servidor local');
    assert.match(ctx.llamadas[0].identificador, PATRON);
  } finally {
    await ctx.cerrar();
  }
});

test('activation saves the credential with mode 0600 next to the machine identifier, never returns it', async () => {
  const ctx = await crearContexto();
  try {
    const r = await pedir(ctx.app, {
      metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin', csrf: true,
      cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.texto.includes('credencial-secreta-1'), false, 'credential is never echoed');
    assert.equal(readFileSync(ctx.archivoCredencial, 'utf8').trim(), 'credencial-secreta-1');
    if (process.platform !== 'win32') assert.equal(statSync(ctx.archivoCredencial).mode & 0o777, 0o600);

    const identificador = ctx.llamadas[0].identificador;
    assert.equal(readFileSync(ctx.rutaIdentificador, 'utf8').trim(), identificador);
    if (process.platform !== 'win32') assert.equal(statSync(ctx.rutaIdentificador).mode & 0o777, 0o600);
    assert.equal(path.dirname(ctx.rutaIdentificador), path.dirname(ctx.archivoCredencial));
    assert.equal(ctx.llamadas[0].identificador.length >= 8, true);
  } finally {
    await ctx.cerrar();
  }
});

test('activation is refused with 409 while already active and does not call the cloud again', async () => {
  const ctx = await crearContexto();
  try {
    const ruta = '/api/activacion/instalacion';
    const primera = await pedir(ctx.app, {
      metodo: 'POST', ruta, token: 'admin', csrf: true, cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(primera.status, 201);
    const archivoAntes = readFileSync(ctx.archivoCredencial, 'utf8');

    const segunda = await pedir(ctx.app, {
      metodo: 'POST', ruta, token: 'admin', csrf: true, cuerpo: { token: 'otro-token', etiqueta: 'Otra' },
    });
    assert.equal(segunda.status, 409);
    assert.deepEqual(segunda.json, { mensaje: 'La instalación ya está activada en la nube' });
    assert.equal(ctx.llamadas.length, 1);
    assert.equal(readFileSync(ctx.archivoCredencial, 'utf8'), archivoAntes);
  } finally {
    await ctx.cerrar();
  }
});

test('machine identifier is reused when a credential is activated again on the same machine', async () => {
  const ctx = await crearContexto();
  try {
    const ruta = '/api/activacion/instalacion';
    const primera = await pedir(ctx.app, {
      metodo: 'POST', ruta, token: 'admin', csrf: true, cuerpo: { token: 'token-1', etiqueta: 'Servidor local' },
    });
    assert.equal(primera.status, 201);
    const identificador = ctx.llamadas[0].identificador;
    // Simulate a fresh credential (e.g., after revocation): the machine id file stays.
    rmSync(ctx.archivoCredencial);
    ctx.setRespuesta({ tipo: 'activada', estado: 201, instalacionId: 'inst-1', credencial: 'credencial-secreta-2' });

    const segunda = await pedir(ctx.app, {
      metodo: 'POST', ruta, token: 'admin', csrf: true, cuerpo: { token: 'token-2', etiqueta: 'Servidor local' },
    });
    assert.equal(segunda.status, 201);
    assert.equal(ctx.llamadas.length, 2);
    assert.equal(ctx.llamadas[1].identificador, identificador);
    assert.equal(readFileSync(ctx.archivoCredencial, 'utf8').trim(), 'credencial-secreta-2');
  } finally {
    await ctx.cerrar();
  }
});

test('cloud conflict is mapped to 409 and never saves a credential', async () => {
  const ctx = await crearContexto();
  try {
    ctx.setRespuesta({ tipo: 'conflicto', estado: 409, mensaje: 'Cambio de instalación no habilitado' });
    const r = await pedir(ctx.app, {
      metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin', csrf: true,
      cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(r.status, 409);
    assert.deepEqual(r.json, { mensaje: 'Cambio de instalación no habilitado' });
    assert.equal(existsSync(ctx.archivoCredencial), false);
  } finally {
    await ctx.cerrar();
  }
});

test('activation requires CSRF even for ADMIN', async () => {
  const ctx = await crearContexto();
  try {
    const r = await pedir(ctx.app, {
      metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin',
      cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(r.status, 403);
    assert.deepEqual(r.json, { mensaje: 'Acceso denegado' });
    assert.equal(ctx.llamadas.length, 0);
  } finally {
    await ctx.cerrar();
  }
});
