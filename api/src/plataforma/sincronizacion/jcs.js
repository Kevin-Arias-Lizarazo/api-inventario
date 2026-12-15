// @ts-check
// Strict RFC 8785 (JSON Canonicalization Scheme) serializer. Builds the text by hand: it never rebuilds
// objects, so integer-like keys are sorted by UTF-16 code units like any other key.
// Copied from nube-inventario/src/nucleo/jcs.js (logic verbatim; only the ErrorCadena import path
// changed, see errores-cadena.js and N1). Cross-checked against the frozen vectors
// sha256 96b88af497b563f371d0ed5cdf6b5920057fa36e425d832619711b7ae4237a73
// (nube-inventario test/vectores/README.md).

import { ErrorCadena } from './errores-cadena.js';

const PROFUNDIDAD_MAXIMA = 512;

const ESCAPES_CORTOS = /** @type {Record<string, string>} */ ({
  '"': '\\"', '\\': '\\\\', '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r',
});

/** @param {string} motivo */
const rechazar = (motivo) => new ErrorCadena('valor-no-canonico', `Value is not canonicalizable: ${motivo}`);

/**
 * Serializes a string per RFC 8785 section 3.2.2.2; rejects lone surrogates.
 * @param {string} s
 * @returns {string}
 */
const cadena = (s) => {
  let salida = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const siguiente = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (siguiente < 0xdc00 || siguiente > 0xdfff) throw rechazar('lone surrogate');
      salida += s[i] + s[i + 1];
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      throw rechazar('lone surrogate');
    } else {
      const ch = s[i];
      const corto = ESCAPES_CORTOS[ch];
      if (corto !== undefined) salida += corto;
      else if (c < 0x20) salida += `\\u${c.toString(16).padStart(4, '0')}`;
      else salida += ch;
    }
  }
  return `${salida}"`;
};

/**
 * @param {unknown} v
 * @param {number} nivel
 * @returns {string}
 */
const serializar = (v, nivel) => {
  if (nivel > PROFUNDIDAD_MAXIMA) throw rechazar('nesting too deep');
  if (v === null) return 'null';
  switch (typeof v) {
    case 'boolean': return v ? 'true' : 'false';
    case 'string': return cadena(v);
    case 'number':
      if (!Number.isFinite(v)) throw rechazar('non-finite number');
      // ECMAScript Number::toString is the algorithm RFC 8785 requires; String(-0) is "0".
      return String(v);
    case 'object': break;
    default: throw rechazar(`unsupported type ${typeof v}`);
  }
  if (Array.isArray(v)) {
    const partes = [];
    // Index loop (not map): holes read as undefined and are rejected, never skipped.
    for (let i = 0; i < v.length; i++) partes.push(serializar(v[i], nivel + 1));
    return `[${partes.join(',')}]`;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw rechazar('non-plain object');
  const o = /** @type {Record<string, unknown>} */ (v);
  // Pure string sort: default sort compares UTF-16 code units.
  const claves = Object.keys(o).sort();
  const partes = claves.map((k) => `${cadena(k)}:${serializar(o[k], nivel + 1)}`);
  return `{${partes.join(',')}}`;
};

/**
 * RFC 8785 canonical JSON text. Strict: throws ErrorCadena 'valor-no-canonico' for undefined, functions,
 * symbols, bigint, NaN, Infinity, lone surrogates and non-plain objects (Date, Map, class instances).
 * @param {unknown} valor
 * @returns {string}
 */
export const canonicoJcs = (valor) => serializar(valor, 0);
