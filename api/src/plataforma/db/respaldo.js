// @ts-check
// SQLite backup/restore primitives (Java BackupAplicacion + RestauracionPendiente).
// The live database is never overwritten while open: a validated copy is left as
// `restaurar-pendiente.db` next to the database and swapped in at startup, BEFORE the
// connection is opened (aplicarRestauracionPendiente, called from main.js).
// C03: the uploaded file is inspected read-only with trusted_schema=OFF against the live schema,
// the canonical auditoria triggers, its own audit chain and this app's migrations.
// C04a: the swap captures the last seq/hash of the audit chain it replaces.
// C30: copiarAntesDeMigrar keeps a checked copy before pending migrations run.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import * as esquema from './esquema/index.js';
import { compararVersiones, leerMigraciones, leerVersiones } from './migrador.js';
import { estadoTriggersAuditoria, leerObjetos, objetosAjenos } from './integridad.js';
import { verificarCadena } from '../auditoria/bitacora.js';

/** Fixed staging name in the database directory (Java RestauracionPendiente.NOMBRE_STAGING). */
export const NOMBRE_STAGING = 'restaurar-pendiente.db';

/**
 * Safety copies made by the app before replacing or migrating the database share the
 * `antes-de-` prefix (antes-de-restaurar-*, antes-de-migrar-*) so a retention policy can tell
 * them from regular backups.
 */
const PREFIJO_ANTES_DE_MIGRAR = 'antes-de-migrar-';

const FIRMA_SQLITE = Buffer.from('SQLite format 3\u0000', 'latin1');

/**
 * Result of inspecting a candidate backup file. Every field defaults to a failing value, so a
 * read error never lets a check pass.
 * @typedef {{
 *   firmaValida: boolean,
 *   legible: boolean,
 *   integridad: string | null,
 *   tablas: string[],
 *   rootId: number | null,
 *   rootExiste: boolean,
 *   versiones: { desconocidas: string[], alteradas: string[] } | null,
 *   objetosAjenos: string[],
 *   triggersAuditoria: import('./integridad.js').EstadoTriggers,
 *   cadenaValida: boolean | null,
 * }} InspeccionBackup
 * legible: SQLite could open and query it. integridad: first line of PRAGMA integrity_check.
 * rootId: niveles_acceso.usuario_raiz_id of the ROOT row; rootExiste: that user id is in usuarios.
 * versiones: esquema_version rows this app does not have / whose digest differs (null: unreadable).
 * objetosAjenos: schema objects the live schema does not have. cadenaValida: null = not verified.
 */

/**
 * What a backup is compared against.
 * @typedef {{
 *   vivo: import('./integridad.js').ObjetoEsquema[] | null,
 *   migraciones: import('./migrador.js').Migracion[],
 *   sha256: (texto: string) => string,
 * }} ReferenciaInspeccion
 * vivo: live schema objects; null when the live database cannot be opened (recovery mode: the
 * foreign-object check is skipped and the inspection is less strict, migrations only).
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
 * Opens the file read-only, without trusting its schema (no functions or virtual tables it brings
 * along run), and collects what the domain needs to accept or reject it.
 * @param {string} ruta
 * @param {ReferenciaInspeccion} ref
 * @returns {Promise<InspeccionBackup>}
 */
const inspeccionar = async (ruta, ref) => {
  /** @type {InspeccionBackup} */
  const r = {
    firmaValida: await tieneFirmaSqlite(ruta),
    legible: false,
    integridad: null,
    tablas: [],
    rootId: null,
    rootExiste: false,
    versiones: null,
    objetosAjenos: [],
    triggersAuditoria: 'faltantes',
    cadenaValida: null,
  };
  if (!r.firmaValida) return r;
  await quitarModoWal(ruta);
  /** @type {import('better-sqlite3').Database | null} */
  let bd = null;
  try {
    bd = new Database(ruta, { readonly: true, fileMustExist: true });
    bd.pragma('trusted_schema = OFF');
    r.integridad = String(bd.prepare('PRAGMA integrity_check(1)').pluck().get() ?? '');
    const objetos = leerObjetos(bd);
    r.tablas = objetos.filter((o) => o.tipo === 'table').map((o) => o.nombre);
    // Recovery (no live schema): the foreign-object check is skipped; the inspection is less strict.
    r.objetosAjenos = ref.vivo ? objetosAjenos(objetos, ref.vivo) : [];
    r.triggersAuditoria = estadoTriggersAuditoria(objetos);
    r.legible = true;
    // A damaged file is rejected for that reason; it is not read any further.
    if (r.integridad !== 'ok') return r;
    r.versiones = compararVersiones(leerVersiones(bd), ref.migraciones);
    if (r.tablas.includes('auditoria')) {
      // Same verification as GET /api/auditoria/verificar, over the backup (batches by seq).
      r.cadenaValida = verificarCadena(drizzle({ client: bd, schema: esquema }), ref.sha256).valida;
    }
    if (r.tablas.includes('niveles_acceso')) {
      const id = bd.prepare("SELECT usuario_raiz_id FROM niveles_acceso WHERE codigo = 'ROOT'").pluck().get();
      r.rootId = typeof id === 'number' || typeof id === 'bigint' ? Number(id) : null;
      if (r.rootId != null && r.tablas.includes('usuarios')) {
        r.rootExiste = !!bd.prepare('SELECT 1 FROM usuarios WHERE id = ?').pluck().get(r.rootId);
      }
    }
  } catch {
    // Not a readable database (corrupt header, encrypted, wrong page size...) or a crafted schema
    // the reads above choke on: the fields not filled yet keep their failing defaults.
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
 *   dirMigraciones: string,
 *   sha256: (texto: string) => string,
 * }} p
 */
export const crearRespaldoBd = ({ sqlite, rutaBd, dirBackups, dirMigraciones, sha256 }) => ({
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
   * Copies an uploaded file next to the database, inspects the copy against the live schema and
   * this app's migrations and, if `validar` does not throw, atomically leaves it as the pending
   * restore. On any failure the copy is removed.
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
      const ref = { vivo: leerObjetos(sqlite), migraciones: leerMigraciones(dirMigraciones), sha256 };
      validar(await inspeccionar(tmp, ref));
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

/** @typedef {{ seq: number, hash: string }} FinalCadena */

/**
 * @typedef {{
 *   aplicada: boolean,
 *   rechazada: boolean,
 *   rechazado: string | null,
 *   sha256: string | null,
 *   copiaAnterior: string | null,
 *   copiaAnteriorValida: boolean,
 *   motivo: string | null,
 *   cadenaAnterior: FinalCadena | null,
 * }} ResultadoRestauracion
 * rechazada: the staging failed the C03 inspection and was renamed to `rechazado` (kept, never
 * deleted). copiaAnteriorValida: whether copiaAnterior is a sound database that can be rolled
 * back to (false when the live database was corrupt and was only moved aside). cadenaAnterior
 * (C04a): last event of the audit chain of the replaced database (null: none or unreadable).
 */

/**
 * C04a: last seq/hash of the audit chain of the database about to be replaced, through a
 * read-only connection. Best effort: a damaged database must still be replaceable by a restore,
 * so a read error only logs a warning.
 * @param {string} ruta
 * @param {import('#dependencias/contratos.js').Registro} registro
 * @returns {FinalCadena | null}
 */
const leerFinalCadena = (ruta, registro) => {
  /** @type {import('better-sqlite3').Database | null} */
  let bd = null;
  try {
    bd = new Database(ruta, { readonly: true, fileMustExist: true });
    if (!bd.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auditoria'").get()) return null;
    const f = /** @type {{ seq: unknown, hash: unknown } | undefined} */ (
      bd.prepare('SELECT seq, hash FROM auditoria ORDER BY seq DESC LIMIT 1').get()
    );
    return f ? { seq: Number(f.seq), hash: String(f.hash) } : null;
  } catch (err) {
    registro.warn({ err }, 'last audit event of the replaced database could not be read');
    return null;
  } finally {
    bd?.close();
  }
};

/**
 * Renames a rejected staging file next to the database so the operator can see it, without ever
 * overwriting an earlier rejection (a `-<n>` suffix is added on a name clash).
 * @param {string} staging
 * @param {string} marca
 * @returns {Promise<string>} the new path
 */
const renombrarRechazado = async (staging, marca) => {
  const dir = path.dirname(staging);
  for (let n = 0; ; n++) {
    const nombre = n === 0
      ? `restaurar-pendiente.rechazado-${marca}.db`
      : `restaurar-pendiente.rechazado-${marca}-${n}.db`;
    const ruta = path.join(dir, nombre);
    if (existsSync(ruta)) {
      if (n >= 100) throw new Error('too many rejected restores');
      continue;
    }
    await rename(staging, ruta);
    return ruta;
  }
};

/**
 * Startup step (Java RestauracionPendiente.aplicarSiExiste), BEFORE the database is opened.
 * The staging is first inspected with the full C03 rules (signature, integrity_check, required
 * tables, migrations, foreign objects, auditoria triggers, audit chain, ROOT): `inspeccionar` +
 * `validar` (the same `validarInspeccion` of the upload path). When the live database cannot be
 * opened the inspection runs against the migrations only (no `vivo`), a less strict recovery
 * check that still rejects an unreadable, damaged, version-mismatched or tampered file.
 * Invalid staging: never applied, never deleted; it is renamed to
 * `restaurar-pendiente.rechazado-<marca>.db` and the current database is left untouched
 * (main.js audits backup.restauracion_rechazada once the database is open).
 * Valid staging: the current database is checkpointed, the end of its audit chain is read
 * (C04a), it is copied to the backups directory (0600), its -wal/-shm files are removed and the
 * staging file replaces it. A corrupt live database does not block the recovery: it is moved
 * aside as `<base>.corrupta-<marca>.db` and the staging is applied.
 * I/O error: staging is kept for the next start.
 * @param {{
 *   rutaBd: string,
 *   dirBackups: string,
 *   marcaTiempo: string,
 *   sha256Archivo: (ruta: string) => Promise<string>,
 *   registro: import('#dependencias/contratos.js').Registro,
 *   dirMigraciones: string,
 *   sha256: (texto: string) => string,
 *   validar: (i: InspeccionBackup) => void,
 * }} p
 * @returns {Promise<ResultadoRestauracion | null>} null when there is nothing pending
 */
export const aplicarRestauracionPendiente = async ({ rutaBd, dirBackups, marcaTiempo, sha256Archivo, registro, dirMigraciones, sha256, validar }) => {
  const destino = path.resolve(rutaBd);
  const staging = path.join(path.dirname(destino), NOMBRE_STAGING);
  if (!existsSync(staging)) return null;
  try {
    // Live schema the staging is compared against; null when the live database cannot be opened.
    /** @type {import('./integridad.js').ObjetoEsquema[] | null} */
    let vivo = null;
    if (existsSync(destino)) {
      try {
        const bd = new Database(destino, { readonly: true, fileMustExist: true });
        try {
          vivo = leerObjetos(bd);
        } finally {
          bd.close();
        }
      } catch (err) {
        registro.warn({ err }, 'live database could not be opened; pending restore validated against migrations only');
      }
    }
    // C03: the same inspection as the upload path, against the live schema (when openable) and
    // this app's migrations.
    const inspeccion = await inspeccionar(staging, { vivo, migraciones: leerMigraciones(dirMigraciones), sha256 });
    try {
      validar(inspeccion);
    } catch (err) {
      const motivo = err instanceof Error ? err.message : String(err);
      const rechazado = await renombrarRechazado(staging, marcaTiempo);
      registro.warn({ staging, rechazado }, `pending restore rejected: ${motivo}`);
      return { aplicada: false, rechazada: true, rechazado, sha256: null, copiaAnterior: null, copiaAnteriorValida: false, motivo, cadenaAnterior: null };
    }
    const sha256Staging = await sha256Archivo(staging);
    /** @type {string | null} */
    let copiaAnterior = null;
    /** @type {boolean} */
    let copiaAnteriorValida = false;
    /** @type {FinalCadena | null} */
    let cadenaAnterior = null;
    if (existsSync(destino)) {
      if (vivo != null) {
        // Fold the WAL into the main file so the safety copy is complete.
        const actual = new Database(destino);
        try {
          actual.pragma('wal_checkpoint(TRUNCATE)');
        } finally {
          actual.close();
        }
        // C04a: where the replaced history ends, before anything is moved.
        cadenaAnterior = leerFinalCadena(destino, registro);
        await mkdir(dirBackups, { recursive: true });
        copiaAnterior = path.resolve(dirBackups, `antes-de-restaurar-${marcaTiempo}.db`);
        await copyFile(destino, copiaAnterior);
        await chmod(copiaAnterior, 0o600);
        copiaAnteriorValida = true;
      } else {
        // A corrupt live database must not block the recovery: move it aside so the restored
        // file can take its place.
        copiaAnterior = path.join(path.dirname(destino), `${path.basename(destino).replace(/\.db$/, '')}.corrupta-${marcaTiempo}.db`);
        await rename(destino, copiaAnterior);
        registro.warn({ copiaAnterior }, 'corrupt live database set aside before applying the pending restore');
      }
    }
    // A stale WAL of the old database must never be replayed over the restored one.
    await rm(`${destino}-wal`, { force: true });
    await rm(`${destino}-shm`, { force: true });
    await rename(staging, destino);
    registro.info({
      sha256: sha256Staging, copiaAnterior,
      ultimoSeqAnterior: cadenaAnterior?.seq ?? null, ultimoHashAnterior: cadenaAnterior?.hash ?? null,
    }, 'pending restore applied');
    return { aplicada: true, rechazada: false, rechazado: null, sha256: sha256Staging, copiaAnterior, copiaAnteriorValida, motivo: null, cadenaAnterior };
  } catch (err) {
    registro.error({ err }, 'pending restore could not be applied; kept for next start');
    return { aplicada: false, rechazada: false, rechazado: null, sha256: null, copiaAnterior: null, copiaAnteriorValida: false, motivo: err instanceof Error ? err.message : String(err), cadenaAnterior: null };
  }
};

/**
 * C03: puts the pre-restore copy back as the database after the restored one could not be
 * migrated. The connection must be closed. The copy stays in the backups directory; the failed
 * restored file is replaced atomically (the uploaded original is still with the admin).
 * @param {string} rutaBd
 * @param {string} copiaAnterior
 */
export const volverABaseAnterior = async (rutaBd, copiaAnterior) => {
  const destino = path.resolve(rutaBd);
  const tmp = `${destino}.reversion.tmp`;
  try {
    await copyFile(copiaAnterior, tmp);
    await rm(`${destino}-wal`, { force: true });
    await rm(`${destino}-shm`, { force: true });
    await rename(tmp, destino);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
};

/**
 * Creates an empty file with mode 0600 that did not exist before ('wx'): `<base>.db`, or
 * `<base>-<marca>.db` (then `<base>-<marca>-<n>.db`) when taken. An earlier copy is never overwritten.
 * @param {string} dir
 * @param {string} base
 * @param {string} marca
 * @returns {Promise<string>}
 */
const crearArchivoNuevo = async (dir, base, marca) => {
  for (let n = 0; ; n++) {
    const nombre = n === 0 ? `${base}.db` : n === 1 ? `${base}-${marca}.db` : `${base}-${marca}-${n}.db`;
    const ruta = path.join(dir, nombre);
    try {
      const fh = await open(ruta, 'wx', 0o600);
      await fh.close();
      return ruta;
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST' || n >= 100) throw err;
    }
  }
};

/**
 * C30: before pending migrations run, a consistent copy of the database (SQLite online backup
 * API) is written to `<backups>/antes-de-migrar-<target version>.db`: mode 0600 from the moment it
 * exists, standalone (rollback-journal header) and checked with PRAGMA integrity_check.
 * Throws when the copy cannot be made or is not sound (it is removed then); the caller must not
 * migrate in that case.
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   dirBackups: string,
 *   version: string,
 *   marcaTiempo: string,
 * }} p
 * @returns {Promise<string>} path of the copy
 */
export const copiarAntesDeMigrar = async ({ sqlite, dirBackups, version, marcaTiempo }) => {
  await mkdir(dirBackups, { recursive: true });
  const destino = await crearArchivoNuevo(path.resolve(dirBackups), `${PREFIJO_ANTES_DE_MIGRAR}${version}`, marcaTiempo);
  try {
    await sqlite.backup(destino);
    await chmod(destino, 0o600);
    await quitarModoWal(destino);
    const copia = new Database(destino, { readonly: true, fileMustExist: true });
    /** @type {string} */
    let integridad;
    try {
      integridad = String(copia.prepare('PRAGMA integrity_check(1)').pluck().get() ?? '');
    } finally {
      copia.close();
    }
    if (integridad !== 'ok') throw new Error(`integrity_check of the copy: ${integridad}`);
    return destino;
  } catch (err) {
    await rm(destino, { force: true }).catch(() => {});
    await rm(`${destino}-journal`, { force: true }).catch(() => {});
    throw err;
  }
};
