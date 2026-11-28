// @ts-check
// Per-key serialization in memory (single process, D15). Tasks that share a key run one after
// another, in arrival order; different keys never wait for each other. A key's entry is removed
// as soon as its chain drains, so keys seen once (e.g. unknown usernames) do not accumulate.

/**
 * @typedef {{
 *   ejecutar: <T>(clave: string, tarea: () => Promise<T> | T) => Promise<T>,
 *   activas: () => number,
 * }} ColaPorClave
 * ejecutar: runs `tarea` once every earlier task of the same key has settled (resolved or
 * rejected) and returns its result. activas: keys with pending work (diagnostics and tests).
 */

/** @returns {ColaPorClave} */
export const crearColaPorClave = () => {
  /** @type {Map<string, Promise<void>>} */
  const colas = new Map();

  /**
   * @template T
   * @param {string} clave
   * @param {() => Promise<T> | T} tarea
   * @returns {Promise<T>}
   */
  const ejecutar = (clave, tarea) => {
    const previa = colas.get(clave) ?? Promise.resolve();
    const resultado = previa.then(() => tarea());
    // The chain advances whatever the outcome of the task, so it never rejects.
    const cola = resultado.then(() => {}, () => {});
    colas.set(clave, cola);
    cola.then(() => {
      if (colas.get(clave) === cola) colas.delete(clave);
    });
    return resultado;
  };

  return { ejecutar, activas: () => colas.size };
};
