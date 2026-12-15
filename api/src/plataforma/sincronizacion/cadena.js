// @ts-check
// Storage-agnostic append-only hash chain core. Pure: sha256 and the record reader are injected ports.
// Link formula (both modes): hash = sha256(canonico(registroSinHash, modo) + hashPrevio).
// Copied from nube-inventario/src/nucleo/cadena.js (logic verbatim; only the ErrorCadena import path
// changed, see errores-cadena.js and N1). Cross-checked against the frozen vectors
// sha256 96b88af497b563f371d0ed5cdf6b5920057fa36e425d832619711b7ae4237a73
// (nube-inventario test/vectores/README.md). An intentional change is applied to both repos in
// lockstep (CAD R9.6); never "fix" one copy alone.

import { ErrorCadena } from './errores-cadena.js';
import { canonicoJcs } from './jcs.js';
import { jsonCanonico } from './canonico-legado.js';

/** hashPrevio of the first link of every chain. */
export const HASH_GENESIS = '0'.repeat(64);

/** RFC 8785 canonicalization. Mode of every new chain (sync ledger and outbox). */
export const MODO_JCS = 'jcs-rfc8785';

/**
 * Legacy `jsonCanonico` canonicalization of the existing api-inventario `auditoria` chain.
 * Only for verifying/extending that chain. NEVER use it for a new chain.
 */
export const MODO_AUDITORIA_LEGADO = 'auditoria-legado';

/** @typedef {'jcs-rfc8785' | 'auditoria-legado'} Modo */
/** @typedef {(texto: string) => string} Sha256 */
/** @typedef {{ seq: number, hashPrevio: string, hash?: string } & Record<string, unknown>} Registro */
/** @typedef {{ leerLote: (despuesDeSeq: number, limite: number) => Registro[] | Promise<Registro[]> }} LectorCadena */
/** @typedef {{ tamanoLote?: number, desdeSeq?: number, hashInicial?: string, contiguo?: boolean }} OpcionesCadena */
/** @typedef {null | 'hash-previo' | 'hash'} MotivoEslabon */
/** @typedef {{ valido: boolean, motivo: MotivoEslabon }} ResultadoEslabon */
/**
 * @typedef {{
 *   valida: boolean, total: number, primerRoto: number | null, ultimoHash: string,
 *   motivo: null | 'hash-previo' | 'hash' | 'seq-no-contiguo' | 'orden',
 * }} ResultadoCadena
 */

const HEX64 = /^[0-9a-f]{64}$/;

/** @param {unknown} modo */
const exigirModo = (modo) => {
  if (modo !== MODO_JCS && modo !== MODO_AUDITORIA_LEGADO) {
    throw new ErrorCadena('modo-desconocido', 'Unknown or missing canonicalization mode');
  }
};

/** @param {unknown} sha256 */
const exigirSha256 = (sha256) => {
  if (typeof sha256 !== 'function') throw new ErrorCadena('sha256-invalido', 'The sha256 port is missing');
};

/**
 * Canonical text of a value in the given mode. `modo` is mandatory: no default, no auto-detection.
 * @param {unknown} valor
 * @param {Modo} modo
 * @returns {string}
 */
export const canonico = (valor, modo) => {
  exigirModo(modo);
  return modo === MODO_JCS ? canonicoJcs(valor) : jsonCanonico(valor);
};

/**
 * @param {Omit<Registro, 'hash' | 'hashPrevio'> & { hashPrevio?: string }} registroSinHash
 * @param {string} hashPrevio
 * @param {Sha256} sha256
 * @param {Modo} modo
 * @returns {string}
 */
export const calcularHash = (registroSinHash, hashPrevio, sha256, modo) => {
  exigirModo(modo);
  exigirSha256(sha256);
  if (typeof hashPrevio !== 'string' || !HEX64.test(hashPrevio)) {
    throw new ErrorCadena('hash-previo-invalido', 'hashPrevio must be 64 lowercase hex characters');
  }
  if (Object.hasOwn(registroSinHash, 'hash')) {
    throw new ErrorCadena('registro-con-hash', 'The record must not carry a hash property');
  }
  if (Object.hasOwn(registroSinHash, 'hashPrevio') && registroSinHash.hashPrevio !== hashPrevio) {
    throw new ErrorCadena('hash-previo-inconsistente', 'The record hashPrevio differs from the given one');
  }
  const digest = sha256(canonico({ ...registroSinHash, hashPrevio }, modo) + hashPrevio);
  if (typeof digest !== 'string' || !HEX64.test(digest)) {
    throw new ErrorCadena('sha256-invalido', 'The sha256 port did not return 64 lowercase hex characters');
  }
  return digest;
};

/**
 * @param {Registro} registro stored form (with `hash`)
 * @param {string} hashPrevioEsperado
 * @param {Sha256} sha256
 * @param {Modo} modo
 * @returns {ResultadoEslabon}
 */
export const verificarEslabon = (registro, hashPrevioEsperado, sha256, modo) => {
  exigirModo(modo);
  exigirSha256(sha256);
  if (registro.hashPrevio !== hashPrevioEsperado) return { valido: false, motivo: 'hash-previo' };
  const { hash, ...sinHash } = registro;
  try {
    const calculado = calcularHash(sinHash, hashPrevioEsperado, sha256, modo);
    return calculado === hash ? { valido: true, motivo: null } : { valido: false, motivo: 'hash' };
  } catch (e) {
    // Content that cannot be canonicalized in JCS mode is tampered/foreign data, not a programmer error.
    if (e instanceof ErrorCadena && e.codigo === 'valor-no-canonico') return { valido: false, motivo: 'hash' };
    throw e;
  }
};

/**
 * Verifies a chain read in batches through the reader port. Reader errors propagate unchanged.
 * @param {LectorCadena} lector
 * @param {Sha256} sha256
 * @param {Modo} modo
 * @param {OpcionesCadena} [opciones]
 * @returns {Promise<ResultadoCadena>}
 */
export const verificarCadena = async (lector, sha256, modo, opciones = {}) => {
  exigirModo(modo);
  exigirSha256(sha256);
  const { tamanoLote = 1000, desdeSeq = 0, hashInicial = HASH_GENESIS, contiguo = false } = opciones;
  if (!Number.isInteger(tamanoLote) || tamanoLote < 1 || !Number.isInteger(desdeSeq) || desdeSeq < 0) {
    throw new ErrorCadena('opciones-invalidas', 'tamanoLote must be >= 1 and desdeSeq >= 0 (integers)');
  }
  if (typeof hashInicial !== 'string' || !HEX64.test(hashInicial)) {
    throw new ErrorCadena('hash-previo-invalido', 'hashInicial must be 64 lowercase hex characters');
  }
  let ultimoSeq = desdeSeq;
  let ultimoHash = hashInicial;
  let total = 0;
  /** @param {number} seq @param {'hash-previo' | 'hash' | 'seq-no-contiguo' | 'orden'} motivo @returns {ResultadoCadena} */
  const roto = (seq, motivo) => ({ valida: false, total, primerRoto: seq, ultimoHash, motivo });
  for (;;) {
    const lote = await lector.leerLote(ultimoSeq, tamanoLote);
    if (lote.length === 0) break;
    for (const registro of lote) {
      const seq = registro.seq;
      // Strictly ascending, and always beyond the cursor: a looping reader ends here.
      if (!Number.isInteger(seq) || seq <= ultimoSeq) return roto(seq, 'orden');
      if (contiguo && seq !== ultimoSeq + 1) return roto(seq, 'seq-no-contiguo');
      const r = verificarEslabon(registro, ultimoHash, sha256, modo);
      if (!r.valido) return roto(seq, /** @type {'hash-previo' | 'hash'} */ (r.motivo));
      ultimoSeq = seq;
      ultimoHash = /** @type {string} */ (registro.hash);
      total++;
    }
  }
  return { valida: true, total, primerRoto: null, ultimoHash, motivo: null };
};
