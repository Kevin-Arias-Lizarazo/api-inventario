// @ts-check
// SQLite backup/restore primitives (Java BackupAplicacion + RestauracionPendiente).
// The live database is never overwritten while open: a validated copy is left as
// `restaurar-pendiente.db` next to the database and swapped in at startup, BEFORE the
// connection is opened (aplicarRestauracionPendiente, called from main.js).
import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

/** Fixed staging name in the database directory (Java RestauracionPendiente.NOMBRE_STAGING). */
export const NOMBRE_STAGING = 'restaurar-pendiente.db';

const FIRMA_SQLITE = Buffer.from('SQLite format 3\u0000', 'latin1');

/**
 * Result of inspecting a candidate backup file.
 * @typedef {{
 *   firmaValida: boolean,
 *   legible: boolean,
 *   integridad: string | null,
 *   tablas: string[],
 *   rootId: number | null,
 *   rootExiste: boolean,
 * }} InspeccionBackup
 * legible: SQLite could open and query it. integridad: first line of PRAGMA integrity_check.
 * rootId: niveles_acceso.usuario_raiz_id of the ROOT row; rootExiste: that user id is in usuarios.
 */

/**
 * True when the first 16 bytes are the SQLite signature.
 * @param {string} ruta
 */
export const tieneFirmaSqlite = async (ruta) => {
  const fh = await open(ruta, 'r');
  try {
    const b = Buffer.alloc(FIRMA_SQLITE.length);
    const { bytesRead } = await fh.read(b, 0, b.length, 0);
    return bytesRead === b.length && b.equals(FIRMA_SQLITE);
  } finally {
    await fh.close();
  }
};

/**
 * Marks a copied database as rollback-journal (header bytes 18/19 = 1) so it can be opened
 * read-only without -wal/-shm files. A backup made with the online backup API is complete
 * in the main file, so this does not lose data; WAL is turned on again when it is opened live.
 * @param {string} ruta
 */
const quitarModoWal = async (ruta) => {
  const fh = await open(ruta, 'r+');
  try {
    const b = Buffer.alloc(2);
    await fh.read(b, 0, 2, 18);
    if (b[0] === 2 || b[1] === 2) await fh.write(Buffer.from([1, 1]), 0, 2, 18);
  } finally {
    await fh.close();
  }
};

/**
 * Opens the file read-only and collects what the domain needs to accept or reject it.
 * @param {string} ruta
 * @returns {Promise<InspeccionBackup>}
 */
const inspeccionar = async (ruta) => {
  /** @type {InspeccionBackup} */
  const r = { firmaValida: await tieneFirmaSqlite(ruta), legible: false, integridad: null, tablas: [], rootId: null, rootExiste: false };
  if (!r.firmaValida) return r;
  await quitarModoWal(ruta);
  /** @type {import('better-sqlite3').Database | null} */
  let bd = null;
  try {
    bd = new Database(ruta, { readonly: true, fileMustExist: true });
    r.integridad = String(bd.prepare('PRAGMA integrity_check(1)').pluck().get() ?? '');
    r.tablas = /** @type {string[]} */ (bd.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all());
    r.legible = true;
    if (r.tablas.includes('niveles_acceso')) {
      const id = bd.prepare("SELECT usuario_raiz_id FROM niveles_acceso WHERE codigo = 'ROOT'").pluck().get();
      r.rootId = typeof id === 'number' || typeof id === 'bigint' ? Number(id) : null;
      if (r.rootId != null && r.tablas.includes('usuarios')) {
        r.rootExiste = !!bd.prepare('SELECT 1 FROM usuarios WHERE id = ?').pluck().get(r.rootId);
      }
    }
  } catch {
    // Not a readable database (corrupt header, encrypted, wrong page size...): legible stays false.
  } finally {
    bd?.close();
  }
  return r;
};

/**
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   rutaBd: string,
 *   dirBackups: string,
 * }} p
 */
export const crearRespaldoBd = ({ sqlite, rutaBd, dirBackups }) => ({
  /**
   * Consistent hot copy of the live database (SQLite online backup API, safe with WAL).
   * @param {string} nombre file name inside the backups directory
   * @returns {Promise<string>} absolute path of the copy
   */
  async copiarEnCaliente(nombre) {
    await mkdir(dirBackups, { recursive: true });
    const destino = path.resolve(dirBackups, nombre);
    await sqlite.backup(destino);
    return destino;
  },

  /**
   * Copies an uploaded file next to the database, inspects the copy and, if `validar` does not
   * throw, atomically leaves it as the pending restore. On any failure the copy is removed.
   * @param {string} rutaSubida
   * @param {(i: InspeccionBackup) => void} validar
   */
  async dejarPendiente(rutaSubida, validar) {
    const dir = path.dirname(path.resolve(rutaBd));
    const staging = path.join(dir, NOMBRE_STAGING);
    const tmp = `${staging}.tmp`;
    await mkdir(dir, { recursive: true });
    try {
      await copyFile(rutaSubida, tmp);
      validar(await inspeccionar(tmp));
      await rename(tmp, staging);
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
  },
});

/** @typedef {ReturnType<typeof crearRespaldoBd>} RespaldoBd */

/**
 * Regular files directly inside a directory (Java exportarUploads skips subdirectories).
 * @param {string} dir
 * @returns {Promise<{ nombre: string, ruta: string }[]>}
 */
export const listarArchivosPlanos = async (dir) => {
  if (!existsSync(dir)) return [];
  const entradas = await readdir(dir, { withFileTypes: true });
  return entradas
    .filter((e) => e.isFile())
    .map((e) => ({ nombre: e.name, ruta: path.join(dir, e.name) }))
    .sort((a, b) => (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));
};

/** @param {string} ruta */
export const tamanoArchivo = async (ruta) => (await stat(ruta)).size;

/** @param {string} ruta */
export const borrarArchivo = (ruta) => rm(ruta, { force: true }).catch(() => {});

/**
 * @typedef {{
 *   aplicada: boolean,
 *   sha256: string | null,
 *   copiaAnterior: string | null,
 *   motivo: string | null,
 * }} ResultadoRestauracion
 */

/**
 * Startup step (Java RestauracionPendiente.aplicarSiExiste), BEFORE the database is opened.
 * Valid staging: the current database is checkpointed and copied to the backups directory,
 * its -wal/-shm files are removed and the staging file replaces it.
 * Invalid staging (no SQLite signature): discarded so it is not retried on every start.
 * I/O error: staging is kept for the next start.
 * @param {{
 *   rutaBd: string,
 *   dirBackups: string,
 *   marcaTiempo: string,
 *   sha256Archivo: (ruta: string) => Promise<string>,
 *   registro: import('#dependencias/contratos.js').Registro,
 * }} p
 * @returns {Promise<ResultadoRestauracion | null>} null when there is nothing pending
 */
export const aplicarRestauracionPendiente = async ({ rutaBd, dirBackups, marcaTiempo, sha256Archivo, registro }) => {
  const destino = path.resolve(rutaBd);
  const staging = path.join(path.dirname(destino), NOMBRE_STAGING);
  if (!existsSync(staging)) return null;
  try {
    if (!(await tieneFirmaSqlite(staging))) {
      await rm(staging, { force: true });
      const motivo = 'El archivo no es una base de datos SQLite válida';
      registro.warn({ staging }, `pending restore discarded: ${motivo}`);
      return { aplicada: false, sha256: null, copiaAnterior: null, motivo };
    }
    const sha256 = await sha256Archivo(staging);
    /** @type {string | null} */
    let copiaAnterior = null;
    if (existsSync(destino)) {
      // Fold the WAL into the main file so the safety copy is complete.
      const actual = new Database(destino);
      try {
        actual.pragma('wal_checkpoint(TRUNCATE)');
      } finally {
        actual.close();
      }
      await mkdir(dirBackups, { recursive: true });
      copiaAnterior = path.resolve(dirBackups, `antes-de-restaurar-${marcaTiempo}.db`);
      await copyFile(destino, copiaAnterior);
    }
    // A stale WAL of the old database must never be replayed over the restored one.
    await rm(`${destino}-wal`, { force: true });
    await rm(`${destino}-shm`, { force: true });
    await rename(staging, destino);
    registro.info({ sha256, copiaAnterior }, 'pending restore applied');
    return { aplicada: true, sha256, copiaAnterior, motivo: null };
  } catch (err) {
    registro.error({ err }, 'pending restore could not be applied; kept for next start');
    return { aplicada: false, sha256: null, copiaAnterior: null, motivo: err instanceof Error ? err.message : String(err) };
  }
};
