// @ts-check
// S5: lote assembly limits, ROOT row drop (P8) and chain hashing with the copied core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { armarLote, cambiosEnviables } from '../../src/modulos/sincronizacion-nube/lote.js';
import { crearEncadenarNube } from '../../src/modulos/sincronizacion-nube/encadenador.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { ESQUEMA_VERSION, HASH_GENESIS } from '../../src/modulos/sincronizacion-nube/dominio.js';
import {
  MODO_JCS, verificarCadena, verificarEslabon,
} from '../../src/modulos/sincronizacion-nube/nucleo/cadena.js';

/** @typedef {import('../../src/modulos/sincronizacion-nube/dominio.js').CambioCola} CambioCola */
/** @typedef {import('../../src/modulos/sincronizacion-nube/cola.js').EventoGuardado} EventoGuardado */

const resumen = crearResumenNode();
const reloj = { ahoraIso: () => '2026-12-15T10:00:00.000Z' };

/** @param {string} tabla @param {number} id @param {Record<string, unknown>} [extra] @returns {CambioCola} */
const upsert = (tabla, id, extra = {}) => ({
  tabla,
  op: 'upsert',
  clave: { id },
  fila: { id, ...extra },
});

/**
 * @param {number} seq
 * @param {CambioCola[]} cambios
 * @returns {EventoGuardado}
 */
const guardado = (seq, cambios) => ({
  seq,
  hashPrevio: '0'.repeat(64),
  hash: 'a'.repeat(64),
  cambios,
  instalacionId: null,
  creadoEn: '2026-12-15T10:00:00.000Z',
});

/** @param {string} nombre */
const cambiosConTamano = (nombre) => [upsert('proveedores', 1, { nombre })];

test('armarLote keeps ascending seq order inside maxEventos and maxBytes limits', () => {
  const eventos = [
    guardado(1, cambiosConTamano('uno')),
    guardado(2, cambiosConTamano('dos')),
    guardado(3, cambiosConTamano('tres')),
  ];

  const completo = armarLote({ eventos, maxEventos: 500, maxBytes: 5_242_880 });
  assert.equal(completo.schemaVersion, ESQUEMA_VERSION);
  assert.deepEqual(completo.eventos.map((e) => e.seq), [1, 2, 3]);

  const porEventos = armarLote({ eventos, maxEventos: 2, maxBytes: 5_242_880 });
  assert.deepEqual(porEventos.eventos.map((e) => e.seq), [1, 2]);

  const bytesDos = Buffer.byteLength(JSON.stringify({
    schemaVersion: ESQUEMA_VERSION,
    eventos: eventos.slice(0, 2).map((e) => ({
      seq: e.seq, hashPrevio: e.hashPrevio, hash: e.hash, cambios: e.cambios,
    })),
  }), 'utf8');
  assert.deepEqual(armarLote({ eventos, maxEventos: 500, maxBytes: bytesDos }).eventos.map((e) => e.seq), [1, 2]);
  assert.deepEqual(armarLote({ eventos, maxEventos: 500, maxBytes: bytesDos - 1 }).eventos.map((e) => e.seq), [1]);
});

test('armarLote returns an empty list when the first pending event alone exceeds maxBytes', () => {
  const evento = guardado(1, cambiosConTamano('x'.repeat(400)));
  const tamano = Buffer.byteLength(JSON.stringify({
    schemaVersion: ESQUEMA_VERSION,
    eventos: [{ seq: 1, hashPrevio: evento.hashPrevio, hash: evento.hash, cambios: evento.cambios }],
  }), 'utf8');
  assert.deepEqual(armarLote({ eventos: [evento], maxEventos: 500, maxBytes: tamano - 1 }).eventos, []);
  assert.equal(armarLote({ eventos: [evento], maxEventos: 500, maxBytes: tamano }).eventos.length, 1);
});

test('armarLote rejects non-positive limits', () => {
  const eventos = [guardado(1, cambiosConTamano('uno'))];
  assert.throws(() => armarLote({ eventos, maxEventos: 0, maxBytes: 1024 }), TypeError);
  assert.throws(() => armarLote({ eventos, maxEventos: 1, maxBytes: 0 }), TypeError);
});

test('cambiosEnviables drops ROOT user rows but keeps the niveles_acceso catalog row and other users', () => {
  const cambios = [
    upsert('usuarios', 1, { username: 'root', nivel_acceso: 'ROOT' }),
    upsert('niveles_acceso', 1, { codigo: 'ROOT', nombre: 'Root', usuario_raiz_id: 1 }),
    upsert('usuarios', 2, { username: 'admin', nivel_acceso: 'ADMIN' }),
  ];
  const enviables = cambiosEnviables(cambios);
  assert.deepEqual(enviables, [cambios[1], cambios[2]]);

  /** @type {CambioCola[]} */
  const borrarRaiz = [
    upsert('niveles_acceso', 1, { codigo: 'ROOT', usuario_raiz_id: 9 }),
    { tabla: 'usuarios', op: 'borrar', clave: { id: 9 } },
  ];
  assert.deepEqual(cambiosEnviables(borrarRaiz), [borrarRaiz[0]]);
});

test('an event with only ROOT rows stays as an empty cambios list and keeps its seq', () => {
  const lote = armarLote({
    eventos: [guardado(1, [upsert('usuarios', 1, { username: 'root', nivel_acceso: 'ROOT' })])],
    maxEventos: 500,
    maxBytes: 5_242_880,
  });
  assert.equal(lote.eventos.length, 1);
  assert.deepEqual(lote.eventos[0].cambios, []);
});

test('la cola encadena con el núcleo copiado sobre los cambios enviables y el lote verifica la cadena', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'emisor-sync-lote-'));
  const cola = crearColaNube({
    ruta: path.join(dir, 'nube', 'cola.db'),
    reloj,
    encadenar: crearEncadenarNube({ resumen }),
  });
  try {
    cola.registrar({
      cambios: [
        upsert('usuarios', 1, { username: 'root', nivel_acceso: 'ROOT' }),
        upsert('niveles_acceso', 1, { codigo: 'ROOT', usuario_raiz_id: 1 }),
        upsert('usuarios', 2, { username: 'admin', nivel_acceso: 'ADMIN' }),
      ],
    });
    cola.registrar({ cambios: [upsert('proveedores', 3, { nombre: 'Cemento' })] });

    const lote = armarLote({ eventos: cola.pendientes(), maxEventos: 500, maxBytes: 5_242_880 });
    assert.deepEqual(lote.eventos.map((e) => e.seq), [1, 2]);
    assert.equal(lote.eventos[0].cambios.some((c) => c.tabla === 'usuarios' && c.clave.id === 1), false);
    assert.equal(lote.eventos[0].cambios.length, 2);

    /** @type {{ leerLote: (despues: number, limite: number) => import('../../src/modulos/sincronizacion-nube/nucleo/cadena.js').Registro[] }} */
    const lector = {
      leerLote: (despues, limite) => /** @type {any} */ (lote.eventos.filter((e) => e.seq > despues).slice(0, limite)),
    };
    const verificacion = await verificarCadena(lector, resumen.sha256, MODO_JCS, { contiguo: true });
    assert.equal(verificacion.valida, true);
    assert.equal(verificacion.total, 2);
    assert.equal(verificarEslabon(lote.eventos[0], HASH_GENESIS, resumen.sha256, MODO_JCS).valido, true);
    assert.equal(lote.eventos[0].hash, cola.evento(1)?.hash);
  } finally {
    cola.cerrar();
    rmSync(dir, { recursive: true, force: true });
  }
});
