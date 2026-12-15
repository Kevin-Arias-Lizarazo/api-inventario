// @ts-check
// Hash-chain core copied from nube-inventario (plataforma/sincronizacion/{cadena,jcs,canonico-legado}.js).
// Runs without a database and without installed dependencies: the sha256 port comes from node:crypto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  HASH_GENESIS, MODO_JCS, MODO_AUDITORIA_LEGADO, canonico, calcularHash, verificarEslabon, verificarCadena,
} from '../../src/plataforma/sincronizacion/cadena.js';
import { canonicoJcs } from '../../src/plataforma/sincronizacion/jcs.js';
import { jsonCanonico } from '../../src/plataforma/sincronizacion/canonico-legado.js';
import { ErrorCadena } from '../../src/plataforma/sincronizacion/errores-cadena.js';

/** @param {string} texto @returns {string} */
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

/**
 * Builds a valid chain of `n` sync events in the given mode.
 * @param {number} n @param {'jcs-rfc8785' | 'auditoria-legado'} modo
 */
const cadenaDe = (n, modo) => {
  let hashPrevio = HASH_GENESIS;
  /** @type {any[]} */
  const registros = [];
  for (let seq = 1; seq <= n; seq++) {
    const base = {
      seq,
      cambios: [{ tabla: 'proveedores', op: 'upsert', clave: { id: seq }, fila: { id: seq, nombre: `P${seq}` } }],
    };
    const hash = calcularHash(base, hashPrevio, sha256, modo);
    registros.push({ ...base, hashPrevio, hash });
    hashPrevio = hash;
  }
  return registros;
};

/**
 * Reader port over an array, recording every call.
 * @param {any[]} registros @param {[number, number][]} [vistos]
 */
const lectorDe = (registros, vistos = []) => ({
  leerLote: (/** @type {number} */ despuesDeSeq, /** @type {number} */ limite) => {
    vistos.push([despuesDeSeq, limite]);
    return registros.filter((r) => r.seq > despuesDeSeq).slice(0, limite);
  },
});

/** @param {() => unknown} fn @param {string} codigo */
const rechazaCon = (fn, codigo) => {
  assert.throws(fn, (/** @type {unknown} */ err) => {
    assert.ok(err instanceof ErrorCadena, 'expected ErrorCadena');
    assert.equal(err.codigo, codigo);
    return true;
  });
};

// ---- canonicalization ----

test('JCS: RFC 8785 text, RFC 8785 number form, -0 is 0 and known escapes', () => {
  assert.equal(canonicoJcs(null), 'null');
  assert.equal(canonicoJcs(true), 'true');
  assert.equal(canonicoJcs(-0), '0');
  assert.equal(canonicoJcs(1e21), '1e+21');
  assert.equal(canonicoJcs('a"b\\c\nd\t'), '"a\\"b\\\\c\\nd\\t"');
  assert.equal(canonicoJcs({ b: 1, a: [3, { z: null, y: 2 }] }), '{"a":[3,{"y":2,"z":null}],"b":1}');
  assert.equal(canonicoJcs([]), '[]');
  assert.equal(canonicoJcs({ '': 1 }), '{"":1}');
});

test('JCS: integer-like keys sort by UTF-16 code units; legado puts them first in numeric order', () => {
  const valor = { 10: 1, 9: 2, a: [1, null, { z: true }] };
  assert.equal(canonicoJcs(valor), '{"10":1,"9":2,"a":[1,null,{"z":true}]}');
  assert.equal(jsonCanonico(valor), '{"9":2,"10":1,"a":[1,null,{"z":true}]}');
  assert.notEqual(canonicoJcs(valor), jsonCanonico(valor));
});

test('legado: drops undefined properties and turns undefined items and NaN into null', () => {
  assert.equal(jsonCanonico({ a: undefined, b: [undefined], c: NaN, d: -0 }), '{"b":[null],"c":null,"d":0}');
});

test('JCS: rejects every non-canonicalizable value with valor-no-canonico', () => {
  class Caja {}
  const rechazados = [
    undefined, NaN, Infinity, -Infinity, 10n, () => 1, Symbol('x'), new Date(0), new Map(), new Caja(),
    '\ud800', 'a\udc00b', { a: undefined }, [undefined], [1, , 3],
  ];
  for (const valor of rechazados) rechazaCon(() => canonicoJcs(valor), 'valor-no-canonico');
  // null and an absent property are different canonical texts (CAD R3.4).
  assert.notEqual(canonicoJcs({ a: null }), canonicoJcs({}));
});

test('canonico requires an explicit mode and routes to the matching canonicalizer', () => {
  const valor = { b: 1, a: 2 };
  assert.equal(canonico(valor, MODO_JCS), canonicoJcs(valor));
  assert.equal(canonico(valor, MODO_AUDITORIA_LEGADO), jsonCanonico(valor));
  rechazaCon(() => canonico(valor, /** @type {any} */ (undefined)), 'modo-desconocido');
  rechazaCon(() => canonico(valor, /** @type {any} */ ('otro')), 'modo-desconocido');
  assert.equal(HASH_GENESIS, '0'.repeat(64));
});

// ---- link hashing ----

test('calcularHash: hash = sha256(canonico(registroSinHash) + hashPrevio), deterministic', () => {
  const registro = { seq: 1, cambios: [{ tabla: 'proveedores', op: 'borrar', clave: { id: 3 } }] };
  const hash = calcularHash(registro, HASH_GENESIS, sha256, MODO_JCS);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, sha256(canonicoJcs({ ...registro, hashPrevio: HASH_GENESIS }) + HASH_GENESIS));
  assert.equal(hash, calcularHash(registro, HASH_GENESIS, sha256, MODO_JCS));
  // The record may carry hashPrevio as long as it is the same one.
  assert.equal(hash, calcularHash({ ...registro, hashPrevio: HASH_GENESIS }, HASH_GENESIS, sha256, MODO_JCS));
  // A different previous link or a different content gives a different hash.
  assert.notEqual(hash, calcularHash(registro, 'f'.repeat(64), sha256, MODO_JCS));
  assert.notEqual(hash, calcularHash({ ...registro, seq: 2 }, HASH_GENESIS, sha256, MODO_JCS));
});

test('calcularHash: the same record hashes differently in each mode when the canonical text differs', () => {
  // Integer-like keys come first in numeric order in legado and by UTF-16 code units in JCS.
  const registro = { seq: 1, cambios: [{ tabla: 'proveedores', op: 'borrar', clave: { 9: 1, 10: 2 } }] };
  const jcs = calcularHash(registro, HASH_GENESIS, sha256, MODO_JCS);
  const legado = calcularHash(registro, HASH_GENESIS, sha256, MODO_AUDITORIA_LEGADO);
  assert.notEqual(jcs, legado);
  assert.equal(jcs, sha256(canonicoJcs({ ...registro, hashPrevio: HASH_GENESIS }) + HASH_GENESIS));
  assert.equal(legado, sha256(jsonCanonico({ ...registro, hashPrevio: HASH_GENESIS }) + HASH_GENESIS));
  // A JCS link is not a valid legado link and vice versa.
  const eslabon = { ...registro, hashPrevio: HASH_GENESIS, hash: jcs };
  assert.deepEqual(verificarEslabon(eslabon, HASH_GENESIS, sha256, MODO_JCS), { valido: true, motivo: null });
  assert.deepEqual(verificarEslabon(eslabon, HASH_GENESIS, sha256, MODO_AUDITORIA_LEGADO), { valido: false, motivo: 'hash' });
});

test('calcularHash: rejects a bad hashPrevio, a record carrying hash, an inconsistent hashPrevio and a bad sha256 port', () => {
  const registro = { seq: 1, cambios: [] };
  rechazaCon(() => calcularHash(registro, 'zz', sha256, MODO_JCS), 'hash-previo-invalido');
  rechazaCon(() => calcularHash(registro, 'A'.repeat(64), sha256, MODO_JCS), 'hash-previo-invalido');
  rechazaCon(() => calcularHash({ ...registro, hash: 'a'.repeat(64) }, HASH_GENESIS, sha256, MODO_JCS), 'registro-con-hash');
  rechazaCon(() => calcularHash({ ...registro, hashPrevio: 'a'.repeat(64) }, HASH_GENESIS, sha256, MODO_JCS),
    'hash-previo-inconsistente');
  rechazaCon(() => calcularHash(registro, HASH_GENESIS, /** @type {any} */ (undefined), MODO_JCS), 'sha256-invalido');
  rechazaCon(() => calcularHash(registro, HASH_GENESIS, () => 'not-hex', MODO_JCS), 'sha256-invalido');
  rechazaCon(() => calcularHash(registro, HASH_GENESIS, sha256, /** @type {any} */ ('otro')), 'modo-desconocido');
});

test('verificarEslabon: accepts the stored form and reports hash-previo and hash motives', () => {
  const [primero, segundo] = cadenaDe(2, MODO_JCS);
  assert.deepEqual(verificarEslabon(primero, HASH_GENESIS, sha256, MODO_JCS), { valido: true, motivo: null });
  assert.deepEqual(verificarEslabon(segundo, primero.hash, sha256, MODO_JCS), { valido: true, motivo: null });
  assert.deepEqual(verificarEslabon(segundo, HASH_GENESIS, sha256, MODO_JCS), { valido: false, motivo: 'hash-previo' });
  assert.deepEqual(verificarEslabon({ ...primero, hash: 'f'.repeat(64) }, HASH_GENESIS, sha256, MODO_JCS),
    { valido: false, motivo: 'hash' });
  // Content that cannot be canonicalized is tampered/foreign data: hash motive, not a thrown error.
  const envenenado = { ...primero, cambios: [{ tabla: 'proveedores', op: 'borrar', clave: { id: 1 }, fila: new Date(0) }] };
  assert.deepEqual(verificarEslabon(envenenado, HASH_GENESIS, sha256, MODO_JCS), { valido: false, motivo: 'hash' });
});

// ---- chain verification ----

test('verificarCadena: accepts a contiguous chain in its own mode', async () => {
  const registros = cadenaDe(3, MODO_JCS);
  const ok = await verificarCadena(lectorDe(registros), sha256, MODO_JCS, { contiguo: true });
  assert.deepEqual(ok, { valida: true, total: 3, primerRoto: null, ultimoHash: registros[2].hash, motivo: null });
  // Tampering with one stored hash is detected on that link.
  const roto = [{ ...registros[0], hash: 'f'.repeat(64) }, ...registros.slice(1)];
  const detectado = await verificarCadena(lectorDe(roto), sha256, MODO_JCS, { contiguo: true });
  assert.equal(detectado.valida, false);
  assert.equal(detectado.primerRoto, 1);
  assert.equal(detectado.motivo, 'hash');
  assert.equal(detectado.total, 0);
});

test('verificarCadena: reads the chain in batches through the reader port', async () => {
  const registros = cadenaDe(5, MODO_JCS);
  /** @type {any[]} */ const vistos = [];
  const resultado = await verificarCadena(lectorDe(registros, vistos), sha256, MODO_JCS, { tamanoLote: 2, contiguo: true });
  assert.equal(resultado.valida, true);
  assert.equal(resultado.total, 5);
  assert.equal(resultado.ultimoHash, registros[4].hash);
  assert.deepEqual(vistos, [[0, 2], [2, 2], [4, 2], [5, 2]]);
});

test('verificarCadena: reports the first broken link and stops there', async () => {
  const registros = cadenaDe(4, MODO_JCS);
  const roto = [...registros.slice(0, 2), { ...registros[2], hash: 'f'.repeat(64) }, registros[3]];
  const resultado = await verificarCadena(lectorDe(roto), sha256, MODO_JCS, { contiguo: true });
  assert.deepEqual(resultado, {
    valida: false, total: 2, primerRoto: 3, ultimoHash: registros[1].hash, motivo: 'hash',
  });
});

test('verificarCadena: a gap is seq-no-contiguo when contiguous and hash-previo otherwise', async () => {
  const registros = cadenaDe(3, MODO_JCS);
  const conHueco = [registros[0], registros[2]];
  const contiguo = await verificarCadena(lectorDe(conHueco), sha256, MODO_JCS, { contiguo: true });
  assert.equal(contiguo.motivo, 'seq-no-contiguo');
  assert.equal(contiguo.primerRoto, 3);
  const suelto = await verificarCadena(lectorDe(conHueco), sha256, MODO_JCS);
  assert.equal(suelto.motivo, 'hash-previo');
  assert.equal(suelto.primerRoto, 3);
});

test('verificarCadena: resumes from desdeSeq and hashInicial', async () => {
  const registros = cadenaDe(4, MODO_JCS);
  const resultado = await verificarCadena(lectorDe(registros), sha256, MODO_JCS, {
    desdeSeq: 2, hashInicial: registros[1].hash, contiguo: true,
  });
  assert.equal(resultado.valida, true);
  assert.equal(resultado.total, 2);
  assert.equal(resultado.ultimoHash, registros[3].hash);
});

test('verificarCadena: a looping reader ends with orden instead of hanging', async () => {
  const registros = cadenaDe(1, MODO_JCS);
  const bucle = { leerLote: () => registros };
  const resultado = await verificarCadena(bucle, sha256, MODO_JCS);
  assert.equal(resultado.valida, false);
  assert.equal(resultado.motivo, 'orden');
  assert.equal(resultado.primerRoto, 1);
});

test('verificarCadena: rejects invalid options and propagates reader errors', async () => {
  const lector = lectorDe([]);
  for (const opciones of [{ tamanoLote: 0 }, { tamanoLote: 1.5 }, { desdeSeq: -1 }, { hashInicial: 'zz' }]) {
    await assert.rejects(async () => verificarCadena(lector, sha256, MODO_JCS, opciones), (/** @type {unknown} */ err) => {
      assert.ok(err instanceof ErrorCadena);
      assert.ok(err.codigo === 'opciones-invalidas' || err.codigo === 'hash-previo-invalido');
      return true;
    });
  }
  const falla = new Error('lector caído');
  await assert.rejects(verificarCadena({ leerLote: () => { throw falla; } }, sha256, MODO_JCS), falla);
});

// ---- N1: no collision with the local nucleo/errores.js ----

test('N1: the copied core never imports an errores.js module', () => {
  for (const archivo of ['cadena.js', 'jcs.js', 'canonico-legado.js', 'errores-cadena.js']) {
    const texto = readFileSync(new URL(`../../src/plataforma/sincronizacion/${archivo}`, import.meta.url), 'utf8');
    assert.ok(!/from\s+['"][^'"]*errores\.js['"]/.test(texto), `${archivo} imports errores.js`);
  }
});
