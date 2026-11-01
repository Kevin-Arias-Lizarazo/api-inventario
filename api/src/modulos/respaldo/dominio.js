// @ts-check
// Backup and restore rules (Java BackupAplicacion, RestauracionPendiente). Pure functions with
// the exact Java messages; the extra restore checks (integrity, tables, schema version, ROOT)
// are new in the port and reject the file before it is left pending.
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   firmaValida: boolean,
 *   legible: boolean,
 *   integridad: string | null,
 *   tablas: string[],
 *   rootId: number | null,
 *   rootExiste: boolean,
 * }} InspeccionBackup
 */

/** @typedef {{ ruta: string, nombreDescarga: string, borrar: boolean }} Descarga */

export const NOMBRE_DESCARGA_BD = 'inventario-backup.db';
export const RUTA_ZIP_INVALIDA = 'El archivo comprimido contiene rutas no válidas';

/** Tables any restorable backup of this API must contain. */
const TABLAS_REQUERIDAS = ['usuarios', 'niveles_acceso', 'auditoria', 'esquema_version'];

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
 * Accepts or rejects an inspected backup. The signature message is Java's.
 * @param {InspeccionBackup} i
 */
export const validarInspeccion = (i) => {
  if (!i.firmaValida || !i.legible) throw invalido('El archivo no es una base de datos SQLite válida');
  if (i.integridad !== 'ok') throw invalido('La base de datos del backup está dañada (integrity_check)');
  const faltantes = TABLAS_REQUERIDAS.filter((t) => !i.tablas.includes(t));
  if (faltantes.includes('esquema_version')) throw invalido('El backup no tiene versión de esquema (esquema_version)');
  if (faltantes.length) throw invalido(`El backup no contiene las tablas requeridas: ${faltantes.join(', ')}`);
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
