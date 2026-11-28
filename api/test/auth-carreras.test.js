// @ts-check
// C06 + D15: races around bcrypt in the auth use cases, over a real in-memory database (users and
// persistent attempts) with a fake hasher whose awaits let an "admin" act in the middle.
// C06: a block, level change or password reset made while bcrypt runs is never undone and never
// lets a blocked user in. D15: parallel attempts for one username behave as if sequential.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as esperar } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { crearIntentosLogin } from '../src/plataforma/seguridad/intentos-login.js';
import { crearRepositorioUsuarios } from '../src/modulos/usuarios/repositorio.js';
import { crearCasosAuth } from '../src/modulos/auth/casos-de-uso.js';
import { crearColaPorClave } from '../src/nucleo/cola-por-clave.js';

/** @typedef {import('../src/modulos/usuarios/dominio.js').Usuario} Usuario */
/** @typedef {import('../src/modulos/auth/casos-de-uso.js').Solicitante} Solicitante */

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const T0 = Date.parse('2026-11-26T15:00:00Z');
const CLAVE = 'ClaveSegura2026';
const CREDENCIALES = 'Credenciales inválidas';
const DEMASIADOS = 'Demasiados intentos fallidos. Espere unos minutos';
const BLOQUEO = { activo: false, fechaBloqueo: '2026-11-26T09:59:00', motivoBloqueo: 'Bloqueado por el administrador' };

/** Frozen clock: the progressive delay never elapses during a test. */
const reloj = {
  ahora: () => new Date(T0),
  ahoraIso: () => new Date(T0).toISOString(),
  ahoraLocalIso: () => '2026-11-26T10:00:00',
  hoyLocal: () => '2026-11-26',
};

/** @param {Partial<Solicitante>} [extra] @returns {Solicitante} */
const solicitante = (extra = {}) => ({
  usuarioId: null, username: null, nivel: null, sesionId: null, ip: '10.0.0.1',
  auditoria: {
    actor: { usuarioId: null, username: null, nivel: null, sesionId: null },
    origen: { ip: '10.0.0.1', requestId: 'test', ruta: 'test' },
  },
  ...extra,
});

const ANA = solicitante({ usuarioId: 3, username: 'ana', nivel: 'USUARIO', sesionId: 9 });
const ADMIN = solicitante({ usuarioId: 2, username: 'admin', nivel: 'ADMIN', sesionId: 5 });

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec(`
    INSERT INTO usuarios (id, username, password_hash, nombre, nivel_acceso, activo, fecha_creacion) VALUES
      (1, 'root', 'h:${CLAVE}', 'Root', 'ROOT', 1, '2026-01-01T00:00:00'),
      (2, 'admin', 'h:${CLAVE}', 'Admin', 'ADMIN', 1, '2026-01-01T00:00:00'),
      (3, 'ana', 'h:${CLAVE}', 'Ana', 'USUARIO', 1, '2026-01-01T00:00:00'),
      (4, 'luis', '$2a$10$${CLAVE}', 'Luis', 'USUARIO', 1, '2026-01-01T00:00:00');
    UPDATE niveles_acceso SET usuario_raiz_id = 1 WHERE codigo = 'ROOT';
  `);
  const bd = drizzle({ client: sqlite, schema: esquema });
  const usuarios = crearRepositorioUsuarios(bd);

  // Fake bcrypt: "h:<text>" is a cost-12 hash, "$2a$10$<text>" a legacy one. Every call waits,
  // runs `alComparar`/`alHashear` (an admin acting meanwhile), waits again and answers.
  const espia = {
    enCurso: 0,
    maximo: 0,
    comparaciones: 0,
    /** @type {(() => void) | null} */
    alComparar: null,
    /** @type {(() => void) | null} */
    alHashear: null,
  };
  /**
   * @template T
   * @param {() => T} respuesta
   * @param {(() => void) | null} enMedio
   * @returns {Promise<T>}
   */
  const lento = async (respuesta, enMedio) => {
    espia.enCurso += 1;
    espia.maximo = Math.max(espia.maximo, espia.enCurso);
    try {
      await esperar(5);
      enMedio?.();
      await esperar(5);
      return respuesta();
    } finally {
      espia.enCurso -= 1;
    }
  };
  const hasher = {
    hash: (/** @type {string} */ t) => lento(() => `h:${t}`, espia.alHashear),
    comparar: (/** @type {string} */ t, /** @type {string} */ h) => {
      espia.comparaciones += 1;
      return lento(() => h === `h:${t}` || h === `$2a$10$${t}`, espia.alComparar);
    },
    necesitaRehash: (/** @type {string} */ h) => h.startsWith('$2a$10$'),
  };

  /** @type {{ usuarioId: number, nivel: string }[]} */
  const creadas = [];
  /** @type {number[]} */
  const revocadas = [];
  const sesiones = {
    crear: (/** @type {{ id: number, username: string, nivel: string }} */ u) => {
      creadas.push({ usuarioId: u.id, nivel: u.nivel });
      const n = creadas.length;
      return {
        sesion: { id: n, usuarioId: u.id, username: u.username, nivel: u.nivel, accessVence: '', fechaCreacion: '', fechaFin: '', bloqueada: false },
        access: `a${n}`, refresh: `r${n}`, sse: `s${n}`,
      };
    },
    porRefresh: () => ({ sesion: null, reutilizado: false, sesionReutilizadaId: null }),
    rotar: () => { throw new Error('not used'); },
    terminar: () => {},
    bloquear: () => {},
    bloquearPorUsuario: (/** @type {number} */ id) => { revocadas.push(id); },
    bloquearOtras: (/** @type {number} */ id) => { revocadas.push(id); },
  };

  const casos = crearCasosAuth({
    usuarios,
    sesiones,
    intentos: crearIntentosLogin({ bd, reloj }),
    hasher,
    secreto: { valida: async (s) => s === 'secreto-de-recuperacion-de-prueba' },
    hashFicticio: async () => 'h:ficticio',
    ahora: reloj.ahora,
    ahoraLocal: reloj.ahoraLocalIso,
    transaccion: (fn) => sqlite.transaction(fn)(),
    auditor: { registrar: () => {} },
    passwordMin: 8,
  });

  /** @param {number} id */
  const leer = (id) => /** @type {Usuario} */ (usuarios.porId(id));
  /** Simulates an admin writing the whole row, as the usuarios use cases do. @param {number} id @param {Partial<Usuario>} cambio */
  const admin = (id, cambio) => { usuarios.actualizar({ ...leer(id), ...cambio }); };
  /** Failed attempts stored for a username. @param {string} clave */
  const fallos = (clave) => /** @type {{ n: number }} */ (
    sqlite.prepare("SELECT COUNT(*) AS n FROM intentos_login WHERE tipo = 'usuario' AND clave = ?").get(clave)
  ).n;

  return { casos, espia, creadas, revocadas, leer, admin, fallos };
};

/** @param {PromiseSettledResult<unknown>[]} resultados */
const mensajes = (resultados) => resultados.map((r) => (r.status === 'rejected' ? r.reason?.mensaje : 'ok'));

// ---- C06 ----

test('C06: a block made while bcrypt compares is kept and no session is created', async () => {
  const { casos, espia, creadas, leer, admin, fallos } = preparar();
  espia.alComparar = () => admin(3, BLOQUEO);
  await assert.rejects(casos.login({ username: ' Ana ', password: CLAVE }, solicitante()), { mensaje: CREDENCIALES, tipo: 'invalido' });
  const ana = leer(3);
  assert.equal(ana.activo, false);
  assert.equal(ana.motivoBloqueo, BLOQUEO.motivoBloqueo);
  assert.equal(ana.ultimoAcceso, null);
  assert.equal(creadas.length, 0);
  assert.equal(fallos('ana'), 1, 'counted as a failed attempt, like any blocked account');
});

test('C06: a level change made during the rehash is kept; the session takes the current level', async () => {
  const { casos, espia, creadas, leer, admin } = preparar();
  espia.alHashear = () => admin(4, { nivel: 'LECTOR' });
  const r = await casos.login({ username: 'luis', password: CLAVE }, solicitante());
  const luis = leer(4);
  assert.equal(luis.nivel, 'LECTOR');
  assert.equal(luis.activo, true);
  assert.equal(luis.passwordHash, `h:${CLAVE}`, 'rehashed to cost 12');
  assert.equal(luis.ultimoAcceso, '2026-11-26T10:00:00');
  assert.equal(r.usuario.nivel, 'LECTOR');
  assert.deepEqual(creadas, [{ usuarioId: 4, nivel: 'LECTOR' }]);
});

test('C06: a password reset made while bcrypt compares rejects the login and keeps the new hash', async () => {
  const { casos, espia, creadas, leer, admin } = preparar();
  espia.alComparar = () => admin(3, { passwordHash: 'h:OtraClave2026' });
  await assert.rejects(casos.login({ username: 'ana', password: CLAVE }, solicitante()), { mensaje: CREDENCIALES });
  assert.equal(leer(3).passwordHash, 'h:OtraClave2026');
  assert.equal(creadas.length, 0);
});

test('C06: an own password change keeps a level change and a block made while bcrypt hashes', async () => {
  const { casos, espia, revocadas, leer, admin } = preparar();
  espia.alHashear = () => admin(3, { nivel: 'LECTOR', ...BLOQUEO });
  await casos.cambiarContrasena({ actual: CLAVE, nueva: 'NuevaClave2026' }, ANA);
  const ana = leer(3);
  assert.equal(ana.passwordHash, 'h:NuevaClave2026');
  assert.equal(ana.nivel, 'LECTOR');
  assert.equal(ana.activo, false);
  assert.equal(ana.motivoBloqueo, BLOQUEO.motivoBloqueo);
  assert.deepEqual(revocadas, [3]);
});

test('C06: an own password change fails when the password was reset while bcrypt compared', async () => {
  const { casos, espia, revocadas, leer, admin } = preparar();
  espia.alComparar = () => admin(3, { passwordHash: 'h:OtraClave2026' });
  await assert.rejects(casos.cambiarContrasena({ actual: CLAVE, nueva: 'NuevaClave2026' }, ANA),
    { mensaje: 'La contraseña actual no es correcta', tipo: 'invalido' });
  assert.equal(leer(3).passwordHash, 'h:OtraClave2026');
  assert.deepEqual(revocadas, []);
});

test('C06: an admin reset re-checks the target inside the transaction and keeps a block', async () => {
  const { casos, espia, revocadas, leer, admin } = preparar();
  // Promoted to SUPERVISOR while bcrypt hashed: ADMIN may no longer reset it.
  espia.alHashear = () => admin(3, { nivel: 'SUPERVISOR' });
  await assert.rejects(casos.cambiarContrasenaTercero({ usuarioId: 3, contrasena: 'NuevaClave2026' }, ADMIN),
    { mensaje: 'Solo es posible cambiar la contraseña de usuarios USUARIO o LECTOR', tipo: 'invalido' });
  assert.equal(leer(3).passwordHash, `h:${CLAVE}`);
  assert.equal(leer(3).nivel, 'SUPERVISOR');
  assert.deepEqual(revocadas, []);

  // Blocked while bcrypt hashed: the reset applies and the block stays.
  admin(3, { nivel: 'USUARIO' });
  espia.alHashear = () => admin(3, BLOQUEO);
  await casos.cambiarContrasenaTercero({ usuarioId: 3, contrasena: 'NuevaClave2026' }, ADMIN);
  assert.equal(leer(3).passwordHash, 'h:NuevaClave2026');
  assert.equal(leer(3).activo, false);
  assert.deepEqual(revocadas, [3]);
});

// ---- D15 ----

test('D15: parallel wrong-password logins of one user run one by one and the delay applies as if sequential', async () => {
  const { casos, espia, fallos } = preparar();
  const resultados = await Promise.allSettled(
    Array.from({ length: 6 }, () => casos.login({ username: 'ana', password: 'Incorrecta2026' }, solicitante())),
  );
  assert.deepEqual(mensajes(resultados), [CREDENCIALES, CREDENCIALES, CREDENCIALES, DEMASIADOS, DEMASIADOS, DEMASIADOS]);
  assert.equal(espia.comparaciones, 3, 'bcrypt only ran for the attempts the counter allowed');
  assert.equal(espia.maximo, 1, 'never two comparisons at once');
  assert.equal(fallos('ana'), 3);
});

test('D15: the unknown-user path (dummy hash) is serialized too', async () => {
  const { casos, espia, fallos } = preparar();
  const resultados = await Promise.allSettled(
    Array.from({ length: 5 }, () => casos.login({ username: 'nadie', password: 'Incorrecta2026' }, solicitante())),
  );
  assert.deepEqual(mensajes(resultados), [CREDENCIALES, CREDENCIALES, CREDENCIALES, DEMASIADOS, DEMASIADOS]);
  assert.equal(espia.comparaciones, 3);
  assert.equal(espia.maximo, 1);
  assert.equal(fallos('nadie'), 3);
});

test('D15: different usernames do not wait for each other; a right password still logs in', async () => {
  const { casos, espia, creadas } = preparar();
  const resultados = await Promise.allSettled([
    casos.login({ username: 'ana', password: 'Incorrecta2026' }, solicitante()),
    casos.login({ username: 'admin', password: CLAVE }, solicitante()),
  ]);
  assert.deepEqual(mensajes(resultados), [CREDENCIALES, 'ok']);
  assert.equal(espia.maximo, 2);
  assert.deepEqual(creadas, [{ usuarioId: 2, nivel: 'ADMIN' }]);
});

test('D15: crearColaPorClave keeps order per key, survives rejections and forgets drained keys', async () => {
  const cola = crearColaPorClave();
  /** @type {string[]} */
  const orden = [];
  /** @param {string} id @param {number} ms @param {boolean} [falla] */
  const tarea = (id, ms, falla = false) => async () => {
    orden.push(`inicio ${id}`);
    await esperar(ms);
    orden.push(`fin ${id}`);
    if (falla) throw new Error(id);
    return id;
  };
  const r = await Promise.allSettled([
    cola.ejecutar('a', tarea('a1', 15, true)),
    cola.ejecutar('a', tarea('a2', 1)),
    cola.ejecutar('b', tarea('b1', 5)),
  ]);
  assert.deepEqual(r.map((x) => x.status), ['rejected', 'fulfilled', 'fulfilled']);
  assert.deepEqual(orden.filter((x) => !x.endsWith('b1')), ['inicio a1', 'fin a1', 'inicio a2', 'fin a2']);
  assert.ok(orden.indexOf('inicio b1') < orden.indexOf('fin a1'), 'another key does not wait');
  await esperar(0);
  assert.equal(cola.activas(), 0, 'no entry is left once the chains drain');
});
