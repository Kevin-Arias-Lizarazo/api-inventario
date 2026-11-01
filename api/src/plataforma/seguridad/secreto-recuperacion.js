// @ts-check
// Root recovery secret (fixes S8): the file keeps only its bcrypt hash. The clear secret is shown
// once, at installation. A legacy plain-text file (Java) is converted to its hash at startup.
// AUTH_RECOVERY_SECRET (plain, from the environment) still overrides the file, like in Java.
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import path from 'node:path';

const ES_HASH = /^\$2[abxy]\$\d{2}\$.{53}$/;

/**
 * @param {{
 *   archivo: string,
 *   desdeEntorno: string,
 *   hasher: import('#dependencias/contratos.js').Hasher,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 * }} deps
 */
export const crearSecretoRecuperacion = ({ archivo, desdeEntorno, hasher, resumen, aleatorio }) => {
  const leer = async () => {
    try {
      return (await readFile(archivo, 'utf8')).trim();
    } catch {
      return '';
    }
  };

  /** @param {string} hash */
  const escribir = async (hash) => {
    await mkdir(path.dirname(archivo), { recursive: true });
    await writeFile(archivo, hash + '\n', { encoding: 'utf8', mode: 0o600 });
    await chmod(archivo, 0o600).catch(() => {});
  };

  return {
    /** Converts a legacy plain secret file into its bcrypt hash. */
    async migrarArchivo() {
      const actual = await leer();
      if (actual && !ES_HASH.test(actual)) await escribir(await hasher.hash(actual));
    },

    async existe() {
      return desdeEntorno !== '' || (await leer()) !== '';
    },

    /**
     * Generates a new secret, stores its hash and returns the clear value (shown once).
     * @returns {Promise<string>}
     */
    async generar() {
      const secreto = aleatorio.token(30);
      await escribir(await hasher.hash(secreto));
      return secreto;
    },

    /** @param {string | null | undefined} candidato */
    async valida(candidato) {
      if (!candidato || candidato.trim() === '') return false;
      if (desdeEntorno !== '') return resumen.igualesTiempoConstante(desdeEntorno, candidato);
      const guardado = await leer();
      if (!guardado) return false;
      if (ES_HASH.test(guardado)) return hasher.comparar(candidato, guardado);
      return resumen.igualesTiempoConstante(guardado, candidato);
    },
  };
};

/** @typedef {ReturnType<typeof crearSecretoRecuperacion>} SecretoRecuperacion */
