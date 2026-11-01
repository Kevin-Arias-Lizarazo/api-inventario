// @ts-check
// C3: single-use install token. While installation is pending the server writes a fresh token
// to /data/install-token and to the startup log; POST /api/instalacion/completar requires it.
import { writeFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * @param {{
 *   archivo: string,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   registro: import('#dependencias/contratos.js').Registro,
 * }} deps
 */
export const crearTokenInstalacion = ({ archivo, aleatorio, resumen, registro }) => {
  /** @type {string | null} */
  let hashActual = null;

  return {
    /**
     * Issues a new token (call at startup when installation is pending).
     * @param {string | null} [fijo] fixed token for automated tests (never in production)
     */
    async emitir(fijo = null) {
      const token = fijo ?? aleatorio.token(24);
      hashActual = resumen.sha256(token);
      await mkdir(path.dirname(archivo), { recursive: true });
      await writeFile(archivo, token + '\n', { encoding: 'utf8', mode: 0o600 });
      registro.warn({ archivo }, `Installation pending. Install token: ${token}`);
    },

    /** @param {string | null | undefined} token */
    valido(token) {
      if (!hashActual || !token) return false;
      return resumen.igualesTiempoConstante(resumen.sha256(token.trim()), hashActual);
    },

    async consumir() {
      hashActual = null;
      await rm(archivo, { force: true });
    },
  };
};

/** @typedef {ReturnType<typeof crearTokenInstalacion>} TokenInstalacion */
