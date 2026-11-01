// @ts-check
// Randomness and digests over node:crypto.
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** @returns {import('./contratos.js').Aleatorio} */
export const crearAleatorioNode = () => ({
  token: (bytes = 32) => randomBytes(bytes).toString('base64url'),
  uuid: () => randomUUID(),
  enteroHasta: (max) => randomInt(max),
});

/** @returns {import('./contratos.js').Resumen} */
export const crearResumenNode = () => ({
  sha256: (dato) => createHash('sha256').update(dato).digest('hex'),
  hmac: (clave, dato) => createHmac('sha256', clave).update(dato).digest('base64url'),
  igualesTiempoConstante: (a, b) => {
    const ba = Buffer.from(String(a), 'utf8');
    const bb = Buffer.from(String(b), 'utf8');
    if (ba.length !== bb.length) {
      timingSafeEqual(ba, ba);
      return false;
    }
    return timingSafeEqual(ba, bb);
  },
  sha256Archivo: async (ruta) => {
    const hash = createHash('sha256');
    for await (const trozo of createReadStream(ruta)) hash.update(/** @type {Buffer} */ (trozo));
    return hash.digest('hex');
  },
});
