// @ts-check
// SEG-1: once installed (the permanent state), POST /api/instalacion/completar is rejected BEFORE
// the multipart body is read, so an anonymous client can no longer fill the temp folder; a wrong
// X-Install-Token header too. Same status and message as the use case (contract parity).
// C18: multer stores uploads in the configured temp folder (DATA_DIR/tmp), never os.tmpdir().
// Real HTTP against the real ruta() chain, the installation routes and the error handler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { setTimeout as esperar } from 'node:timers/promises';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import express from 'express';
import { z } from 'zod';
import { crearRegistroRutas } from '../src/plataforma/http/ruta.js';
import { manejadorErrores } from '../src/plataforma/http/errores.js';
import { crearCsrf } from '../src/plataforma/seguridad/csrf.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearCasosInstalacion } from '../src/modulos/instalacion/casos-de-uso.js';
import { registrarRutasInstalacion } from '../src/modulos/instalacion/rutas.js';

const TOKEN = 'token-de-instalacion-correcto';
const LIMITE = '----limite-prueba-seg1';
const COMPLETAR = '/api/instalacion/completar';

/** @type {import('../src/dependencias/contratos.js').Registro} */
const silencioso = {
  trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, fatal: () => {},
  hijo: () => silencioso,
  nativo: null,
};

/**
 * Installation use cases over fake ports; `vistos` collects every command that reached completar.
 * @param {boolean} instalada
 */
const casosInstalacion = (instalada) => {
  const casos = crearCasosInstalacion(/** @type {any} */ ({
    usuarios: { usuarioRaizId: () => (instalada ? 1 : null) },
    token: { valido: (/** @type {string | null | undefined} */ t) => t === TOKEN, consumir: async () => {} },
  }));
  /** @type {Parameters<typeof casos.completar>[0][]} */
  const vistos = [];
  /** @type {typeof casos} */
  const espia = {
    ...casos,
    completar: (cmd, ctx) => {
      vistos.push(cmd);
      return casos.completar(cmd, ctx);
    },
  };
  return { casos: espia, vistos };
};

/**
 * Express app with the real ruta() chain and error handler on an ephemeral port.
 * @param {string} dirTemporal
 * @param {(ruta: import('../src/plataforma/http/ruta.js').Ruta) => void} registrar
 */
const levantar = async (dirTemporal, registrar) => {
  const aleatorio = crearAleatorioNode();
  const csrf = crearCsrf({ secreto: 'x'.repeat(40), resumen: crearResumenNode(), aleatorio });
  const rutas = crearRegistroRutas({ csrf, registro: silencioso, dirTemporal });
  registrar(rutas.ruta);
  const app = express();
  rutas.montar(app);
  app.use(manejadorErrores(silencioso));
  const servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (servidor.address());
  return {
    port,
    cerrar: () => {
      servidor.closeAllConnections();
      servidor.close();
    },
  };
};

/**
 * Starts a multipart upload (one file part, 64 KiB) and NEVER finishes the body. Resolves only if
 * the server answers without waiting for the upload; a server that reads the body first (multer)
 * never answers, so it rejects after 3 s.
 * @param {number} port
 * @param {Record<string, string>} [cabeceras]
 * @returns {Promise<{ estado: number, cuerpo: unknown }>}
 */
const subidaSinTerminar = (port, cabeceras = {}) => new Promise((resolve, reject) => {
  const req = http.request({
    host: '127.0.0.1', port, method: 'POST', path: COMPLETAR,
    headers: { 'Content-Type': `multipart/form-data; boundary=${LIMITE}`, 'Transfer-Encoding': 'chunked', ...cabeceras },
  });
  const plazo = setTimeout(() => {
    req.destroy();
    reject(new Error('the server waited for the upload body instead of rejecting it first'));
  }, 3000);
  req.on('response', (res) => {
    let texto = '';
    res.setEncoding('utf8');
    res.on('data', (/** @type {string} */ c) => { texto += c; });
    res.on('end', () => {
      clearTimeout(plazo);
      req.destroy();
      resolve({ estado: res.statusCode ?? 0, cuerpo: JSON.parse(texto) });
    });
  });
  req.on('error', (err) => {
    clearTimeout(plazo);
    reject(err);
  });
  req.write(`--${LIMITE}\r\nContent-Disposition: form-data; name="db"; filename="respaldo.db"\r\n`
    + 'Content-Type: application/octet-stream\r\n\r\n');
  req.write(Buffer.alloc(64 * 1024, 7));
});

/** @param {(dir: string) => Promise<void>} fn */
const conTemporal = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'seg1-'));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('admitir: same order, codes and messages as completar; a missing header is left to the form token', () => {
  const pendiente = casosInstalacion(false).casos;
  assert.doesNotThrow(() => pendiente.admitir(undefined));
  assert.doesNotThrow(() => pendiente.admitir(''));
  assert.doesNotThrow(() => pendiente.admitir(TOKEN));
  assert.throws(() => pendiente.admitir('otro-token'), { mensaje: 'Token de instalación inválido', tipo: 'prohibido' });
  const instalada = casosInstalacion(true).casos;
  assert.throws(() => instalada.admitir(TOKEN), { mensaje: 'La instalación ya fue completada', tipo: 'invalido' });
  assert.throws(() => instalada.admitir(undefined), { mensaje: 'La instalación ya fue completada', tipo: 'invalido' });
});

test('SEG-1: once installed, a multipart POST is rejected before the upload is read and no temp file is written', async () => {
  await conTemporal(async (dir) => {
    const { casos, vistos } = casosInstalacion(true);
    const srv = await levantar(dir, (ruta) => registrarRutasInstalacion(ruta, casos));
    try {
      // Not even the right token helps: the "installed" check comes first, as in completar.
      /** @type {Record<string, string>[]} */
      const variantes = [{}, { 'X-Install-Token': TOKEN }, { 'X-Install-Token': 'otro-token' }];
      for (const cabeceras of variantes) {
        const r = await subidaSinTerminar(srv.port, cabeceras);
        assert.equal(r.estado, 400);
        assert.deepEqual(r.cuerpo, { mensaje: 'La instalación ya fue completada' });
      }
      assert.equal(vistos.length, 0, 'the handler never ran');
      assert.deepEqual(readdirSync(dir), [], 'nothing was written to the temp folder');
    } finally {
      srv.cerrar();
    }
  });
});

test('SEG-1: while pending, a wrong X-Install-Token header is rejected (403) before the upload is read', async () => {
  await conTemporal(async (dir) => {
    const { casos, vistos } = casosInstalacion(false);
    const srv = await levantar(dir, (ruta) => registrarRutasInstalacion(ruta, casos));
    try {
      const r = await subidaSinTerminar(srv.port, { 'X-Install-Token': 'otro-token' });
      assert.equal(r.estado, 403);
      assert.deepEqual(r.cuerpo, { mensaje: 'Token de instalación inválido' });
      assert.equal(vistos.length, 0);
      assert.deepEqual(readdirSync(dir), []);
    } finally {
      srv.cerrar();
    }
  });
});

test('C18: the form token still works (no header) and multer writes the upload in the configured temp folder', async () => {
  await conTemporal(async (dir) => {
    const { casos, vistos } = casosInstalacion(false);
    const srv = await levantar(dir, (ruta) => registrarRutasInstalacion(ruta, casos));
    try {
      const fd = new FormData();
      // A wrong form token: the upload is stored, then completar rejects it (defense in depth).
      fd.append('tokenInstalacion', 'otro-token');
      fd.append('rootPassword', 'ClaveRoot2026');
      fd.append('db', new Blob(['x'.repeat(1024)]), 'respaldo.db');
      const r = await fetch(`http://127.0.0.1:${srv.port}${COMPLETAR}`, { method: 'POST', body: fd });
      assert.equal(r.status, 403);
      assert.deepEqual(await r.json(), { mensaje: 'Token de instalación inválido' });
      assert.equal(vistos.length, 1);
      const temporal = vistos[0].db;
      assert.ok(temporal, 'the uploaded file reached the use case');
      assert.equal(path.dirname(temporal), dir);
      // The request's temp files are removed when the response closes.
      for (let i = 0; i < 100 && readdirSync(dir).length > 0; i++) await esperar(10);
      assert.deepEqual(readdirSync(dir), []);
    } finally {
      srv.cerrar();
    }
  });
});

test('ruta() refuses a precondicion that is not a function', () => {
  const csrf = crearCsrf({ secreto: 'x'.repeat(40), resumen: crearResumenNode(), aleatorio: crearAleatorioNode() });
  const { ruta } = crearRegistroRutas({ csrf, registro: silencioso, dirTemporal: os.tmpdir() });
  assert.throws(() => ruta(/** @type {any} */ ({
    metodo: 'POST', path: '/api/prueba', acceso: 'publico', entrada: { body: z.object({}) }, salida: null,
    precondicion: 'no-es-funcion', handler: () => {},
  })), /invalid "precondicion"/);
});
