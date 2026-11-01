// @ts-check
// Hasher over native bcrypt. Async API only (no *Sync), cost 12 for new hashes.
// Verifies Spring's $2a$10$ hashes; necesitaRehash() reports lower-cost hashes.
import bcrypt from 'bcrypt';

const COSTO = 12;
const MAX_BYTES = 72;

/**
 * @returns {import('./contratos.js').Hasher}
 */
export const crearHasherBcrypt = () => ({
  async hash(texto) {
    if (Buffer.byteLength(texto, 'utf8') > MAX_BYTES) throw new Error('Password longer than 72 bytes');
    return bcrypt.hash(texto, COSTO);
  },
  async comparar(texto, hash) {
    if (!hash || Buffer.byteLength(texto, 'utf8') > MAX_BYTES) return false;
    try {
      return await bcrypt.compare(texto, hash);
    } catch {
      return false;
    }
  },
  necesitaRehash(hash) {
    const m = /^\$2[abxy]\$(\d{2})\$/.exec(hash ?? '');
    return !m || Number(m[1]) < COSTO;
  },
});
