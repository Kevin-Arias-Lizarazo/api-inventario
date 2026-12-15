// @ts-check
// File-system/SQLite adapter for backups: hot copy, pending restore, uploads ZIP in/out.
// A restore is inspected against the live schema and the migrations in dirMigraciones (C03).
// Uploads backups are kept in dirUploadsBackups (persistent, unlike dirTemporal) and carry
// personal data, so they are created with mode 0600.
import path from 'node:path';
import { mkdir, chmod } from 'node:fs/promises';
import {
  crearRespaldoBd, listarArchivosPlanos, tamanoArchivo, borrarArchivo,
} from '#plataforma/db/respaldo.js';

/** Limits for restoring an uploads ZIP (zip bomb protection). */
const LIMITES_ZIP = Object.freeze({ maxEntradas: 20_000, maxBytes: 2 * 1024 * 1024 * 1024, maxRazon: 200 });

/**
 * @param {{
 *   sqlite: import('better-sqlite3').Database,
 *   rutaBd: string,
 *   dirBackups: string,
 *   dirMigraciones: string,
 *   dirUploads: string,
 *   dirTemporal: string,
 *   dirUploadsBackups: string,
 *   zip: import('#dependencias/contratos.js').LectorZip,
 *   escritorZip: import('#dependencias/contratos.js').EscritorZip,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 * }} p
 * @returns {import('./casos-de-uso.js').RepositorioRespaldo}
 */
export const crearRepositorioRespaldo = ({ sqlite, rutaBd, dirBackups, dirMigraciones, dirUploads, dirTemporal, dirUploadsBackups, zip, escritorZip, resumen, aleatorio }) => {
  const bd = crearRespaldoBd({ sqlite, rutaBd, dirBackups, dirMigraciones, sha256: resumen.sha256 });
  return {
    copiarBd: (nombre) => bd.copiarEnCaliente(nombre),
    // Restoring replaces inventario.db as a whole on the next boot (C03): no row goes through a
    // repository, so nothing is captured for sync and the local outbox may end up behind what the
    // cloud already confirmed (N4, open). Same for POST /api/instalacion/completar with `db`.
    dejarPendiente: (rutaSubida, validar) => bd.dejarPendiente(rutaSubida, validar),
    listarUploads: () => listarArchivosPlanos(path.resolve(dirUploads)),
    // 0600: uploads backups contain personal data (the writer creates them with the umask mode).
    comprimir: async (entradas, destino) => {
      await escritorZip.comprimir(entradas, destino);
      await chmod(destino, 0o600);
    },
    extraerUploads: async (rutaZip, renombrar) => {
      await zip.extraer(rutaZip, path.resolve(dirUploads), LIMITES_ZIP, renombrar);
    },
    rutaTemporal: (sufijo) => path.join(path.resolve(dirTemporal), `inventario-${aleatorio.uuid()}${sufijo}`),
    rutaBackupUploads: async (nombre) => {
      const dir = path.resolve(dirUploadsBackups);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      return path.join(dir, nombre);
    },
    tamano: tamanoArchivo,
    borrar: borrarArchivo,
    sha256: resumen.sha256Archivo,
  };
};
