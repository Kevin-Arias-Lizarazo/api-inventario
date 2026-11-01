// @ts-check
// Minimal JSON-Patch-like diff and canonical JSON, used by the audit trail. No dependencies.

/** @typedef {{ op: 'add' | 'remove' | 'replace', path: string, antes: unknown, despues: unknown }} Cambio */

const CLAVES_SENSIBLES = /^(password|passwordHash|password_hash|contrasena|contrasenaActual|nueva|actual|token|accessToken|refreshToken|secreto|secretoRoot|secretoRecuperacion|adminPasswordTemporal|rootPassword|adminPassword|.*Hash|.*Token|.*Secret.*)$/i;

export const REDACTADO = '[REDACTADO]';

/**
 * Deep copy with sensitive keys replaced by "[REDACTADO]".
 * @param {unknown} valor
 * @returns {unknown}
 */
export const redactar = (valor) => {
  if (Array.isArray(valor)) return valor.map(redactar);
  if (valor && typeof valor === 'object') {
    /** @type {Record<string, unknown>} */
    const salida = {};
    for (const [k, v] of Object.entries(valor)) {
      salida[k] = CLAVES_SENSIBLES.test(k) && v != null ? REDACTADO : redactar(v);
    }
    return salida;
  }
  return valor;
};

/** @param {string} s */
const escaparPuntero = (s) => s.replace(/~/g, '~0').replace(/\//g, '~1');

/** @param {unknown} v */
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Computes the differences between two JSON values.
 * @param {unknown} antes
 * @param {unknown} despues
 * @param {string} [ruta]
 * @returns {Cambio[]}
 */
export const diff = (antes, despues, ruta = '') => {
  if (antes === undefined && despues === undefined) return [];
  if (antes === undefined) return [{ op: 'add', path: ruta || '/', antes: null, despues }];
  if (despues === undefined) return [{ op: 'remove', path: ruta || '/', antes, despues: null }];
  if (esObjeto(antes) && esObjeto(despues)) {
    const a = /** @type {Record<string, unknown>} */ (antes);
    const d = /** @type {Record<string, unknown>} */ (despues);
    const claves = [...new Set([...Object.keys(a), ...Object.keys(d)])].sort();
    return claves.flatMap((k) => diff(a[k], d[k], `${ruta}/${escaparPuntero(k)}`));
  }
  if (Array.isArray(antes) && Array.isArray(despues)) {
    const n = Math.max(antes.length, despues.length);
    /** @type {Cambio[]} */
    const cambios = [];
    for (let i = 0; i < n; i++) cambios.push(...diff(antes[i], despues[i], `${ruta}/${i}`));
    return cambios;
  }
  if (jsonCanonico(antes) === jsonCanonico(despues)) return [];
  return [{ op: 'replace', path: ruta || '/', antes, despues }];
};

/**
 * Deterministic JSON: object keys sorted recursively, undefined dropped.
 * @param {unknown} valor
 * @returns {string}
 */
export const jsonCanonico = (valor) => JSON.stringify(ordenar(valor));

/** @param {unknown} v @returns {unknown} */
const ordenar = (v) => {
  if (Array.isArray(v)) return v.map(ordenar);
  if (esObjeto(v)) {
    const o = /** @type {Record<string, unknown>} */ (v);
    /** @type {Record<string, unknown>} */
    const salida = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) salida[k] = ordenar(o[k]);
    return salida;
  }
  return v;
};
