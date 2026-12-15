// @ts-check
// T1 (S1, S2, S4): ADMIN-only cloud URL configuration persisted in DATA_DIR/nube-url.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import {
  crearCasosConfiguracion,
  MENSAJE_BORRADO,
  MENSAJE_GUARDADO,
} from '../../src/modulos/sincronizacion-nube/casos-configuracion.js';
import {
  borrarUrlNubeArchivo,
  guardarUrlNubeArchivo,
  leerUrlNubeArchivo,
} from '../../src/modulos/sincronizacion-nube/archivo-configuracion.js';
import { registrarRutasConfiguracionNube } from '../../src/modulos/sincronizacion-nube/rutas.js';
import { cargarConfig } from '../../src/config/index.js';
import { pedir, porAccess } from './apoyo.js';

const RUTA = '/api/sincronizacion/configuracion';

const crearContexto = async ({ urlEntorno = '', urlEfectiva = '' } = {}) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-config-'));
  const archivoUrl = path.join(dir, 'datos', 'nube-url');
  const casos = crearCasosConfiguracion({ archivoUrl, urlEntorno, urlEfectiva });
  const app = await iniciarAppPrueba({
    sesiones: { porAccess },
    registrar: (ruta) => registrarRutasConfiguracionNube(ruta, casos),
  });
  return {
    dir,
    archivoUrl,
    casos,
    app,
    cerrar: async () => {
      await app.cerrar();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

test('configuration role matrix: ADMIN only, anonymous 401, others 403, PUT needs CSRF', async () => {
  const ctx = await crearContexto();
  try {
    const anonimoGet = await pedir(ctx.app, { ruta: RUTA });
    assert.equal(anonimoGet.status, 401);
    assert.deepEqual(anonimoGet.json, { mensaje: 'No autorizado' });

    for (const token of ['supervisor', 'usuario', 'lector', 'root']) {
      const r = await pedir(ctx.app, { ruta: RUTA, token });
      assert.equal(r.status, 403, token);
      assert.deepEqual(r.json, { mensaje: 'Acceso denegado' }, token);
    }

    const adminGet = await pedir(ctx.app, { ruta: RUTA, token: 'admin' });
    assert.equal(adminGet.status, 200);
    assert.deepEqual(adminGet.json, {
      nubeUrl: '', nubeUrlOrigen: 'nada', reinicioRequerido: false,
    });

    for (const token of ['supervisor', 'usuario', 'root']) {
      const r = await pedir(ctx.app, { metodo: 'PUT', ruta: RUTA, token, csrf: true, cuerpo: { nubeUrl: 'https://nube.ejemplo:9000' } });
      assert.equal(r.status, 403, token);
      assert.deepEqual(r.json, { mensaje: 'Acceso denegado' }, token);
    }
    const lectorPut = await pedir(ctx.app, { metodo: 'PUT', ruta: RUTA, token: 'lector', csrf: true, cuerpo: { nubeUrl: 'https://nube.ejemplo:9000' } });
    assert.equal(lectorPut.status, 403);
    assert.deepEqual(lectorPut.json, { mensaje: 'El rol LECTOR solo puede consultar información' });
    assert.equal(existsSync(ctx.archivoUrl), false);

    const sinCsrf = await pedir(ctx.app, { metodo: 'PUT', ruta: RUTA, token: 'admin', cuerpo: { nubeUrl: 'https://nube.ejemplo:9000' } });
    assert.equal(sinCsrf.status, 403);
    assert.deepEqual(sinCsrf.json, { mensaje: 'Acceso denegado' });
    assert.equal(existsSync(ctx.archivoUrl), false);

    const adminPut = await pedir(ctx.app, { metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true, cuerpo: { nubeUrl: 'https://nube.ejemplo:9000' } });
    assert.equal(adminPut.status, 200);
    assert.deepEqual(adminPut.json, { mensaje: MENSAJE_GUARDADO });
    assert.equal(existsSync(ctx.archivoUrl), true);
  } finally {
    await ctx.cerrar();
  }
});

test('GET reports effective URL, origin and restart flag; env wins over file', async () => {
  const ctx = await crearContexto({ urlEntorno: 'https://entorno.ejemplo:9000/', urlEfectiva: 'https://entorno.ejemplo:9000' });
  try {
    const sinArchivo = await pedir(ctx.app, { ruta: RUTA, token: 'admin' });
    assert.equal(sinArchivo.status, 200);
    assert.deepEqual(sinArchivo.json, {
      nubeUrl: 'https://entorno.ejemplo:9000',
      nubeUrlOrigen: 'entorno',
      reinicioRequerido: false,
    });
    assert.equal(sinArchivo.texto.includes('credencial'), false);

    const put = await pedir(ctx.app, {
      metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
      cuerpo: { nubeUrl: 'https://archivo.ejemplo:9100/' },
    });
    assert.equal(put.status, 200);
    const conArchivoDistinto = await pedir(ctx.app, { ruta: RUTA, token: 'admin' });
    assert.deepEqual(conArchivoDistinto.json, {
      nubeUrl: 'https://entorno.ejemplo:9000',
      nubeUrlOrigen: 'entorno',
      reinicioRequerido: true,
    });

    await pedir(ctx.app, {
      metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
      cuerpo: { nubeUrl: 'https://entorno.ejemplo:9000/' },
    });
    const conArchivoIgual = await pedir(ctx.app, { ruta: RUTA, token: 'admin' });
    assert.equal(/** @type {any} */ (conArchivoIgual.json).reinicioRequerido, false);
  } finally {
    await ctx.cerrar();
  }
});

test('file origin is reported and a saved change sets reinicioRequerido until restart', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-config-file-'));
  try {
    const archivoUrl = path.join(dir, 'nube-url');
    await guardarUrlNubeArchivo(archivoUrl, 'https://inicial.ejemplo:9000');
    const casos = crearCasosConfiguracion({
      archivoUrl,
      urlEntorno: '',
      urlEfectiva: 'https://inicial.ejemplo:9000',
    });
    const app = await iniciarAppPrueba({
      sesiones: { porAccess },
      registrar: (ruta) => registrarRutasConfiguracionNube(ruta, casos),
    });
    try {
      const inicial = await pedir(app, { ruta: RUTA, token: 'admin' });
      assert.deepEqual(inicial.json, {
        nubeUrl: 'https://inicial.ejemplo:9000',
        nubeUrlOrigen: 'archivo',
        reinicioRequerido: false,
      });
      const mismo = await pedir(app, {
        metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
        cuerpo: { nubeUrl: 'https://inicial.ejemplo:9000/' },
      });
      assert.equal(mismo.status, 200);
      const trasIgual = await pedir(app, { ruta: RUTA, token: 'admin' });
      assert.equal(/** @type {any} */ (trasIgual.json).reinicioRequerido, false);

      await pedir(app, {
        metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
        cuerpo: { nubeUrl: 'https://nueva.ejemplo:9000' },
      });
      const trasCambio = await pedir(app, { ruta: RUTA, token: 'admin' });
      assert.deepEqual(trasCambio.json, {
        nubeUrl: 'https://inicial.ejemplo:9000',
        nubeUrlOrigen: 'archivo',
        reinicioRequerido: true,
      });
    } finally {
      await app.cerrar();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('PUT writes the normalized URL in a 0600 file with no temp residue; GET never returns a credential', async () => {
  const ctx = await crearContexto();
  try {
    const r = await pedir(ctx.app, {
      metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
      cuerpo: { nubeUrl: '  https://nube.ejemplo.com:9000///  ' },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { mensaje: MENSAJE_GUARDADO });
    const contenido = readFileSync(ctx.archivoUrl, 'utf8');
    assert.equal(contenido.trim(), 'https://nube.ejemplo.com:9000');
    if (process.platform !== 'win32') assert.equal(statSync(ctx.archivoUrl).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(path.dirname(ctx.archivoUrl)), ['nube-url']);

    const get = await pedir(ctx.app, { ruta: RUTA, token: 'admin' });
    assert.deepEqual(get.json, {
      nubeUrl: '', nubeUrlOrigen: 'nada', reinicioRequerido: true,
    });
    assert.equal(get.texto.includes('credencial'), false);
  } finally {
    await ctx.cerrar();
  }
});

test('PUT null deletes the file, is idempotent and leaves a pending restart when a file URL was active', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-config-del-'));
  try {
    const archivoUrl = path.join(dir, 'nube-url');
    await guardarUrlNubeArchivo(archivoUrl, 'https://activa.ejemplo:9000');
    const casos = crearCasosConfiguracion({ archivoUrl, urlEntorno: '', urlEfectiva: 'https://activa.ejemplo:9000' });
    const app = await iniciarAppPrueba({
      sesiones: { porAccess },
      registrar: (ruta) => registrarRutasConfiguracionNube(ruta, casos),
    });
    try {
      const r = await pedir(app, {
        metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true, cuerpo: { nubeUrl: null },
      });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { mensaje: MENSAJE_BORRADO });
      assert.equal(existsSync(archivoUrl), false);
      assert.deepEqual(readdirSync(dir), []);

      const trasBorrar = await pedir(app, { ruta: RUTA, token: 'admin' });
      assert.deepEqual(trasBorrar.json, {
        nubeUrl: 'https://activa.ejemplo:9000',
        nubeUrlOrigen: 'archivo',
        reinicioRequerido: true,
      });

      const otraVez = await pedir(app, {
        metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true, cuerpo: { nubeUrl: null },
      });
      assert.equal(otraVez.status, 200);
      assert.deepEqual(otraVez.json, { mensaje: MENSAJE_BORRADO });
    } finally {
      await app.cerrar();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid URL is rejected with 400 without echoing it and leaves the file untouched', async () => {
  const ctx = await crearContexto();
  try {
    const valido = await pedir(ctx.app, {
      metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true,
      cuerpo: { nubeUrl: 'https://buena.ejemplo:9000' },
    });
    assert.equal(valido.status, 200);
    const antes = readFileSync(ctx.archivoUrl, 'utf8');

    for (const invalida of ['no-es-url-sentinel-123', 'ftp://nube.ejemplo:9000', 'https://nube.ejemplo/ruta', '']) {
      const r = await pedir(ctx.app, {
        metodo: 'PUT', ruta: RUTA, token: 'admin', csrf: true, cuerpo: { nubeUrl: invalida },
      });
      assert.equal(r.status, 400, invalida);
      assert.deepEqual(r.json, { mensaje: 'La URL de la nube no es válida' }, invalida);
      if (invalida.length > 3) assert.equal(r.texto.includes(invalida), false);
      assert.equal(readFileSync(ctx.archivoUrl, 'utf8'), antes);
    }
  } finally {
    await ctx.cerrar();
  }
});

test('file store normalizes trailing slashes, treats blank as absent and cleans up temp files on failure', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-config-store-'));
  try {
    const archivo = path.join(dir, 'sub', 'nube-url');
    assert.equal(await leerUrlNubeArchivo(archivo), '');
    await guardarUrlNubeArchivo(archivo, 'https://a.ejemplo:9000/');
    assert.equal(await leerUrlNubeArchivo(archivo), 'https://a.ejemplo:9000');
    if (process.platform !== 'win32') assert.equal(statSync(archivo).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(path.dirname(archivo)), ['nube-url']);

    writeFileSync(archivo, '   \n');
    assert.equal(await leerUrlNubeArchivo(archivo), '');

    await borrarUrlNubeArchivo(archivo);
    await borrarUrlNubeArchivo(archivo);
    assert.equal(existsSync(archivo), false);

    const objetivoDirectorio = path.join(dir, 'objetivo');
    mkdirSync(objetivoDirectorio);
    writeFileSync(path.join(objetivoDirectorio, 'centinela'), 'sigue');
    await assert.rejects(guardarUrlNubeArchivo(objetivoDirectorio, 'https://nube.ejemplo:9000'));
    assert.equal(readFileSync(path.join(objetivoDirectorio, 'centinela'), 'utf8'), 'sigue');
    assert.deepEqual(readdirSync(dir).sort(), ['objetivo', 'sub']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('config precedence env > DATA_DIR/nube-url > empty and exposes both startup inputs', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-config-env-'));
  try {
    const archivo = path.join(dir, 'nube-url');
    assert.equal(cargarConfig({ NODE_ENV: 'test', DATA_DIR: dir }).nubeUrl, '');
    assert.equal(cargarConfig({ NODE_ENV: 'test', DATA_DIR: dir }).archivoUrlNube, archivo);
    assert.equal(cargarConfig({ NODE_ENV: 'test', DATA_DIR: dir }).nubeUrlEntorno, '');

    writeFileSync(archivo, '  https://archivo.ejemplo:9000/  \n');
    const desdeArchivo = cargarConfig({ NODE_ENV: 'test', DATA_DIR: dir });
    assert.equal(desdeArchivo.nubeUrl, 'https://archivo.ejemplo:9000');
    assert.equal(desdeArchivo.nubeUrlEntorno, '');

    const desdeEntorno = cargarConfig({
      NODE_ENV: 'test', DATA_DIR: dir, NUBE_URL: ' https://entorno.ejemplo:9000/ ',
    });
    assert.equal(desdeEntorno.nubeUrl, 'https://entorno.ejemplo:9000');
    assert.equal(desdeEntorno.nubeUrlEntorno, 'https://entorno.ejemplo:9000');

    writeFileSync(archivo, '   \n');
    assert.equal(cargarConfig({ NODE_ENV: 'test', DATA_DIR: dir }).nubeUrl, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
