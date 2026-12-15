// @ts-check
// S8 pending view: GET visible to ADMIN and SUPERVISOR; actions (reanudar, reintentar) ADMIN only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { crearEstadoEmisor } from '../../src/modulos/sincronizacion-nube/estado.js';
import { crearEmisorNube } from '../../src/modulos/sincronizacion-nube/emisor.js';
import { crearEncadenarNube } from '../../src/modulos/sincronizacion-nube/encadenador.js';
import { crearCasosSincronizacion } from '../../src/modulos/sincronizacion-nube/casos-de-uso.js';
import { registrarRutasSincronizacion } from '../../src/modulos/sincronizacion-nube/rutas.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { pedir, porAccess } from './apoyo.js';

const resumen = crearResumenNode();

const registroSilencioso = {
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  /** @returns {typeof registroSilencioso} */
  hijo() { return registroSilencioso; },
  nativo: null,
};

const crearContexto = async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-pendientes-'));
  let ahora = new Date('2026-12-15T10:00:00.000Z');
  const reloj = { ahora: () => new Date(ahora.getTime()), ahoraIso: () => ahora.toISOString() };
  const encadenar = crearEncadenarNube({ resumen });
  const cola = crearColaNube({ ruta: path.join(dir, 'nube', 'cola.db'), reloj, encadenar });
  const estado = crearEstadoEmisor({ ruta: path.join(dir, 'nube', 'estado.db'), reloj });
  const cliente = /** @type {import('../../src/dependencias/contratos.js').ClienteNube} */ ({
    enviarLote: async () => { throw new Error('no usado'); },
    leerEstado: async () => { throw new Error('no usado'); },
    notificarDivergencia: async () => { throw new Error('no usado'); },
    activarInstalacion: async () => { throw new Error('no usado'); },
  });
  const emisor = crearEmisorNube({ cola, cliente, estado, reloj, registro: registroSilencioso });
  let ejecucionesForzadas = 0;
  const proceso = { ejecutarAhora: async () => { ejecucionesForzadas++; return null; } };
  const casos = crearCasosSincronizacion(/** @type {any} */ ({
    cliente, custodia: {}, cola, estado, emisor, reloj, proceso,
  }));
  const app = await iniciarAppPrueba({
    sesiones: { porAccess },
    registrar: (ruta) => registrarRutasSincronizacion(ruta, casos),
  });
  return {
    dir,
    reloj,
    cola,
    estado,
    emisor,
    casos,
    app,
    avanzar: (/** @type {number} */ ms) => { ahora = new Date(ahora.getTime() + ms); },
    ejecucionesForzadas: () => ejecucionesForzadas,
    cerrar: async () => {
      await app.cerrar();
      cola.cerrar();
      estado.cerrar();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

/** @param {import('./apoyo.js').AppPrueba} app @param {string | undefined} token */
const getPendientes = (app, token) => pedir(app, { ruta: '/api/sincronizacion/pendientes', token });

test('pendientes role matrix: ADMIN and SUPERVISOR see it, others get 401/403', async () => {
  const ctx = await crearContexto();
  try {
    for (const token of ['admin', 'supervisor']) {
      const r = await getPendientes(ctx.app, token);
      assert.equal(r.status, 200, token);
      assert.equal(r.json?.pendientes, 0);
    }
    const anonimo = await getPendientes(ctx.app, undefined);
    assert.equal(anonimo.status, 401);
    assert.deepEqual(anonimo.json, { mensaje: 'No autorizado' });
    for (const token of ['usuario', 'lector', 'root']) {
      const r = await getPendientes(ctx.app, token);
      assert.equal(r.status, 403, token);
      assert.deepEqual(r.json, { mensaje: 'Acceso denegado' });
    }
  } finally {
    await ctx.cerrar();
  }
});

test('pendientes summary reports count, oldest age, emitter state, pause reason and support recommendation', async () => {
  const ctx = await crearContexto();
  try {
    const ruta = '/api/sincronizacion/pendientes';
    const vacio = await pedir(ctx.app, { ruta, token: 'admin' });
    assert.equal(vacio.status, 200);
    assert.deepEqual(vacio.json, {
      pendientes: 0,
      masAntiguoEn: null,
      antiguedadMasAntiguaSeg: null,
      emisor: {
        estado: 'activo',
        pausado: false,
        motivo: null,
        reintentarHasta: null,
        desdeSeq: null,
        actualizadoEn: null,
        notificacionPendiente: false,
      },
      recomendacion: 'Se recomienda comunicar con soporte.',
    });

    const e1 = ctx.cola.registrar({ cambios: [{ tabla: 'proveedores', op: 'upsert', clave: { id: 1 }, fila: { id: 1 } }] });
    ctx.avanzar(2_000);
    ctx.cola.registrar({ cambios: [{ tabla: 'proveedores', op: 'upsert', clave: { id: 2 }, fila: { id: 2 } }] });
    ctx.avanzar(8_000);
    const dos = await pedir(ctx.app, { ruta, token: 'supervisor' });
    assert.equal(dos.status, 200);
    assert.deepEqual(dos.json, {
      pendientes: 2,
      masAntiguoEn: '2026-12-15T10:00:00.000Z',
      antiguedadMasAntiguaSeg: 10,
      emisor: {
        estado: 'activo',
        pausado: false,
        motivo: null,
        reintentarHasta: null,
        desdeSeq: null,
        actualizadoEn: null,
        notificacionPendiente: false,
      },
      recomendacion: 'Se recomienda comunicar con soporte.',
    });

    ctx.cola.marcarConfirmados(e1.seq);
    ctx.estado.guardar({
      pausado: true,
      motivo: 'divergencia',
      detalle: {
        esperado: { seq: 9, hashPrevio: 'b'.repeat(64) },
        local: { ultimoSeqConfirmado: 1, ultimoHash: 'a'.repeat(64), ultimoSeq: 2, loteDesdeSeq: 2, loteHastaSeq: 2 },
        notificacionPendiente: true,
      },
    });
    const pausado = await pedir(ctx.app, { ruta, token: 'admin' });
    assert.equal(pausado.status, 200);
    assert.equal(pausado.json?.pendientes, 1);
    assert.equal(pausado.json?.masAntiguoEn, '2026-12-15T10:00:02.000Z');
    assert.equal(pausado.json?.antiguedadMasAntiguaSeg, 8);
    assert.deepEqual(pausado.json?.emisor, {
      estado: 'pausado',
      pausado: true,
      motivo: 'divergencia',
      reintentarHasta: null,
      desdeSeq: null,
      actualizadoEn: '2026-12-15T10:00:10.000Z',
      notificacionPendiente: true,
    });
    assert.match(String(pausado.json?.recomendacion), /soporte/);
  } finally {
    await ctx.cerrar();
  }
});

test('SUPERVISOR cannot resume or retry; ADMIN does and the state changes', async () => {
  const ctx = await crearContexto();
  try {
    ctx.estado.guardar({
      pausado: true,
      motivo: 'divergencia',
      detalle: { esperado: null, local: {} },
    });
    const anonimo = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reanudar', csrf: true });
    assert.equal(anonimo.status, 401);

    for (const token of ['supervisor', 'usuario', 'lector', 'root']) {
      const r = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reanudar', token, csrf: true });
      assert.equal(r.status, 403, token);
    }
    const reintentarSup = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reintentar', token: 'supervisor', csrf: true });
    assert.equal(reintentarSup.status, 403);
    assert.equal(ctx.estado.leer().pausado, true);
    assert.equal(ctx.estado.leer().motivo, 'divergencia');

    const sinCsrf = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reanudar', token: 'admin' });
    assert.equal(sinCsrf.status, 403);

    const reanudar = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reanudar', token: 'admin', csrf: true });
    assert.equal(reanudar.status, 200);
    assert.equal(reanudar.json?.emisor.pausado, false);
    assert.equal(reanudar.json?.emisor.motivo, null);
    assert.equal(ctx.estado.leer().pausado, false);
  } finally {
    await ctx.cerrar();
  }
});

test('ADMIN retry clears Retry-After, forces a tick and SUPERVISOR read shows the wait', async () => {
  const ctx = await crearContexto();
  try {
    ctx.estado.guardar({ reintentarHasta: '2026-12-15T10:01:00.000Z', motivo: 'limite' });
    const esperando = await pedir(ctx.app, { ruta: '/api/sincronizacion/pendientes', token: 'supervisor' });
    assert.equal(esperando.status, 200);
    assert.equal(esperando.json?.emisor.estado, 'esperando');
    assert.equal(esperando.json?.emisor.reintentarHasta, '2026-12-15T10:01:00.000Z');

    const r = await pedir(ctx.app, { metodo: 'POST', ruta: '/api/sincronizacion/reintentar', token: 'admin', csrf: true });
    assert.equal(r.status, 200);
    assert.equal(r.json?.emisor.estado, 'activo');
    assert.equal(r.json?.emisor.reintentarHasta, null);
    assert.equal(ctx.estado.leer().reintentarHasta, null);
    assert.equal(ctx.ejecucionesForzadas(), 1);
  } finally {
    await ctx.cerrar();
  }
});
