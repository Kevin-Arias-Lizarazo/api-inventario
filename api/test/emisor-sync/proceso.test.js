// @ts-check
// S6 periodic emitter process: 5 s in-process timer gated by NUBE_SYNC_HABILITADA, response table
// wiring (confirm / pause + N5 notice / retry the same lote).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { crearProcesoEmisor, INTERVALO_EMISOR_MS } from '../../src/modulos/sincronizacion-nube/proceso.js';
import { crearEmisorNube } from '../../src/modulos/sincronizacion-nube/emisor.js';
import { crearEncadenarNube } from '../../src/modulos/sincronizacion-nube/encadenador.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { crearEstadoEmisor } from '../../src/modulos/sincronizacion-nube/estado.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { HASH_GENESIS } from '../../src/modulos/sincronizacion-nube/dominio.js';

/** @typedef {import('../../src/modulos/sincronizacion-nube/dominio.js').CambioCola} CambioCola */
/** @typedef {import('../../src/dependencias/contratos.js').ClienteNube} ClienteNube */
/** @typedef {import('../../src/dependencias/contratos.js').LoteSincronizacion} LoteSincronizacion */
/** @typedef {import('../../src/dependencias/contratos.js').ResultadoLote} ResultadoLote */
/** @typedef {import('../../src/modulos/sincronizacion-nube/notificacion.js').AvisoDivergenciaNube} AvisoDivergenciaNube */

const resumen = crearResumenNode();

const registroSilencioso = {
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  /** @returns {typeof registroSilencioso} */
  hijo() { return registroSilencioso; },
  nativo: null,
};

/** @param {string} tabla @param {number} id @param {Record<string, unknown>} [extra] @returns {CambioCola} */
const upsert = (tabla, id, extra = {}) => ({
  tabla,
  op: 'upsert',
  clave: { id },
  fila: { id, ...extra },
});

const crearTemporizadorFalso = () => {
  /** @type {{ fn: () => void, ms: number, unref: () => void }[]} */
  const programados = [];
  /** @type {unknown[]} */
  const limpiados = [];
  let unrefs = 0;
  const temporizador = {
    /** @param {() => void} fn @param {number} ms */
    setInterval: (fn, ms) => {
      const id = { fn, ms, unref: () => { unrefs++; } };
      programados.push(id);
      return id;
    },
    /** @param {unknown} id */
    clearInterval: (id) => { limpiados.push(id); },
  };
  return { temporizador, programados, limpiados, unrefs: () => unrefs };
};

const crearEntorno = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-proceso-'));
  let ahora = new Date('2026-12-15T10:00:00.000Z');
  const reloj = { ahora: () => new Date(ahora.getTime()), ahoraIso: () => ahora.toISOString() };
  const cola = crearColaNube({ ruta: path.join(dir, 'nube', 'cola.db'), reloj, encadenar: crearEncadenarNube({ resumen }) });
  const estado = crearEstadoEmisor({ ruta: path.join(dir, 'nube', 'estado.db'), reloj });
  /** @type {LoteSincronizacion[]} */
  const lotes = [];
  /** @type {ClienteNube} */
  const cliente = {
    enviarLote: async () => { throw new Error('fake cliente sin respuestas'); },
    leerEstado: async () => { throw new Error('no usado'); },
    activarInstalacion: async () => { throw new Error('no usado'); },
    notificarDivergencia: async () => { throw new Error('no usado'); },
  };
  const emisor = crearEmisorNube({ cola, cliente, estado, reloj, registro: registroSilencioso });
  return {
    dir,
    reloj,
    cola,
    estado,
    cliente,
    emisor,
    lotes,
    avanzar: (/** @type {number} */ ms) => { ahora = new Date(ahora.getTime() + ms); },
    cerrar: () => {
      cola.cerrar();
      estado.cerrar();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

test('timer gating: NUBE_SYNC_HABILITADA=false programs no 5 s timer, enabled programs exactly one', () => {
  const ctx = crearEntorno();
  try {
    const apagado = crearTemporizadorFalso();
    const procesoApagado = crearProcesoEmisor({
      habilitada: false,
      emisor: ctx.emisor,
      estado: ctx.estado,
      cliente: ctx.cliente,
      reloj: ctx.reloj,
      registro: registroSilencioso,
      temporizador: apagado.temporizador,
    });
    assert.equal(procesoApagado.activo(), false);
    assert.equal(apagado.programados.length, 0);
    assert.equal(procesoApagado.iniciar(), false);
    assert.equal(apagado.programados.length, 0);

    const encendido = crearTemporizadorFalso();
    const proceso = crearProcesoEmisor({
      habilitada: true,
      emisor: ctx.emisor,
      estado: ctx.estado,
      cliente: ctx.cliente,
      reloj: ctx.reloj,
      registro: registroSilencioso,
      temporizador: encendido.temporizador,
    });
    assert.equal(proceso.activo(), true);
    assert.equal(encendido.programados.length, 1);
    assert.equal(encendido.programados[0].ms, INTERVALO_EMISOR_MS);
    assert.equal(INTERVALO_EMISOR_MS, 5_000);
    assert.equal(encendido.unrefs(), 1);
    assert.equal(proceso.iniciar(), true);
    assert.equal(encendido.programados.length, 1, 'iniciar is idempotent');
    proceso.detener();
    assert.equal(encendido.limpiados.length, 1);
    assert.equal(proceso.activo(), false);
  } finally {
    ctx.cerrar();
  }
});

test('process tick confirms pending events on 200 duplicado:true', async () => {
  const ctx = crearEntorno();
  try {
    const e1 = ctx.cola.registrar({ cambios: [upsert('proveedores', 1)] });
    const e2 = ctx.cola.registrar({ cambios: [upsert('proveedores', 2)] });
    ctx.cliente.enviarLote = async (lote) => {
      ctx.lotes.push(lote);
      return { tipo: 'aceptado', estado: 200, aceptadoHasta: e2.seq, hash: e2.hash, duplicado: true };
    };
    const falso = crearTemporizadorFalso();
    const proceso = crearProcesoEmisor({
      habilitada: true,
      emisor: ctx.emisor,
      estado: ctx.estado,
      cliente: ctx.cliente,
      reloj: ctx.reloj,
      registro: registroSilencioso,
      temporizador: falso.temporizador,
    });
    const r = await proceso.ejecutarAhora();
    assert.equal(r?.accion, 'confirmar');
    assert.equal(r?.duplicado, true);
    assert.deepEqual(ctx.lotes[0].eventos.map((e) => e.seq), [e1.seq, e2.seq]);
    assert.deepEqual(ctx.cola.pendientes(), []);
    assert.equal(ctx.estado.leer().pausado, false);
  } finally {
    ctx.cerrar();
  }
});

test('non-convergent 409 pauses and sends the N5 divergence notice fire-and-forget', async () => {
  const ctx = crearEntorno();
  try {
    const e1 = ctx.cola.registrar({ cambios: [upsert('proveedores', 1)] });
    const e2 = ctx.cola.registrar({ cambios: [upsert('proveedores', 2)] });
    const esperado = { seq: 7, hashPrevio: 'c'.repeat(64) };
    ctx.cliente.enviarLote = async (lote) => {
      ctx.lotes.push(lote);
      return { tipo: 'conflicto', estado: 409, mensaje: 'Lote fuera de secuencia', esperado };
    };
    /** @type {AvisoDivergenciaNube[]} */
    const avisos = /** @type {AvisoDivergenciaNube[]} */ ([]);
    /** @type {(valor?: unknown) => void} */
    let resolver = () => {};
    const avisoPendiente = new Promise((resolverPromesa) => { resolver = resolverPromesa; });
    ctx.cliente.notificarDivergencia = async (aviso) => {
      avisos.push(/** @type {AvisoDivergenciaNube} */ (aviso));
      return avisoPendiente;
    };
    const falso = crearTemporizadorFalso();
    const proceso = crearProcesoEmisor({
      habilitada: true,
      emisor: ctx.emisor,
      estado: ctx.estado,
      cliente: ctx.cliente,
      reloj: ctx.reloj,
      registro: registroSilencioso,
      temporizador: falso.temporizador,
    });

    // The tick resolves while the notification promise is still pending (fire-and-forget).
    const r = await proceso.ejecutarAhora();
    assert.equal(r?.accion, 'pausar');
    const estadoPausado = ctx.estado.leer();
    assert.equal(estadoPausado.pausado, true);
    assert.equal(estadoPausado.motivo, 'divergencia');
    const detalle = /** @type {any} */ (estadoPausado.detalle);
    assert.equal(detalle.notificacionPendiente, true, 'pending notice is recorded before the call resolves');

    assert.equal(avisos.length, 1);
    assert.deepEqual(avisos[0], {
      evento: {
        tipo: 'divergencia',
        motivo: 'divergencia-n5',
        mensaje: 'La cadena local no coincide con la nube',
        esperado,
        local: {
          ultimoSeqConfirmado: 0,
          ultimoHash: HASH_GENESIS,
          ultimoSeq: e2.seq,
          loteDesdeSeq: e1.seq,
          loteHastaSeq: e2.seq,
        },
        ocurridoEn: '2026-12-15T10:00:00.000Z',
      },
    });
    assert.deepEqual(ctx.lotes[0].eventos.map((e) => e.seq), [e1.seq, e2.seq]);

    resolver();
    await new Promise((r2) => setImmediate(r2));
    const luego = /** @type {any} */ (ctx.estado.leer().detalle);
    assert.equal(luego.notificacionPendiente, false, 'delivered notice clears the pending flag');
    assert.deepEqual(luego.esperado, esperado);
    assert.deepEqual(luego.local, detalle.local);

    const otra = await proceso.ejecutarAhora();
    assert.equal(otra?.accion, 'pausada');
    assert.equal(ctx.lotes.length, 1, 'paused emitter does not retry the lote');
    assert.equal(avisos.length, 1);
  } finally {
    ctx.cerrar();
  }
});

test('divergence notice stays pending when the client lacks the port method or the call rejects', async () => {
  for (const caso of ['sin-metodo', 'rechaza']) {
    const ctx = crearEntorno();
    try {
      ctx.cola.registrar({ cambios: [upsert('proveedores', 1)] });
      ctx.cliente.enviarLote = async () => ({
        tipo: 'conflicto', estado: 409, mensaje: 'Cadena divergente',
        esperado: { seq: 1, hashPrevio: 'f'.repeat(64) },
      });
      if (caso === 'rechaza') {
        ctx.cliente.notificarDivergencia = async () => { throw new Error('sin red'); };
      }
      const falso = crearTemporizadorFalso();
      const proceso = crearProcesoEmisor({
        habilitada: true,
        emisor: ctx.emisor,
        estado: ctx.estado,
        cliente: ctx.cliente,
        reloj: ctx.reloj,
        registro: registroSilencioso,
        temporizador: falso.temporizador,
      });
      const r = await proceso.ejecutarAhora();
      assert.equal(r?.accion, 'pausar');
      await new Promise((r2) => setImmediate(r2));
      const detalle = /** @type {any} */ (ctx.estado.leer().detalle);
      assert.equal(detalle.notificacionPendiente, true, caso);
      assert.equal(ctx.estado.leer().pausado, true, caso);
    } finally {
      ctx.cerrar();
    }
  }
});

/** @type {ResultadoLote[]} */
const REINTENTABLES = [
  { tipo: 'invalido', estado: 400, mensaje: 'mal' },
  { tipo: 'no-autorizado', estado: 401, mensaje: 'credencial' },
  { tipo: 'demasiado-grande', estado: 413, mensaje: 'grande' },
  { tipo: 'error-servidor', estado: 500, mensaje: 'interno', requestId: 'r1' },
  { tipo: 'no-disponible', estado: 503, mensaje: 'caido', requestId: 'r2' },
];

for (const respuesta of REINTENTABLES) {
  test(`${respuesta.estado} keeps the emitter active and retries the same lote on the next tick`, async () => {
    const ctx = crearEntorno();
    try {
      const [evento] = [ctx.cola.registrar({ cambios: [upsert('proveedores', 1)] })];
      let llamada = 0;
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        llamada++;
        return llamada === 1
          ? respuesta
          : { tipo: 'aceptado', estado: 200, aceptadoHasta: evento.seq, hash: evento.hash, duplicado: false };
      };
      let avisos = 0;
      ctx.cliente.notificarDivergencia = async () => { avisos++; return { tipo: 'aceptado', estado: 204 }; };
      const falso = crearTemporizadorFalso();
      const proceso = crearProcesoEmisor({
        habilitada: true,
        emisor: ctx.emisor,
        estado: ctx.estado,
        cliente: ctx.cliente,
        reloj: ctx.reloj,
        registro: registroSilencioso,
        temporizador: falso.temporizador,
      });
      const primero = await proceso.ejecutarAhora();
      assert.equal(primero?.accion, 'reintentar');
      assert.equal(ctx.estado.leer().pausado, false);
      assert.equal(ctx.estado.leer().motivo, respuesta.tipo);
      assert.equal(avisos, 0);

      const segundo = await proceso.ejecutarAhora();
      assert.equal(segundo?.accion, 'confirmar');
      assert.deepEqual(ctx.lotes[0], ctx.lotes[1]);
      assert.deepEqual(ctx.cola.pendientes(), []);
    } finally {
      ctx.cerrar();
    }
  });
}

test('429 waits Retry-After across ticks before resending the same lote', async () => {
  const ctx = crearEntorno();
  try {
    const evento = ctx.cola.registrar({ cambios: [upsert('proveedores', 1)] });
    let llamada = 0;
    ctx.cliente.enviarLote = async (lote) => {
      ctx.lotes.push(lote);
      llamada++;
      return llamada === 1
        ? { tipo: 'limite', estado: 429, mensaje: 'espera', retryAfterSeg: 30 }
        : { tipo: 'aceptado', estado: 200, aceptadoHasta: evento.seq, hash: evento.hash, duplicado: false };
    };
    const falso = crearTemporizadorFalso();
    const proceso = crearProcesoEmisor({
      habilitada: true,
      emisor: ctx.emisor,
      estado: ctx.estado,
      cliente: ctx.cliente,
      reloj: ctx.reloj,
      registro: registroSilencioso,
      temporizador: falso.temporizador,
    });
    const primero = await proceso.ejecutarAhora();
    assert.equal(primero?.accion, 'reintentar');
    assert.equal(ctx.estado.leer().reintentarHasta, '2026-12-15T10:00:30.000Z');

    ctx.avanzar(29_000);
    const espera = await proceso.ejecutarAhora();
    assert.equal(espera?.accion, 'esperando');
    assert.equal(ctx.lotes.length, 1);

    ctx.avanzar(1_000);
    const segundo = await proceso.ejecutarAhora();
    assert.equal(segundo?.accion, 'confirmar');
    assert.deepEqual(ctx.lotes[0], ctx.lotes[1]);
  } finally {
    ctx.cerrar();
  }
});
