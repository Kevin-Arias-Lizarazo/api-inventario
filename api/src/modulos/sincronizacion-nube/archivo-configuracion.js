// @ts-check
// 0600 file store for DATA_DIR/nube-url, outside inventario.db. Writes go to a temp file in the
// same folder and are renamed over the target so a crash never leaves a half-written URL.
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** @param {string} valor */
export const normalizarUrlNube = (valor) => (typeof valor === 'string' ? valor.trim().replace(/\/+$/, '') : '');

/**
 * Base URL of the cloud: http(s) origin, no path, query, hash or credentials.
 * @param {string} valor
 */
export const esUrlNubeValida = (valor) => {
  const normalizada = normalizarUrlNube(valor);
  if (normalizada === '') return false;
  try {
    const url = new URL(normalizada);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === normalizada;
  } catch {
    return false;
  }
};

/** @param {unknown} error @param {string} codigo */
const esCodigo = (error, codigo) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === codigo;

/**
 * Stored URL, normalized; absent, blank or unreadable-as-URL files count as absent.
 * @param {string} archivo
 * @returns {Promise<string>}
 */
export const leerUrlNubeArchivo = async (archivo) => {
  let contenido;
  try {
    contenido = await readFile(archivo, 'utf8');
  } catch (error) {
    if (esCodigo(error, 'ENOENT')) return '';
    throw error;
  }
  const normalizada = normalizarUrlNube(contenido);
  return normalizada !== '' && esUrlNubeValida(normalizada) ? normalizada : '';
};

/**
 * Atomic write through a sibling temp file, mode 0600, then rename over the target.
 * @param {string} archivo
 * @param {string} url
 */
export const guardarUrlNubeArchivo = async (archivo, url) => {
  const valor = normalizarUrlNube(url);
  const dir = path.dirname(archivo);
  await mkdir(dir, { recursive: true });
  const temporal = path.join(dir, `.${path.basename(archivo)}.tmp-${randomUUID()}`);
  try {
    await writeFile(temporal, `${valor}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await chmod(temporal, 0o600).catch(() => {});
    await rename(temporal, archivo);
    await chmod(archivo, 0o600).catch(() => {});
  } catch (error) {
    await unlink(temporal).catch(() => {});
    throw error;
  }
};

/**
 * Deletes the stored URL; an absent file is not an error.
 * @param {string} archivo
 */
export const borrarUrlNubeArchivo = async (archivo) => {
  try {
    await unlink(archivo);
  } catch (error) {
    if (!esCodigo(error, 'ENOENT')) throw error;
  }
};
