// @ts-check
// S7 custody: the installation credential and the machine identifier live in 0600 files next to
// each other, outside inventario.db (so they never travel in local backups, N8). The machine id
// is generated once per server and reused by later activations of the same machine (ACT R3.7).
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const PATRON_IDENTIFICADOR = /^[A-Za-z0-9._-]{8,128}$/;

/** @param {unknown} error @param {string} codigo */
const esCodigo = (error, codigo) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === codigo;

/**
 * Sibling of the credential file: it shares its folder and is not part of inventario.db.
 * @param {string} archivoCredencial
 */
export const rutaIdentificadorMaquina = (archivoCredencial) => `${archivoCredencial}.identificador`;

/**
 * @param {{
 *   archivoCredencial: string,
 *   rutaIdentificador?: string,
 *   aleatorio: { uuid: () => string },
 * }} opciones
 */
export const crearCustodiaNube = ({ archivoCredencial, rutaIdentificador, aleatorio }) => {
  if (typeof archivoCredencial !== 'string' || archivoCredencial.trim() === '') {
    throw new TypeError('archivoCredencial: es obligatorio');
  }
  if (!aleatorio || typeof aleatorio.uuid !== 'function') {
    throw new TypeError('aleatorio.uuid es obligatorio');
  }
  const archivoId = rutaIdentificador ?? rutaIdentificadorMaquina(archivoCredencial);

  /** @returns {Promise<string | null>} */
  const leerCredencial = async () => {
    try {
      const contenido = await readFile(archivoCredencial, 'utf8');
      const credencial = contenido.trim();
      return credencial === '' ? null : credencial;
    } catch (error) {
      if (esCodigo(error, 'ENOENT')) return null;
      throw error;
    }
  };

  /** @returns {Promise<boolean>} */
  const activa = async () => (await leerCredencial()) !== null;

  /** @param {string} credencial */
  const guardarCredencial = async (credencial) => {
    if (typeof credencial !== 'string' || credencial.trim() === '') {
      throw new TypeError('credencial: debe ser un texto no vacío');
    }
    await mkdir(path.dirname(archivoCredencial), { recursive: true });
    await writeFile(archivoCredencial, `${credencial.trim()}\n`, { encoding: 'utf8', mode: 0o600 });
    await chmod(archivoCredencial, 0o600).catch(() => {});
  };

  /** @returns {Promise<string>} */
  const leerIdentificador = async () => {
    const contenido = (await readFile(archivoId, 'utf8')).trim();
    if (!PATRON_IDENTIFICADOR.test(contenido)) {
      throw new Error('El identificador de la máquina guardado no es válido');
    }
    return contenido;
  };

  /** @returns {Promise<string>} */
  const obtenerIdentificador = async () => {
    try {
      return await leerIdentificador();
    } catch (error) {
      if (!esCodigo(error, 'ENOENT')) throw error;
    }
    const nuevo = aleatorio.uuid();
    if (!PATRON_IDENTIFICADOR.test(nuevo)) {
      throw new Error('No se pudo generar un identificador de máquina válido');
    }
    await mkdir(path.dirname(archivoId), { recursive: true });
    try {
      await writeFile(archivoId, `${nuevo}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await chmod(archivoId, 0o600).catch(() => {});
      return nuevo;
    } catch (error) {
      if (esCodigo(error, 'EEXIST')) return leerIdentificador();
      throw error;
    }
  };

  return {
    activa,
    leerCredencial,
    guardarCredencial,
    obtenerIdentificador,
    rutas: { credencial: archivoCredencial, identificador: archivoId },
  };
};
