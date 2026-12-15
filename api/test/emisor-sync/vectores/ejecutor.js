// @ts-check
// Shared vector runner (spec cadena-hashes R9). Depends only on the core, a host-supplied sha256 and the
// host assertion/test facilities. Keep byte-identical across repos together with vectores.json.

import { canonico, calcularHash, verificarCadena, HASH_GENESIS } from '../../../src/modulos/sincronizacion-nube/nucleo/cadena.js';

class Clase { constructor() { this.a = 1; } }

/** Values JSON text cannot express, keyed by vector id (R9.5). */
const BASE = /** @type {Record<string, () => unknown>} */ ({
  'undefined-propiedad': () => ({ a: undefined }),
  'undefined-elemento': () => [undefined],
  'undefined-raiz': () => undefined,
  nan: () => ({ a: Number.NaN }),
  infinito: () => ({ a: Number.POSITIVE_INFINITY }),
  'sustituto-suelto-valor': () => ({ a: '\ud800' }),
  'sustituto-suelto-clave': () => ({ '\udc00': 1 }),
  date: () => ({ d: new Date(0) }),
  bigint: () => ({ b: 10n }),
  funcion: () => ({ f: () => 1 }),
  simbolo: () => ({ s: Symbol('x') }),
  map: () => ({ m: new Map() }),
  tojson: () => ({ toJSON: () => 1 }),
  'instancia-clase': () => ({ c: new Clase() }),
});

/** @type {Record<string, () => unknown>} */
export const FABRICAS = {};
for (const [nombre, fabrica] of Object.entries(BASE)) {
  FABRICAS[`rechazo-${nombre}-jcs`] = fabrica;
  FABRICAS[`rechazo-${nombre}-legado`] = fabrica;
}

/**
 * Builds the stored chain: derives hashPrevio and hash for every link.
 * @param {{ modo: string, registrosSinHash: Record<string, unknown>[] }} cadena
 * @param {(t: string) => string} sha256
 * @returns {Array<Record<string, unknown> & { seq: number, hashPrevio: string, hash: string }>}
 */
export const construirCadena = (cadena, sha256) => {
  let previo = HASH_GENESIS;
  return cadena.registrosSinHash.map((r) => {
    const hash = calcularHash(/** @type {any} */ (r), previo, sha256, /** @type {any} */ (cadena.modo));
    const almacenado = /** @type {any} */ ({ ...r, hashPrevio: previo, hash });
    previo = hash;
    return almacenado;
  });
};

/** @param {Array<Record<string, any>>} registros */
const lectorDe = (registros) => /** @type {import('../../../src/modulos/sincronizacion-nube/nucleo/cadena.js').LectorCadena} */ ({
  leerLote: (/** @type {number} */ despues, /** @type {number} */ limite) =>
    registros.filter((r) => r.seq > despues).slice(0, limite),
});

/**
 * @param {Array<Record<string, any>>} registros
 * @param {{ tipo: string, indice: number, campo?: string, valor?: unknown }} m
 */
const aplicarMutacion = (registros, m) => {
  const copia = structuredClone(registros);
  if (m.tipo === 'quitar') copia.splice(m.indice, 1);
  else if (m.tipo === 'hashPrevio') copia[m.indice].hashPrevio = m.valor;
  else copia[m.indice][/** @type {string} */ (m.campo)] = m.valor;
  return copia;
};

/**
 * Registers every vector as a host test.
 * @param {any} vectores parsed vectores.json
 * @param {{ sha256: (t: string) => string, test: typeof import('node:test').test, assert: any }} host
 */
export const registrarVectores = (vectores, { sha256, test, assert }) => {
  for (const v of [...vectores.canonicos, ...vectores.rechazos]) {
    test(`canonico ${v.id}`, () => {
      const valor = v.entrada !== undefined ? JSON.parse(v.entrada) : FABRICAS[v.id]();
      if (v.errorEsperado) {
        assert.throws(() => canonico(valor, v.modo), (/** @type {any} */ e) => e.name === 'ErrorCadena' && e.codigo === v.errorEsperado);
      } else if (v.lanzaEsperado) {
        assert.throws(() => canonico(valor, v.modo), (/** @type {any} */ e) => e.name === v.lanzaEsperado);
      } else {
        assert.equal(canonico(valor, v.modo), v.canonicoEsperado);
      }
    });
  }

  for (const c of vectores.cadenas) {
    test(`cadena ${c.id}: hashes derivados, frozen cuando no son null`, async () => {
      const registros = construirCadena(c, sha256);
      c.hashes.forEach((/** @type {string | null} */ esperado, /** @type {number} */ i) => {
        if (esperado !== null) assert.equal(registros[i].hash, esperado);
      });
      const r = await verificarCadena(lectorDe(registros), sha256, c.modo, { contiguo: c.contiguo, tamanoLote: 2 });
      assert.deepEqual(r, { valida: true, total: registros.length, primerRoto: null, ultimoHash: registros.at(-1)?.hash, motivo: null });
    });
    if (c.cruzado) {
      test(`cadena ${c.id}: modo equivocado se detecta`, async () => {
        const registros = construirCadena(c, sha256);
        const r = await verificarCadena(lectorDe(registros), sha256, c.cruzado.modo, { contiguo: c.contiguo });
        assert.equal(r.valida, false);
        assert.equal(r.primerRoto, c.cruzado.primerRoto);
        assert.equal(r.motivo, 'hash');
      });
    }
  }

  for (const t of vectores.manipulaciones) {
    test(`manipulacion ${t.id}`, async () => {
      const c = vectores.cadenas.find((/** @type {any} */ x) => x.id === t.cadena);
      const registros = aplicarMutacion(construirCadena(c, sha256), t.mutacion);
      const r = await verificarCadena(lectorDe(registros), sha256, c.modo, { contiguo: c.contiguo });
      assert.equal(r.valida, t.esperado.valida);
      assert.equal(r.total, t.esperado.total);
      assert.equal(r.primerRoto, t.esperado.primerRoto);
      assert.equal(r.motivo, t.esperado.motivo);
    });
  }
};
