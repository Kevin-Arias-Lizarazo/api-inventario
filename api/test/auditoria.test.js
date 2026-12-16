// @ts-check
// Audit trail: hash chain, append-only triggers and tamper detection (acceptance criterion).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '../src/plataforma/auditoria/bitacora.js';
import { jsonCanonico } from '../src/nucleo/diff.js';
import { verificarCadena as verificarCadenaNucleo, MODO_AUDITORIA_LEGADO } from '../src/modulos/sincronizacion-nube/nucleo/cadena.js';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');
const VECTORES = new URL('./emisor-sync/vectores/vectores.json', import.meta.url);
const GENESIS = '0'.repeat(64);

const preparar = () => {
  const sqlite = new Database(':memory:');
  const reloj = crearRelojSistema('America/Bogota');
  migrar(sqlite, DIR, reloj);
  const bd = drizzle({ client: sqlite, schema: esquema });
  const bitacora = crearBitacora({ bd, resumen: crearResumenNode(), reloj, aleatorio: crearAleatorioNode() });
  const transaccion = (/** @type {() => any} */ fn) => sqlite.transaction(fn)();
  return { sqlite, bitacora, transaccion };
};

test('events form a verifiable hash chain', () => {
  const { bitacora, transaccion } = preparar();
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.crear', entidad: { tipo: 'proveedores', id: 1 }, despues: { nombre: 'A', fecha: new Date(0) } }));
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.editar', entidad: { tipo: 'proveedores', id: 1 }, antes: { nombre: 'A' }, despues: { nombre: 'B', passwordHash: 'h' } }));
  const v = bitacora.verificar();
  assert.equal(v.valida, true);
  assert.equal(v.total, 2);
  const e2 = /** @type {any} */ (bitacora.porSeq(2));
  assert.equal(e2.hashPrevio, /** @type {any} */ (bitacora.porSeq(1)).hash);
  assert.ok(e2.cambios.some((/** @type {any} */ c) => c.path === '/passwordHash' && c.despues === '[REDACTADO]'));
});

/** @param {string} texto */
const sha256Hex = (texto) => createHash('sha256').update(texto, 'utf8').digest('hex');

/**
 * Stores an event as the `auditoria` table stores it, without going through bitacora.registrar.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {any} e stored event (with `hashPrevio` and `hash`)
 */
const insertarEvento = (sqlite, e) => {
  sqlite.prepare(`INSERT INTO auditoria (
    seq, id, fecha, actor_usuario_id, actor_username, actor_nivel, actor_sesion_id,
    origen_ip, origen_request_id, origen_ruta, accion, entidad_tipo, entidad_id,
    cambios, motivo, resultado, hash_previo, hash
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    e.seq, e.id, e.fecha, e.actor.usuarioId, e.actor.username, e.actor.nivel, e.actor.sesionId,
    e.origen.ip, e.origen.requestId, e.origen.ruta, e.accion, e.entidad.tipo, e.entidad.id,
    JSON.stringify(e.cambios), e.motivo, e.resultado, e.hashPrevio, e.hash,
  );
};

/**
 * Builds a stored chain with the OLD inline legacy formula (jsonCanonico + sha256), independent
 * of the shared chain core.
 * @param {any[]} eventos events without seq/hashPrevio/hash
 * @returns {any[]} stored events
 */
const cadenaLegadoInline = (eventos) => {
  let previo = GENESIS;
  return eventos.map((e, i) => {
    const base = { ...e, seq: i + 1, hashPrevio: previo };
    const hash = sha256Hex(jsonCanonico(base) + previo);
    previo = hash;
    return { ...base, hash };
  });
};

/** @param {string} accion */
const eventoBase = (accion) => ({
  id: `id-${accion}-${Math.random().toString(16).slice(2)}`,
  fecha: '2026-01-01T10:00:00.000Z',
  actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 },
  origen: { ip: '10.0.0.1', requestId: 'r1', ruta: '/api/proveedores' },
  accion,
  entidad: { tipo: 'proveedor', id: '1' },
  cambios: [{ op: 'replace', path: '/atributos', antes: { 9: 'y', 10: 'x' }, despues: { 9: 'y', 10: 'z' } }],
  motivo: null,
  resultado: 'OK',
});

test('the chain core verifies the audit chain written by bitacora.registrar in legacy mode', async () => {
  const { bitacora, transaccion } = preparar();
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.crear', entidad: { tipo: 'proveedores', id: 1 }, despues: { 9: 'y', 10: 'x' } }));
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'proveedores.editar', motivo: 'm' }));
  const registros = /** @type {any[]} */ ([bitacora.porSeq(1), bitacora.porSeq(2)]);
  const lector = { leerLote: (/** @type {number} */ despues, /** @type {number} */ limite) => registros.filter((r) => r.seq > despues).slice(0, limite) };
  const r = await verificarCadenaNucleo(lector, crearResumenNode().sha256, MODO_AUDITORIA_LEGADO, { contiguo: true });
  assert.deepEqual(r, { valida: true, total: 2, primerRoto: null, ultimoHash: registros[1].hash, motivo: null });
});

test('bitacora.verificar() validates a chain built with the old inline legacy formula', () => {
  const { sqlite, bitacora } = preparar();
  const filas = cadenaLegadoInline([eventoBase('a.uno'), eventoBase('a.dos'), eventoBase('a.tres')]);
  for (const f of filas) insertarEvento(sqlite, f);
  const v = bitacora.verificar();
  assert.deepEqual(v, { valida: true, total: 3, primerRoto: null, ultimoHash: filas[2].hash });
  assert.deepEqual(Object.keys(v).sort(), ['primerRoto', 'total', 'ultimoHash', 'valida']);
});

test('the frozen legacy vector cadena-legado-1 verifies through bitacora.verificar()', () => {
  const vectores = JSON.parse(readFileSync(VECTORES, 'utf8'));
  const vector = vectores.cadenas.find((/** @type {any} */ c) => c.id === 'cadena-legado-1');
  assert.equal(vector.modo, 'auditoria-legado');
  let previo = GENESIS;
  const filas = vector.registrosSinHash.map((/** @type {any} */ r, /** @type {number} */ i) => {
    const fila = { ...r, hashPrevio: previo, hash: vector.hashes[i] };
    previo = fila.hash;
    return fila;
  });
  const { sqlite, bitacora } = preparar();
  for (const f of filas) insertarEvento(sqlite, f);
  assert.deepEqual(bitacora.verificar(), { valida: true, total: 5, primerRoto: null, ultimoHash: vector.hashes[4] });
});

test('UPDATE and DELETE on auditoria are aborted by triggers', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y' }));
  assert.throws(() => sqlite.prepare("UPDATE auditoria SET accion = 'z.z'").run(), /solo insercion/);
  assert.throws(() => sqlite.prepare('DELETE FROM auditoria').run(), /solo insercion/);
});

test('direct edits with triggers removed are detected by verificar()', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  for (let i = 0; i < 3; i++) transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'x.y', motivo: `m${i}` }));
  sqlite.exec('DROP TRIGGER auditoria_sin_update');
  sqlite.prepare("UPDATE auditoria SET motivo = 'alterado' WHERE seq = 2").run();
  const v = bitacora.verificar();
  assert.equal(v.valida, false);
  assert.equal(v.primerRoto, 2);
});

test('a failed audit insert rolls back the change', () => {
  const { sqlite, bitacora, transaccion } = preparar();
  assert.throws(() =>
    transaccion(() => {
      sqlite.prepare("INSERT INTO proveedores (nombre) VALUES ('P')").run();
      bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'ACCION INVALIDA' });
    }),
  );
  assert.equal(/** @type {any} */ (sqlite.prepare('SELECT COUNT(*) AS n FROM proveedores').get()).n, 0);
});

test('migrations are idempotent and tamper-evident', () => {
  const { sqlite } = preparar();
  const reloj = crearRelojSistema('America/Bogota');
  assert.deepEqual(migrar(sqlite, DIR, reloj), []);
  sqlite.prepare("UPDATE esquema_version SET sha256 = 'x' WHERE version = '0000_base_plataforma'").run();
  assert.throws(() => migrar(sqlite, DIR, reloj), /modified/);
});
