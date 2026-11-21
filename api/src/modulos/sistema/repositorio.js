// @ts-check
// File-system adapter for operator diagnostics: free disk space, database size and kept backups.
import { readdir, stat, statfs } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NOMBRE_STAGING } from '#plataforma/db/respaldo.js';

/** Hot copies written by GET /api/backup (`inventario-<marca>.db`); safety copies are excluded. */
const COPIA_BD = /^inventario-.*\.db$/;

/** @param {string} ruta */
const tamanoSiExiste = async (ruta) => {
  try {
    return (await stat(ruta)).size;
  } catch {
    return 0;
  }
};

/**
 * @param {{ dirDatos: string, rutaBd: string, dirBackups: string }} p
 * @returns {import('./casos-de-uso.js').RepositorioSistema}
 */
export const crearRepositorioSistema = ({ dirDatos, rutaBd, dirBackups }) => {
  const bd = path.resolve(rutaBd);
  return {
    async disco() {
      try {
        const s = await statfs(path.resolve(dirDatos));
        return { libreBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
      } catch {
        return null; // unsupported file system or permission model: report "unknown"
      }
    },

    async tamanoBaseDatos() {
      const tamanos = await Promise.all([bd, `${bd}-wal`].map(tamanoSiExiste));
      return tamanos.reduce((a, b) => a + b, 0);
    },

    async backups() {
      /** @type {string[]} */
      let nombres = [];
      try {
        nombres = (await readdir(path.resolve(dirBackups))).filter((n) => COPIA_BD.test(n));
      } catch {
        return { cantidad: 0, bytes: 0, ultimo: null };
      }
      let bytes = 0;
      /** @type {{ fecha: string, archivo: string } | null} */
      let ultimo = null;
      let ultimoMs = -1;
      for (const nombre of nombres) {
        try {
          const s = await stat(path.join(path.resolve(dirBackups), nombre));
          if (!s.isFile()) continue;
          bytes += s.size;
          if (s.mtimeMs > ultimoMs) {
            ultimoMs = s.mtimeMs;
            ultimo = { fecha: s.mtime.toISOString(), archivo: nombre };
          }
        } catch {
          /* removed while listing */
        }
      }
      return { cantidad: nombres.length, bytes, ultimo };
    },

    async restauracionPendiente() {
      return existsSync(path.join(path.dirname(bd), NOMBRE_STAGING));
    },
  };
};
