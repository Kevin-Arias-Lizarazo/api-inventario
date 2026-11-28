// @ts-check
// Backup and restore rules (Java BackupAplicacion, RestauracionPendiente). Pure functions with
// the exact Java messages; the extra restore checks (integrity, tables, schema version, foreign
// schema objects, auditoria triggers, audit chain, ROOT; C03) are new in the port and reject the
// file before it is left pending. The legacy Java database (no esquema_version) stays rejected.
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   firmaValida: boolean,
 *   legible: boolean,
 *   integridad: string | null,
 *   tablas: string[],
 *   rootId: number | null,
 *   rootExiste: boolean,
 *   versiones: { desconocidas: string[], alteradas: string[] } | null,
 *   objetosAjenos: string[],
 *   triggersAuditoria: 'ok' | 'faltantes' | 'alterados',
 *   cadenaValida: boolean | null,
 * }} InspeccionBackup
 * versiones: esquema_version rows this app does not have / whose digest differs from its
 * migration file (null: unreadable). objetosAjenos: tables, indexes, triggers or views the live
 * schema does not have. triggersAuditoria: append-only triggers vs their canonical SQL.
 * cadenaValida: hash chain of the backup's auditoria (null: not verified).
 */

/** @typedef {{ ruta: string, nombreDescarga: string, borrar: boolean }} Descarga */

export const NOMBRE_DESCARGA_BD = 'inventario-backup.db';
export const RUTA_ZIP_INVALIDA = 'El archivo comprimido contiene rutas no válidas';

/** Tables any restorable backup of this API must contain. */
const TABLAS_REQUERIDAS = ['usuarios', 'niveles_acceso', 'auditoria', 'esquema_version'];

/** Ending of the C03 rejections: the fix is always a genuine backup of this application. */
const USAR_BACKUP_GENUINO = 'use un backup descargado desde la aplicación, sin modificar';

/**
 * Java DateTimeFormatter "yyyyMMdd-HHmmss" from an ISO local date-time ("2026-11-01T09:05:03.120").
 * @param {string} ahoraLocalIso
 */
export const marcaArchivo = (ahoraLocalIso) => {
  const d = ahoraLocalIso.replace(/\D/g, '');
  return `${d.slice(0, 8)}-${d.slice(8, 14)}`;
};

/** @param {string} marca */
export const nombreCopiaBd = (marca) => `inventario-${marca}.db`;

/** @param {string} marca */
export const nombreZipUploads = (marca) => `inventario-uploads-${marca}.zip`;

/**
 * Accepts or rejects an inspected backup. The signature message is Java's. The schema version is
 * checked before the objects so a backup from a newer version gets the actionable message. The
 * messages name no object of the file.
 * @param {InspeccionBackup} i
 */
export const validarInspeccion = (i) => {
  if (!i.firmaValida || !i.legible) throw invalido('El archivo no es una base de datos SQLite válida');
  if (i.integridad !== 'ok') throw invalido('La base de datos del backup está dañada (integrity_check)');
  const faltantes = TABLAS_REQUERIDAS.filter((t) => !i.tablas.includes(t));
  if (faltantes.includes('esquema_version')) throw invalido('El backup no tiene versión de esquema (esquema_version)');
  if (faltantes.length) throw invalido(`El backup no contiene las tablas requeridas: ${faltantes.join(', ')}`);
  if (i.versiones == null || i.versiones.desconocidas.length || i.versiones.alteradas.length) {
    throw invalido('El backup proviene de una versión más nueva o distinta de la aplicación; actualice la aplicación o use un backup de esta versión');
  }
  if (i.objetosAjenos.length) throw invalido(`El backup contiene tablas, índices, triggers o vistas que la aplicación no crea; ${USAR_BACKUP_GENUINO}`);
  if (i.triggersAuditoria !== 'ok') throw invalido(`El backup no conserva la protección de solo inserción de la auditoría; ${USAR_BACKUP_GENUINO}`);
  if (i.cadenaValida !== true) throw invalido(`La bitácora de auditoría del backup fue alterada; ${USAR_BACKUP_GENUINO}`);
  if (i.rootId == null || !i.rootExiste) throw invalido('El backup no tiene la referencia al usuario root');
};

/**
 * Java restaurarUploads entry mapping: skip `inventario.db`, strip the `uploads/` prefix,
 * skip empty names. Directories never reach here.
 * @param {string} nombre
 * @returns {string | null}
 */
export const nombreEnUploads = (nombre) => {
  if (nombre === 'inventario.db') return null;
  const n = nombre.startsWith('uploads/') ? nombre.slice('uploads/'.length) : nombre;
  return n === '' ? null : n;
};

/**
 * Message of any thrown value (Java e.getMessage()).
 * @param {unknown} e
 */
export const mensajeDe = (e) => (e instanceof Error ? e.message : String(e));
