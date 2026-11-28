// @ts-check
// Transaction port of the composition root with a transactional change notifier (C16).
// - transaccion(fn) runs fn in a better-sqlite3 transaction; a nested call becomes a savepoint.
// - Notifications issued while a transaction is open are buffered per level and de-duplicated
//   by resource. A level that commits (or releases its savepoint) merges its buffer into its
//   parent; the outermost commit publishes each resource once. A level whose fn throws (or whose
//   COMMIT fails) discards only its own buffer: a failing imported row never announces anything,
//   and a rolled-back operation never tells clients about changes that did not happen.
// - Notifications issued outside any transaction are published immediately.
// better-sqlite3 transactions are synchronous (async work goes before them), so the level stack
// cannot interleave between requests.

/**
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   publicar: (recurso: string) => void,
 * }} deps `publicar` sends one notification to the SSE clients (cambios.publicar)
 */
export const crearTransaccion = ({ sqlite, publicar }) => {
  /** @type {Set<string>[]} open levels, outermost first */
  const niveles = [];

  /**
   * Runs fn as one level; the level is closed whether it commits or rolls back.
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  const ejecutarNivel = (fn) => {
    try {
      return sqlite.transaction(fn)();
    } finally {
      niveles.pop();
    }
  };

  /** @type {import('#nucleo/puertos.js').Transaccion} */
  const transaccion = (fn) => {
    /** @type {Set<string>} */
    const avisos = new Set();
    niveles.push(avisos);
    const resultado = ejecutarNivel(fn);
    // Only reached after a commit (or a released savepoint).
    const padre = niveles.at(-1);
    if (padre) for (const r of avisos) padre.add(r);
    else for (const r of avisos) publicar(r);
    return resultado;
  };

  /** @type {import('#nucleo/puertos.js').Notificador} */
  const notificador = {
    publicar(recurso) {
      const actual = niveles.at(-1);
      if (actual) actual.add(recurso);
      else publicar(recurso);
    },
  };

  return { transaccion, notificador };
};
