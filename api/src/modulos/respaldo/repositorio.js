// @ts-check
// File-system/SQLite adapter for backups: hot copy, pending restore, uploads ZIP in/out.
// A restore is inspected against the live schema and the migrations in dirMigraciones (C03).
// The uploads ZIP is built in dirTemporal (C18: DATA_DIR/tmp on disk, not the /tmp tmpfs).
import path from 'node:path';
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
 *   zip: import('#dependencias/contratos.js').LectorZip,
 *   escritorZip: import('#dependencias/contratos.js').EscritorZip,
 *   resumen: import('#dependencias/contratos.js').Resumen,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 * }} p
 * @returns {import('./casos-de-uso.js').RepositorioRespaldo}
 */
export const crearRepositorioRespaldo = ({ sqlite, rutaBd, dirBackups, dirMigraciones, dirUploads, dirTemporal, zip, escritorZip, resumen, aleatorio }) => {
  const bd = crearRespaldoBd({ sqlite, rutaBd, dirBackups, dirMigraciones, sha256: resumen.sha256 });
  return {
    copiarBd: (nombre) => bd.copiarEnCaliente(nombre),
    dejarPendiente: (rutaSubida, validar) => bd.dejarPendiente(rutaSubida, validar),
    listarUploads: () => listarArchivosPlanos(path.resolve(dirUploads)),
    comprimir: (entradas, destino) => escritorZip.comprimir(entradas, destino),
    extraerUploads: async (rutaZip, renombrar) => {
      await zip.extraer(rutaZip, path.resolve(dirUploads), LIMITES_ZIP, renombrar);
    },
    rutaTemporal: (sufijo) => path.join(path.resolve(dirTemporal), `inventario-${aleatorio.uuid()}${sufijo}`),
    tamano: tamanoArchivo,
    borrar: borrarArchivo,
    sha256: resumen.sha256Archivo,
  };
};
