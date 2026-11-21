// @ts-check
// HMAC signing secret for CSRF tokens and signed file URLs. Taken from SECRETO_FIRMA when set;
// otherwise generated once (256+ bits) and kept in DATA_DIR/.secreto-firma with mode 0600, so an
// on-premise install never needs a hand-written secret and nobody copies one from the docs.
// The file is outside the database, so database backups never carry it.
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import path from 'node:path';

const LONGITUD_MINIMA = 32;

/**
 * @param {string} archivo
 * @returns {Promise<string | null>} null when the file does not exist
 */
const leer = async (archivo) => {
  try {
    return (await readFile(archivo, 'utf8')).trim();
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return null;
    throw err;
  }
};

/**
 * @param {{
 *   desdeEntorno: string | null,
 *   archivo: string,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 *   registro: import('#dependencias/contratos.js').Registro,
 * }} deps
 * @returns {Promise<string>}
 */
export const resolverSecretoFirma = async ({ desdeEntorno, archivo, aleatorio, registro }) => {
  if (desdeEntorno) return desdeEntorno;

  const existente = await leer(archivo);
  if (existente !== null) {
    if (existente.length < LONGITUD_MINIMA) {
      // Never regenerate silently: that would invalidate every signed URL and CSRF cookie.
      throw Object.assign(
        new Error(`Invalid configuration: ${archivo} is corrupt (too short). Delete it to generate a new signing secret.`),
        { code: 'SECRETO_FIRMA_CORRUPTO', path: archivo },
      );
    }
    return existente;
  }

  const nuevo = aleatorio.token(48);
  await mkdir(path.dirname(archivo), { recursive: true });
  try {
    // 'wx' fails if another process created it meanwhile; then that value wins.
    await writeFile(archivo, nuevo + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST') throw err;
    const ganador = await leer(archivo);
    if (!ganador || ganador.length < LONGITUD_MINIMA) throw err;
    return ganador;
  }
  await chmod(archivo, 0o600).catch(() => {});
  registro.info({ archivo }, 'signing secret generated');
  return nuevo;
};
