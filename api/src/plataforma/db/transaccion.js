// @ts-check
// Transaction port of the composition root with a transactional change notifier (C16) and the
// capture buffer of the sync outbox (S3).
// - transaccion(fn) runs fn in a better-sqlite3 transaction; a nested call becomes a savepoint.
// - Notifications issued while a transaction is open are buffered per level and de-duplicated
//   by resource. A level that commits (or releases its savepoint) merges its buffer into its
//   parent; the outermost commit publishes each resource once. A level whose fn throws (or whose
//   COMMIT fails) discards only its own buffer: a failing imported row never announces anything,
//   and a rolled-back operation never tells clients about changes that did not happen.
// - Captured row changes (plataforma/sincronizacion/captura.js) ride the same levels: they merge
//   into the parent on a released savepoint and are dumped to the outbox as ONE event after the
//   outermost commit (P12); a rollback discards them. The outbox is another SQLite file, so the
//   dump is outside this transaction (accepted non-atomicity, see sincronizacion/cola.js).
// - Notifications issued outside any transaction are published immediately.
// better-sqlite3 transactions are synchronous (async work goes before them), so the level stack
// cannot interleave between requests.
import { crearCaptura } from '#plataforma/sincronizacion/captura.js';

/**
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   publicar: (recurso: string) => void,
 *   cola?: Pick<import('#plataforma/sincronizacion/cola.js').ColaSalida, 'agregarEvento'> | null,
 * }} deps `publicar` sends one notification to the SSE clients (cambios.publicar); `cola` is the
 *   sync outbox (abrirCola) the captured changes are dumped to
 */
export const crearTransaccion = ({ sqlite, publicar, cola }) => {
  /**
   * Open levels, outermost first. Each one buffers its notifications and its captured changes.
   * @type {{ avisos: Set<string>, cambios: import('#plataforma/sincronizacion/cola.js').Cambio[] }[]}
   */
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

  /** @type {import('#plataforma/sincronizacion/captura.js').CapturaTransaccional} */
  const captura = crearCaptura({
    cola,
    enNivel: (cambio) => {
      const actual = niveles.at(-1);
      if (!actual) return false;
      actual.cambios.push(cambio);
      return true;
    },
  });

  /** @type {import('#nucleo/puertos.js').Transaccion} */
  const transaccion = (fn) => {
    /** @type {{ avisos: Set<string>, cambios: import('#plataforma/sincronizacion/cola.js').Cambio[] }} */
    const nivel = { avisos: new Set(), cambios: [] };
    niveles.push(nivel);
    const resultado = ejecutarNivel(fn);
    // Only reached after a commit (or a released savepoint).
    const padre = niveles.at(-1);
    if (padre) {
      for (const r of nivel.avisos) padre.avisos.add(r);
      for (const c of nivel.cambios) padre.cambios.push(c);
    } else {
      for (const r of nivel.avisos) publicar(r);
      // Outermost commit: inventario.db is written, so the outbox dump goes right after it.
      captura.volcar(nivel.cambios);
    }
    return resultado;
  };

  /** @type {import('#nucleo/puertos.js').Notificador} */
  const notificador = {
    publicar(recurso) {
      const actual = niveles.at(-1);
      if (actual) actual.avisos.add(recurso);
      else publicar(recurso);
    },
  };

  return { transaccion, notificador, captura };
};
