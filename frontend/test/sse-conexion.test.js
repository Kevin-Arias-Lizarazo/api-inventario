// Live-update stream (src/sse-conexion.js) against a fake EventSource and fake timers: the API
// closes the stream when the session ends and answers 401 without a valid sse_token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearConexionSse, ESPERAS_MS, URL_SUSCRIPCION } from '../src/sse-conexion.js';

const CONECTANDO = 0;
const ABIERTA = 1;
const CERRADA = 2;

const preparar = () => {
  const fuentes = [];
  const timers = [];
  const mensajes = [];
  let reconexiones = 0;
  const conexion = crearConexionSse({
    crearFuente: (url) => {
      const f = { url, readyState: CONECTANDO, onopen: null, onmessage: null, onerror: null, cerrada: false };
      f.close = () => { f.cerrada = true; f.readyState = CERRADA; };
      fuentes.push(f);
      return f;
    },
    programar: (fn, ms) => {
      const t = { fn, ms, cancelado: false };
      timers.push(t);
      return t;
    },
    cancelar: (t) => { t.cancelado = true; },
    alMensaje: (ev) => mensajes.push(ev.data),
    alReconectar: () => { reconexiones++; },
  });
  const ultima = () => fuentes[fuentes.length - 1];
  const abrir = (f = ultima()) => { f.readyState = ABIERTA; f.onopen?.(); };
  /** The API refused the stream (401/429/5xx): EventSource gives up with readyState CLOSED. */
  const rechazar = (f = ultima()) => { f.readyState = CERRADA; f.onerror?.(); };
  /** Network blip or server ended the stream: EventSource is retrying on its own. */
  const cortar = (f = ultima()) => { f.readyState = CONECTANDO; f.onerror?.(); };
  const pendientes = () => timers.filter((t) => !t.cancelado && !t.disparado);
  const disparar = () => {
    const t = pendientes()[0];
    t.disparado = true;
    t.fn();
    return t.ms;
  };
  return { conexion, fuentes, timers, mensajes, ultima, abrir, rechazar, cortar, pendientes, disparar, reconexiones: () => reconexiones };
};

test('opens the subscription once and forwards messages', () => {
  const p = preparar();
  p.conexion.iniciar();
  p.conexion.iniciar();
  assert.equal(p.fuentes.length, 1);
  assert.equal(p.ultima().url, URL_SUSCRIPCION);
  p.abrir();
  p.ultima().onmessage({ data: '{"recurso":"proveedores"}' });
  assert.deepEqual(p.mensajes, ['{"recurso":"proveedores"}']);
  assert.equal(p.reconexiones(), 0, 'the first connection is not a reconnection');
});

test('a dropped connection is left to the browser (no extra stream, no timer)', () => {
  const p = preparar();
  p.conexion.iniciar();
  p.abrir();
  p.cortar();
  assert.equal(p.fuentes.length, 1);
  assert.equal(p.pendientes().length, 0);
  assert.equal(p.ultima().cerrada, false);
});

test('a refused stream (401) is retried with a growing, capped wait: never a tight loop', () => {
  const p = preparar();
  p.conexion.iniciar();
  const esperas = [];
  for (let i = 0; i < ESPERAS_MS.length + 2; i++) {
    p.rechazar();
    assert.equal(p.pendientes().length, 1, 'exactly one retry scheduled');
    esperas.push(p.disparar());
  }
  assert.deepEqual(esperas, [...ESPERAS_MS, ESPERAS_MS.at(-1), ESPERAS_MS.at(-1)]);
  assert.ok(p.fuentes.slice(0, -1).every((f) => f.cerrada), 'refused streams are closed');
});

test('a successful reconnection resets the wait and asks the page to reload', () => {
  const p = preparar();
  p.conexion.iniciar();
  p.abrir();
  p.rechazar();
  p.disparar();
  p.rechazar();
  p.disparar();
  p.abrir();
  assert.equal(p.reconexiones(), 1);
  p.rechazar();
  assert.equal(p.pendientes()[0].ms, ESPERAS_MS[0]);
});

test('session renewed (fresh sse_token): reconnects at once instead of waiting', () => {
  const p = preparar();
  p.conexion.iniciar();
  p.abrir();
  p.rechazar();
  const espera = p.pendientes()[0];
  p.conexion.reanudar();
  assert.equal(espera.cancelado, true);
  assert.equal(p.fuentes.length, 2);
  // A renewal while the stream is healthy changes nothing.
  p.abrir();
  p.conexion.reanudar();
  assert.equal(p.fuentes.length, 2);
});

test('logout or expiry stops everything: no stream, no pending retry, renewals ignored', () => {
  const p = preparar();
  p.conexion.iniciar();
  p.rechazar();
  const espera = p.pendientes()[0];
  p.conexion.detener();
  assert.equal(espera.cancelado, true);
  p.conexion.reanudar();
  assert.equal(p.fuentes.length, 1);
  // A late error from the closed stream does not schedule anything.
  p.rechazar(p.fuentes[0]);
  assert.equal(p.pendientes().length, 0);
  assert.deepEqual(p.conexion.estado(), { activa: false, abierta: false, esperando: false, intento: 1 });
});

test('the stream never decides a logout: errors only schedule retries', () => {
  const p = preparar();
  const despachados = [];
  globalThis.window = { dispatchEvent: (e) => despachados.push(e) };
  try {
    p.conexion.iniciar();
    for (let i = 0; i < 3; i++) {
      p.rechazar();
      p.disparar();
    }
    assert.equal(despachados.length, 0);
  } finally {
    delete globalThis.window;
  }
});
