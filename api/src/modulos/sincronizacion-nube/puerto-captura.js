// @ts-check
// Explicit capture port (S3). Repositories report their writes to the buffered recorder of
// plataforma/db/transaccion.js; at the outermost commit the buffer lands here, at the composition,
// and becomes one event of the sync queue (P12). This adapter only forwards: the queue owns the
// chain, the contiguity and the validation of the changes.
/** @typedef {import('#plataforma/db/transaccion.js').CambioCapturado} CambioCapturado */
/** @typedef {import('#plataforma/db/transaccion.js').PuertoCaptura} PuertoCaptura */
/** @typedef {import('./dominio.js').CambioCola} CambioCola */

/**
 * Capture port that appends every flushed transaction as one event of the pending-changes queue.
 * @param {{ registrar: (entrada: { cambios: CambioCola[] }) => unknown }} cola the T1 queue
 * @returns {PuertoCaptura}
 */
export const crearPuertoCapturaCola = (cola) => ({
  registrar: (cambios) => {
    cola.registrar({ cambios: /** @type {CambioCola[]} */ (cambios) });
  },
});
