// @ts-check
// Wires the queue's synchronous `encadenar` port onto the copied chain core (MODO_JCS) and the
// repository Resumen.sha256 dependency. The hash covers the same ROOT-filtered cambios that
// lote.js sends to the cloud, so verificarEslabon on the cloud side recomputes the same digest.
import { calcularHash, MODO_JCS } from './nucleo/cadena.js';
import { cambiosEnviables } from './lote.js';

/**
 * @param {{ resumen: { sha256: (dato: string | Uint8Array) => string } }} deps
 * @returns {(eventoSinHash: { seq: number, hashPrevio: string, cambios: import('./dominio.js').CambioCola[] }) => string}
 */
export const crearEncadenarNube = ({ resumen }) => {
  if (!resumen || typeof resumen.sha256 !== 'function') {
    throw new TypeError('resumen.sha256 es obligatorio para encadenar los eventos de sincronización');
  }
  /** @param {string} texto */
  const sha256 = (texto) => resumen.sha256(texto);
  return (eventoSinHash) => {
    const { seq, hashPrevio, cambios } = eventoSinHash;
    return calcularHash(
      { seq, hashPrevio, cambios: cambiosEnviables(cambios) },
      hashPrevio,
      sha256,
      MODO_JCS,
    );
  };
};
