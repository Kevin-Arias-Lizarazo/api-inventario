// @ts-check
// C2 SSE channel: a stream lives only as long as its session. Logout, block, password change,
// restore or expiry close it, so a revoked user stops receiving change notifications.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { crearCambios, registrarRutasCambios } from '../src/plataforma/cambios/sse.js';
import { crearTransaccion } from '../src/plataforma/db/transaccion.js';
import { iniciarAppPrueba } from './apoyo/app-prueba.js';

/** @type {import('../src/dependencias/contratos.js').Registro} */
const registro = /** @type {any} */ ({ debug() {}, info() {}, warn() {}, error() {} });

/** @param {number} id */
const sesion = (id) => ({
  id, usuarioId: id, username: `u${id}`, nivel: 'USUARIO',
  accessVence: '', fechaCreacion: '', fechaFin: '', bloqueada: false,
});

/**
 * Opens an SSE stream and exposes everything received so far.
 * @param {string} url @param {string} token
 */
const abrir = async (url, token) => {
  const r = await fetch(`${url}/api/cambios/suscripcion`, { headers: { cookie: `sse_token=${token}` } });
  const estado = { texto: '', cerrado: false };
  if (r.body) {
    const lector = r.body.getReader();
    const decod = new TextDecoder();
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await lector.read();
          if (done) break;
          estado.texto += decod.decode(value);
        }
      } catch {
        // connection reset counts as closed
      }
      estado.cerrado = true;
    })();
  }
  return { status: r.status, estado };
};

/** @param {() => boolean} cond */
const esperar = async (cond, ms = 2000) => {
  const fin = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fin) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
  return true;
};

/** @param {{ latidoMs?: number }} [o] */
const preparar = async ({ latidoMs } = {}) => {
  const vigentes = new Set([1, 2]);
  const cambios = crearCambios({ registro, sesionVigente: (id) => vigentes.has(id), latidoMs });
  const tokens = /** @type {Record<string, number>} */ ({ t1: 1, t2: 2 });
  const sesiones = /** @type {any} */ ({
    porSse: (/** @type {string} */ t) => (tokens[t] && vigentes.has(tokens[t]) ? sesion(tokens[t]) : null),
  });
  const app = await iniciarAppPrueba({ registrar: (ruta) => registrarRutasCambios(ruta, cambios, sesiones) });
  return {
    app, cambios, vigentes,
    async cerrar() {
      cambios.cerrar();
      await app.cerrar();
    },
  };
};

test('sse: no valid sse_token -> 401', async () => {
  const p = await preparar();
  try {
    assert.equal((await abrir(p.app.url, 'falso')).status, 401);
  } finally {
    await p.cerrar();
  }
});

test('sse: a revoked session gets no further events and its stream is closed', async () => {
  const p = await preparar();
  try {
    const a = await abrir(p.app.url, 't1');
    const b = await abrir(p.app.url, 't2');
    assert.equal(a.status, 200);
    assert.ok(await esperar(() => a.estado.texto.includes('conexion') && b.estado.texto.includes('conexion')));

    p.cambios.publicar('proveedores');
    assert.ok(await esperar(() => a.estado.texto.includes('proveedores')));

    p.vigentes.delete(1); // logout / block / password change of user 1
    p.cambios.publicar('compras');
    assert.ok(await esperar(() => b.estado.texto.includes('compras')), 'other sessions keep receiving');
    assert.ok(await esperar(() => a.estado.cerrado), 'revoked stream is closed');
    assert.ok(!a.estado.texto.includes('compras'), 'revoked stream never sees the new event');
    assert.equal(b.estado.cerrado, false);
  } finally {
    await p.cerrar();
  }
});

test('sse: the heartbeat closes a revoked stream even when nothing is published', async () => {
  const p = await preparar({ latidoMs: 30 });
  try {
    const a = await abrir(p.app.url, 't1');
    assert.ok(await esperar(() => a.estado.texto.includes('conexion')));
    p.vigentes.delete(1);
    assert.ok(await esperar(() => a.estado.cerrado));
  } finally {
    await p.cerrar();
  }
});

test('C16 × S3: a committed transaction reaches the stream once per resource; a rollback never does', async () => {
  const p = await preparar();
  const sqlite = new Database(':memory:');
  try {
    const a = await abrir(p.app.url, 't1');
    assert.equal(a.status, 200);
    assert.ok(await esperar(() => a.estado.texto.includes('conexion')));

    // The transactional notifier (C16) feeds the real SSE channel (S3): modules never publish
    // directly, so the stream must only see what an outermost commit actually produced.
    const { transaccion, notificador } = crearTransaccion({ sqlite, publicar: p.cambios.publicar });

    // A rolled-back operation never tells clients about changes that did not happen.
    assert.throws(() => transaccion(() => {
      notificador.publicar('materiales');
      throw new Error('falla');
    }), /falla/);
    await esperar(() => false, 200);
    assert.ok(!a.estado.texto.includes('materiales'), 'a rolled-back transaction publishes nothing');

    // After the outermost commit each resource is published exactly once, not once per call.
    transaccion(() => {
      notificador.publicar('compras');
      notificador.publicar('materiales');
      notificador.publicar('compras');
    });
    assert.ok(await esperar(() => a.estado.texto.includes('compras') && a.estado.texto.includes('materiales')));
    assert.equal((a.estado.texto.match(/compras/g) ?? []).length, 1, 'compras published once');
    assert.equal((a.estado.texto.match(/materiales/g) ?? []).length, 1, 'materiales published once');
  } finally {
    sqlite.close();
    await p.cerrar();
  }
});
