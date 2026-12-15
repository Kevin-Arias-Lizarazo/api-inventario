// @ts-check
// S5: emitter reads pending events, sends one lote through ClienteNube and handles every raw
// outcome (200/duplicate, convergent and divergent 409, retryable errors and Retry-After).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { crearEmisorNube } from '../../src/modulos/sincronizacion-nube/emisor.js';
import { crearEncadenarNube } from '../../src/modulos/sincronizacion-nube/encadenador.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { crearEstadoEmisor } from '../../src/modulos/sincronizacion-nube/estado.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { ESQUEMA_VERSION, HASH_GENESIS } from '../../src/modulos/sincronizacion-nube/dominio.js';
import { MODO_JCS, verificarEslabon } from '../../src/modulos/sincronizacion-nube/nucleo/cadena.js';

/** @typedef {import('../../src/modulos/sincronizacion-nube/dominio.js').CambioCola} CambioCola */
/** @typedef {import('../../src/modulos/sincronizacion-nube/dominio.js').EventoCola} EventoCola */
/** @typedef {import('../../src/dependencias/contratos.js').ResultadoLote} ResultadoLote */
/** @typedef {import('../../src/dependencias/contratos.js').LoteSincronizacion} LoteSincronizacion */
/** @typedef {import('../../src/dependencias/contratos.js').ClienteNube} ClienteNube */

/**
 * @typedef {{
 *   dir: string,
 *   reloj: { ahora: () => Date, ahoraIso: () => string },
 *   cola: ReturnType<typeof crearColaNube>,
 *   estado: ReturnType<typeof crearEstadoEmisor>,
 *   cliente: ClienteNube,
 *   lotes: LoteSincronizacion[],
 *   rutaEstado: string,
 *   avanzar: (ms: number) => void,
 *   emisor: ReturnType<typeof crearEmisorNube>,
 * }} Ctx
 */

const resumen = crearResumenNode();

/** @param {string} tabla @param {number} id @param {Record<string, unknown>} [extra] @returns {CambioCola} */
const upsert = (tabla, id, extra = {}) => ({
  tabla,
  op: 'upsert',
  clave: { id },
  fila: { id, ...extra },
});

const registroSilencioso = {
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  /** @returns {typeof registroSilencioso} */
  hijo() { return registroSilencioso; },
  nativo: null,
};

/**
 * Fresh queue, state store, clock and fake ClienteNube in a temp directory outside the worktree.
 * @param {{ despues: (ctx: Ctx) => Promise<void> | void }} opciones
 */
const contexto = async (opciones) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'emisor-sync-'));
  let ahora = new Date('2026-12-15T10:00:00.000Z');
  const reloj = { ahora: () => new Date(ahora.getTime()), ahoraIso: () => ahora.toISOString() };
  const encadenar = crearEncadenarNube({ resumen });
  const cola = crearColaNube({ ruta: path.join(dir, 'nube', 'cola.db'), reloj, encadenar });
  const rutaEstado = path.join(dir, 'nube', 'estado.db');
  const estado = crearEstadoEmisor({ ruta: rutaEstado, reloj });
  /** @type {LoteSincronizacion[]} */
  const lotes = [];
  /** @type {ClienteNube} */
  const cliente = {
    enviarLote: async () => { throw new Error('fake cliente sin respuestas'); },
    leerEstado: async () => { throw new Error('no usado'); },
    activarInstalacion: async () => { throw new Error('no usado'); },
    notificarDivergencia: async () => { throw new Error('no usado'); },
  };
  const ctx = /** @type {Ctx} */ ({
    dir,
    reloj,
    cola,
    estado,
    cliente,
    lotes,
    rutaEstado,
    avanzar: (/** @type {number} */ ms) => { ahora = new Date(ahora.getTime() + ms); },
    emisor: crearEmisorNube({ cola, cliente, estado, reloj, registro: registroSilencioso }),
  });
  try {
    await opciones.despues(ctx);
  } finally {
    cola.cerrar();
    estado.cerrar();
    rmSync(dir, { recursive: true, force: true });
  }
};

/** @param {Ctx} ctx @param {number} n @returns {EventoCola[]} */
const registrar = (ctx, n) => {
  /** @type {EventoCola[]} */
  const eventos = [];
  for (let i = 0; i < n; i++) {
    eventos.push(ctx.cola.registrar({ cambios: [upsert('proveedores', 100 + i, { nombre: `Prov ${i}` })] }));
  }
  return eventos;
};

test('200 accepted confirms the pending range returned by the cloud and clears the state', async () => {
  await contexto({
    despues: async (ctx) => {
      const eventos = registrar(ctx, 3);
      let llamadas = 0;
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        llamadas++;
        const confirmado = llamadas === 1 ? eventos[1] : eventos[2];
        return { tipo: 'aceptado', estado: 200, aceptadoHasta: confirmado.seq, hash: confirmado.hash, duplicado: false };
      };
      ctx.estado.guardar({ motivo: 'limite', reintentarHasta: '2026-12-15T09:00:00.000Z' });

      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'confirmar');
      assert.equal(r.confirmados, 2);
      assert.deepEqual(r.estado, {
        pausado: false, motivo: null, reintentarHasta: null, detalle: null, desdeSeq: 3,
        actualizadoEn: '2026-12-15T10:00:00.000Z',
      });
      assert.deepEqual(ctx.cola.pendientes().map((e) => e.seq), [eventos[2].seq]);

      const segundo = await ctx.emisor.procesarUnaVez();
      assert.equal(segundo.accion, 'confirmar');
      assert.deepEqual(ctx.lotes[1].eventos.map((e) => e.seq), [eventos[2].seq]);
      assert.deepEqual(ctx.cola.pendientes(), []);
      assert.equal(ctx.emisor.estadoActual().desdeSeq, null);
    },
  });
});

test('200 duplicate true also confirms and never re-sends confirmed events twice', async () => {
  await contexto({
    despues: async (ctx) => {
      const [e1, e2] = registrar(ctx, 2);
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        return { tipo: 'aceptado', estado: 200, aceptadoHasta: e2.seq, hash: e2.hash, duplicado: true };
      };
      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'confirmar');
      assert.equal(r.duplicado, true);
      assert.equal(r.confirmados, 2);
      assert.deepEqual(ctx.lotes[0].eventos.map((e) => e.seq), [e1.seq, e2.seq]);
      assert.deepEqual(ctx.cola.pendientes(), []);
      const otra = await ctx.emisor.procesarUnaVez();
      assert.equal(otra.accion, 'sin-pendientes');
      assert.equal(ctx.lotes.length, 1);
    },
  });
});

test('a lote drops ROOT user rows and still verifies the copied-core hash on the cloud side', async () => {
  await contexto({
    despues: async (ctx) => {
      const evento = ctx.cola.registrar({
        cambios: [
          upsert('usuarios', 1, { username: 'root', nivel_acceso: 'ROOT' }),
          upsert('niveles_acceso', 1, { codigo: 'ROOT', nombre: 'Root', usuario_raiz_id: 1 }),
          upsert('usuarios', 2, { username: 'admin', nivel_acceso: 'ADMIN' }),
        ],
      });
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        return { tipo: 'aceptado', estado: 200, aceptadoHasta: evento.seq, hash: evento.hash, duplicado: false };
      };
      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'confirmar');
      const lote = ctx.lotes[0];
      assert.equal(lote.schemaVersion, ESQUEMA_VERSION);
      assert.deepEqual(lote.eventos[0].cambios.map((c) => [c.tabla, c.clave.id]), [
        ['niveles_acceso', 1], ['usuarios', 2],
      ]);
      assert.equal(verificarEslabon(lote.eventos[0], HASH_GENESIS, resumen.sha256, MODO_JCS).valido, true);
    },
  });
});

test('convergent 409 resumes from esperado.seq and re-sends the overlapping confirmed event', async () => {
  await contexto({
    despues: async (ctx) => {
      const [e1, e2, e3] = registrar(ctx, 3);
      ctx.cola.marcarConfirmados(2);
      /** @type {ResultadoLote[]} */
      const colaRespuestas = [
        { tipo: 'conflicto', estado: 409, mensaje: 'Lote fuera de secuencia', esperado: { seq: 2, hashPrevio: e1.hash } },
        { tipo: 'aceptado', estado: 200, aceptadoHasta: e3.seq, hash: e3.hash, duplicado: false },
      ];
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        return /** @type {ResultadoLote} */ (colaRespuestas.shift());
      };

      const primero = await ctx.emisor.procesarUnaVez();
      assert.equal(primero.accion, 'retomar');
      assert.deepEqual(ctx.lotes[0].eventos.map((e) => e.seq), [e3.seq]);
      assert.equal(primero.estado.pausado, false);
      assert.equal(primero.estado.desdeSeq, e2.seq);

      const segundo = await ctx.emisor.procesarUnaVez();
      assert.equal(segundo.accion, 'confirmar');
      assert.deepEqual(ctx.lotes[1].eventos.map((e) => e.seq), [e2.seq, e3.seq]);
      assert.deepEqual(ctx.cola.pendientes(), []);
    },
  });
});

/** @type {Array<{ nombre: string, prepara: (eventos: EventoCola[]) => ResultadoLote }>} */
const NO_CONVERGENTES = [
  {
    nombre: 'esperado.seq ahead of the local tail',
    prepara: (eventos) => {
      const ultimo = eventos[eventos.length - 1];
      return {
        tipo: 'conflicto', estado: 409, mensaje: 'Lote fuera de secuencia',
        esperado: { seq: ultimo.seq + 5, hashPrevio: ultimo.hash },
      };
    },
  },
  {
    nombre: 'local hash at esperado.seq - 1 differs',
    prepara: () => ({
      tipo: 'conflicto', estado: 409, mensaje: 'Cadena divergente',
      esperado: { seq: 2, hashPrevio: 'f'.repeat(64) },
    }),
  },
];

for (const caso of NO_CONVERGENTES) {
  test(`non-convergent 409 pauses the emitter and persists the divergence (${caso.nombre})`, async () => {
    await contexto({
      despues: async (ctx) => {
        const eventos = registrar(ctx, 2);
        const conflicto = caso.prepara(eventos);
        ctx.cliente.enviarLote = async (lote) => {
          ctx.lotes.push(lote);
          return conflicto;
        };
        const r = await ctx.emisor.procesarUnaVez();
        assert.equal(r.accion, 'pausar');
        assert.equal(r.estado.pausado, true);
        assert.equal(r.estado.motivo, 'divergencia');
        const detalle = /** @type {any} */ (r.estado.detalle);
        assert.deepEqual(detalle.esperado, conflicto.tipo === 'conflicto' ? conflicto.esperado : null);
        assert.equal(detalle.local.ultimoSeq, eventos[1].seq);
        assert.equal(detalle.local.loteDesdeSeq, eventos[0].seq);
        assert.equal(detalle.local.loteHastaSeq, eventos[1].seq);
        assert.equal(detalle.local.ultimoSeqConfirmado, 0);
        assert.equal(detalle.local.ultimoHash, HASH_GENESIS);

        const otra = await ctx.emisor.procesarUnaVez();
        assert.equal(otra.accion, 'pausada');
        assert.equal(ctx.lotes.length, 1);
        assert.deepEqual(ctx.cola.pendientes().map((e) => e.seq), [eventos[0].seq, eventos[1].seq]);
      },
    });
  });
}

test('paused state persists across reopening the store and emitter', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'emisor-sync-'));
  const reloj = { ahora: () => new Date('2026-12-15T10:00:00.000Z'), ahoraIso: () => '2026-12-15T10:00:00.000Z' };
  const rutaCola = path.join(dir, 'nube', 'cola.db');
  const rutaEstado = path.join(dir, 'nube', 'estado.db');
  const encadenar = crearEncadenarNube({ resumen });
  /** @type {LoteSincronizacion[]} */
  const lotes = [];
  try {
    const cola1 = crearColaNube({ ruta: rutaCola, reloj, encadenar });
    const estado1 = crearEstadoEmisor({ ruta: rutaEstado, reloj });
    const cliente1 = {
      enviarLote: async (/** @type {LoteSincronizacion} */ lote) => {
        lotes.push(lote);
        return /** @type {ResultadoLote} */ ({
          tipo: 'conflicto', estado: 409, mensaje: 'Cadena divergente',
          esperado: { seq: 1, hashPrevio: 'f'.repeat(64) },
        });
      },
      leerEstado: async () => { throw new Error('no usado'); },
      activarInstalacion: async () => { throw new Error('no usado'); },
      notificarDivergencia: async () => { throw new Error('no usado'); },
    };
    cola1.registrar({ cambios: [upsert('proveedores', 1)] });
    const emisor1 = crearEmisorNube({ cola: cola1, cliente: cliente1, estado: estado1, reloj, registro: registroSilencioso });
    const r1 = await emisor1.procesarUnaVez();
    assert.equal(r1.accion, 'pausar');
    cola1.cerrar();
    estado1.cerrar();

    const cola2 = crearColaNube({ ruta: rutaCola, reloj, encadenar });
    const estado2 = crearEstadoEmisor({ ruta: rutaEstado, reloj });
    try {
      const cliente2 = {
        enviarLote: async (/** @type {LoteSincronizacion} */ lote) => { lotes.push(lote); throw new Error('no debe enviar'); },
        leerEstado: async () => { throw new Error('no usado'); },
        activarInstalacion: async () => { throw new Error('no usado'); },
        notificarDivergencia: async () => { throw new Error('no usado'); },
      };
      const emisor2 = crearEmisorNube({ cola: cola2, cliente: cliente2, estado: estado2, reloj, registro: registroSilencioso });
      const r2 = await emisor2.procesarUnaVez();
      assert.equal(r2.accion, 'pausada');
      assert.equal(r2.estado.pausado, true);
      assert.equal(r2.estado.motivo, 'divergencia');
      assert.equal(lotes.length, 1);
    } finally {
      cola2.cerrar();
      estado2.cerrar();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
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
  test(`${respuesta.estado} retries the same lote without pausing`, async () => {
    await contexto({
      despues: async (ctx) => {
        const [evento] = registrar(ctx, 1);
        let llamada = 0;
        ctx.cliente.enviarLote = async (lote) => {
          ctx.lotes.push(lote);
          llamada++;
          return llamada === 1
            ? respuesta
            : { tipo: 'aceptado', estado: 200, aceptadoHasta: evento.seq, hash: evento.hash, duplicado: false };
        };
        const r = await ctx.emisor.procesarUnaVez();
        assert.equal(r.accion, 'reintentar');
        assert.equal(r.estado.pausado, false);
        assert.equal(r.estado.motivo, respuesta.tipo);
        assert.equal(r.estado.reintentarHasta, null);

        const segundo = await ctx.emisor.procesarUnaVez();
        assert.equal(segundo.accion, 'confirmar');
        assert.deepEqual(ctx.lotes[0], ctx.lotes[1]);
        assert.deepEqual(ctx.cola.pendientes(), []);
      },
    });
  });
}

test('429 retries respecting Retry-After seconds before resending the same lote', async () => {
  await contexto({
    despues: async (ctx) => {
      const [evento] = registrar(ctx, 1);
      let llamada = 0;
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        llamada++;
        return llamada === 1
          ? { tipo: 'limite', estado: 429, mensaje: 'espera', retryAfterSeg: 30 }
          : { tipo: 'aceptado', estado: 200, aceptadoHasta: evento.seq, hash: evento.hash, duplicado: false };
      };
      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'reintentar');
      assert.equal(r.estado.reintentarHasta, '2026-12-15T10:00:30.000Z');

      ctx.avanzar(29_000);
      const espera = await ctx.emisor.procesarUnaVez();
      assert.equal(espera.accion, 'esperando');
      assert.equal(ctx.lotes.length, 1);

      ctx.avanzar(1_000);
      const segundo = await ctx.emisor.procesarUnaVez();
      assert.equal(segundo.accion, 'confirmar');
      assert.deepEqual(ctx.lotes[0], ctx.lotes[1]);
    },
  });
});

test('429 without Retry-After retries on the next attempt', async () => {
  await contexto({
    despues: async (ctx) => {
      registrar(ctx, 1);
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        return { tipo: 'limite', estado: 429, mensaje: 'espera', retryAfterSeg: null };
      };
      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'reintentar');
      assert.equal(r.estado.reintentarHasta, null);
      const segunda = await ctx.emisor.procesarUnaVez();
      assert.equal(segunda.accion, 'reintentar');
      assert.equal(ctx.lotes.length, 2);
    },
  });
});

test('a rejected transport call retries without throwing or pausing', async () => {
  await contexto({
    despues: async (ctx) => {
      registrar(ctx, 1);
      ctx.cliente.enviarLote = async (lote) => {
        ctx.lotes.push(lote);
        const error = /** @type {Error & { codigo: string }} */ (new Error('No se pudo contactar con la nube'));
        error.codigo = 'NUBE_RED';
        throw error;
      };
      const r = await ctx.emisor.procesarUnaVez();
      assert.equal(r.accion, 'reintentar');
      assert.equal(r.estado.pausado, false);
      assert.equal(r.estado.motivo, 'NUBE_RED');
    },
  });
});
