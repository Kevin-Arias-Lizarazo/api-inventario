// @ts-check
// Failed logins: persistent IP block + user delay, and an audit trail that an anonymous client
// cannot grow per request once it is blocked (the trail is append-only and permanent).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '../src/plataforma/auditoria/bitacora.js';
import { crearIntentosLogin } from '../src/plataforma/seguridad/intentos-login.js';
import { crearCasosAuth } from '../src/modulos/auth/casos-de-uso.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const DEMASIADOS = /Demasiados intentos/;

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  const bd = drizzle({ client: sqlite, schema: esquema });
  let ms = Date.parse('2026-11-20T12:00:00Z');
  /** @type {import('../src/dependencias/contratos.js').Reloj} */
  const reloj = /** @type {any} */ ({
    ahora: () => new Date(ms),
    ahoraIso: () => new Date(ms).toISOString(),
    ahoraLocalIso: () => new Date(ms).toISOString().slice(0, 19),
    hoyLocal: () => new Date(ms).toISOString().slice(0, 10),
  });
  const bitacora = crearBitacora({ bd, resumen: crearResumenNode(), reloj, aleatorio: crearAleatorioNode() });
  const transaccion = (/** @type {() => any} */ fn) => sqlite.transaction(fn)();
  const admin = {
    id: 2, username: 'admin', passwordHash: 'hash-admin', nombre: 'Admin', nivel: 'ADMIN', activo: true,
    fechaCreacion: null, ultimoAcceso: null, fechaBloqueo: null, motivoBloqueo: null,
  };
  const casos = crearCasosAuth({
    usuarios: /** @type {any} */ ({
      porUsername: (/** @type {string} */ u) => (u === 'admin' ? admin : null),
      porId: (/** @type {number} */ id) => (id === admin.id ? admin : null),
      actualizarCredenciales: (/** @type {number} */ id, /** @type {any} */ cambios) => (id === admin.id ? { ...admin, ...cambios } : null),
      usuarioRaizId: () => 1,
      primeroConNivel: () => null,
    }),
    sesiones: /** @type {any} */ ({ crear: () => ({ sesion: { id: 1 }, access: 'a', refresh: 'r', sse: 's' }) }),
    intentos: crearIntentosLogin({ bd, reloj }),
    hasher: {
      hash: async (t) => `h:${t}`,
      comparar: async (t, h) => h === 'hash-admin' && t === 'correcta',
      necesitaRehash: () => false,
    },
    secreto: { valida: async () => false },
    hashFicticio: async () => 'ficticio',
    ahora: reloj.ahora,
    ahoraLocal: reloj.ahoraLocalIso,
    transaccion,
    auditor: { registrar: bitacora.registrar },
    passwordMin: 8,
  });
  const fallidos = () => /** @type {number} */ (sqlite.prepare("SELECT count(*) FROM auditoria WHERE accion = 'auth.login_fallido'").pluck().get());
  return {
    casos, bitacora, fallidos,
    avanzar: (/** @type {number} */ d) => { ms += d; },
    /** @param {string} ip */
    sol: (ip) => ({
      usuarioId: null, username: null, nivel: null, sesionId: null, ip,
      auditoria: { ...CONTEXTO_SISTEMA, origen: { ip, requestId: 'r', ruta: 'POST /api/auth/login' } },
    }),
  };
};

/** @param {ReturnType<typeof preparar>} p @param {string} usuario @param {string} ip */
const intentar = (p, usuario, ip) => p.casos.login({ username: usuario, password: 'incorrecta' }, /** @type {any} */ (p.sol(ip)));

test('login: requests rejected while blocked are audited once per IP and window', async () => {
  const p = preparar();
  // 30 failures with different unknown users from one IP: every one is audited, then the IP is blocked.
  for (let i = 0; i < 30; i++) await assert.rejects(intentar(p, `nadie${i}`, '203.0.113.9'), /Credenciales inválidas/);
  assert.equal(p.fallidos(), 30);

  for (let i = 0; i < 200; i++) await assert.rejects(intentar(p, `x${i}`, '203.0.113.9'), DEMASIADOS);
  assert.equal(p.fallidos(), 31, '200 blocked requests add a single audit event');

  // Another blocked IP gets its own single event.
  for (let i = 0; i < 30; i++) await assert.rejects(intentar(p, `otro${i}`, '198.51.100.7'), /Credenciales inválidas/);
  for (let i = 0; i < 50; i++) await assert.rejects(intentar(p, 'y', '198.51.100.7'), DEMASIADOS);
  assert.equal(p.fallidos(), 30 + 1 + 30 + 1);

  // After the window the block ends; a new block is audited again.
  p.avanzar(16 * 60 * 1000);
  for (let i = 0; i < 30; i++) await assert.rejects(intentar(p, `z${i}`, '203.0.113.9'), /Credenciales inválidas/);
  await assert.rejects(intentar(p, 'z', '203.0.113.9'), DEMASIADOS);
  await assert.rejects(intentar(p, 'z', '203.0.113.9'), DEMASIADOS);
  assert.equal(p.fallidos(), 62 + 30 + 1);
  assert.equal(p.bitacora.verificar().valida, true);
});

test('login: the per-user delay still rejects and the correct password works after it', async () => {
  const p = preparar();
  for (let i = 0; i < 3; i++) await assert.rejects(intentar(p, 'admin', `192.0.2.${i}`), /Credenciales inválidas/);
  // 4th attempt right away (other IP) is delayed, audited once for that IP.
  await assert.rejects(intentar(p, 'admin', '192.0.2.50'), DEMASIADOS);
  await assert.rejects(intentar(p, 'admin', '192.0.2.50'), DEMASIADOS);
  assert.equal(p.fallidos(), 4);
  p.avanzar(1500);
  const r = await p.casos.login({ username: 'admin', password: 'correcta' }, /** @type {any} */ (p.sol('192.0.2.50')));
  assert.equal(r.usuario.username, 'admin');
});

test('S4 × D15: a burst of concurrent blocked logins from one IP is still audited once', async () => {
  const p = preparar();
  // Fill the IP window with genuine failures (each audited), then block it.
  for (let i = 0; i < 30; i++) await assert.rejects(intentar(p, `pre${i}`, '203.0.113.20'), /Credenciales inválidas/);
  assert.equal(p.fallidos(), 30);

  // The D15 queue serializes per username, so 200 different usernames from the same blocked IP
  // run concurrently. The blocked path must still be audited once for the whole IP/window,
  // never once per request (C06: the audit guard runs synchronously, before any await).
  await Promise.allSettled(
    Array.from({ length: 200 }, (_, i) => intentar(p, `c${i}`, '203.0.113.20')),
  );
  assert.equal(p.fallidos(), 31, '200 concurrent blocked requests add a single audit event');
  assert.equal(p.bitacora.verificar().valida, true);
});
