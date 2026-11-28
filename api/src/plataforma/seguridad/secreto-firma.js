// @ts-check
// C10: HMAC key for signed file URLs (C1) and CSRF tokens. SECRETO_FIRMA from the environment
// always wins; otherwise the key persisted in DATA_DIR is used, generated on the first start
// (32 random bytes, created exclusively with mode 0600), so operators never need openssl.
// The key is never logged, and it lives outside the uploads folder (config rejects an
// APP_UPLOADS_DIR equal to its folder), so neither the database backup nor the uploads ZIP has it.
//
// Compatibility: before this iteration the key file was DATA_DIR/.secreto-firma. When only that
// file exists it is read and reported (origen "anterior"); it is never copied or rotated silently,
// because a new key invalidates every signed URL and open form (one-time rotation). To rotate on
// purpose, rename DATA_DIR/.secreto-firma to DATA_DIR/secreto-firma (same key, no rotation) or
// delete it and restart (new key: reload open pages).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ErrorConfiguracion } from '#config/index.js';

const BYTES = 32;
const MINIMO = 32;

/** @param {unknown} err */
const codigoError = (err) => (err && typeof err === 'object' && 'code' in err ? err.code : null);

/**
 * Reads the persisted key; null when the file does not exist.
 * @param {string} archivo
 * @returns {Promise<string | null>}
 */
const leer = async (archivo) => {
  /** @type {string} */
  let contenido;
  try {
    contenido = (await readFile(archivo, 'utf8')).trim();
  } catch (err) {
    if (codigoError(err) === 'ENOENT') return null;
    throw new ErrorConfiguracion(
      `No se pudo leer la clave de firma ${archivo}. Verifique los permisos de DATA_DIR o defina SECRETO_FIRMA.`,
    );
  }
  if (contenido.length < MINIMO) {
    throw new ErrorConfiguracion(
      `El archivo de la clave de firma ${archivo} está vacío o dañado. Bórrelo para que el servidor genere uno nuevo `
      + '(los enlaces de archivos y formularios abiertos dejarán de valer; basta con recargar la página) o defina SECRETO_FIRMA.',
    );
  }
  return contenido;
};

/**
 * @param {{
 *   archivo: string,
 *   desdeEntorno: string | null,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 *   archivoAnterior?: string | null,
 *   registro?: import('#dependencias/contratos.js').Registro,
 * }} deps
 * @returns {Promise<{ secreto: string, origen: 'entorno' | 'archivo' | 'anterior' | 'generado' }>}
 */
export const resolverSecretoFirma = async ({
  archivo, desdeEntorno, aleatorio, archivoAnterior = null, registro,
}) => {
  if (desdeEntorno) return { secreto: desdeEntorno, origen: 'entorno' };
  const guardado = await leer(archivo);
  if (guardado !== null) return { secreto: guardado, origen: 'archivo' };

  // One-time compatibility read: report the old location so the operator can rename it.
  if (archivoAnterior !== null && archivoAnterior !== archivo) {
    const anterior = await leer(archivoAnterior);
    if (anterior !== null) {
      registro?.warn(
        { archivo: archivoAnterior, destino: archivo },
        'using the legacy signing key file; rename it to the canonical path to keep using the same key',
      );
      return { secreto: anterior, origen: 'anterior' };
    }
  }

  const nuevo = aleatorio.token(BYTES);
  try {
    await mkdir(path.dirname(archivo), { recursive: true });
    // 'wx' = exclusive create: a key written by a concurrent start is never overwritten.
    await writeFile(archivo, nuevo + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (err) {
    if (codigoError(err) === 'EEXIST') {
      const ganador = await leer(archivo);
      if (ganador !== null) return { secreto: ganador, origen: 'archivo' };
    }
    throw new ErrorConfiguracion(
      `No se pudo crear la clave de firma en ${archivo}. Verifique que DATA_DIR exista y admita escritura, o defina SECRETO_FIRMA.`,
    );
  }
  // Only the path is logged, never the key.
  registro?.info({ archivo }, 'signing key generated');
  return { secreto: nuevo, origen: 'generado' };
};
