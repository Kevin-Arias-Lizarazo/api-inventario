// @ts-check
// LEGACY canonical JSON of the api-inventario audit chain (`jsonCanonico`, repository commit 75fb653).
// Do NOT use for any new chain and do NOT "fix" it: stored audit hashes depend on its quirks:
// integer-like keys come first in numeric order (JS enumeration), undefined properties are dropped,
// undefined array items / NaN / Infinity become null, -0 becomes 0.
// This body is a verbatim copy of diff.js; any change breaks existing hashes.

/** @param {unknown} v */
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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
