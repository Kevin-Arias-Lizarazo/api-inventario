// @ts-check
// Port of Java BackupAplicacion. Every operation is audited with the SHA-256 of the file
// involved (download, uploads export, restore, uploads restore), including rejected restores.
// Files are always handled on disk (streamed), never whole in memory.
import { ErrorDominio, invalido } from '#nucleo/errores.js';
import {
  NOMBRE_DESCARGA_BD, RUTA_ZIP_INVALIDA, marcaArchivo, nombreCopiaBd, nombreZipUploads,
  validarInspeccion, nombreEnUploads, mensajeDe,
} from './dominio.js';

/** @typedef {import('./dominio.js').InspeccionBackup} InspeccionBackup */
/** @typedef {import('./dominio.js').Descarga} Descarga */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * @typedef {{
 *   copiarBd: (nombre: string) => Promise<string>,
 *   dejarPendiente: (rutaSubida: string, validar: (i: InspeccionBackup) => void) => Promise<void>,
 *   listarUploads: () => Promise<{ nombre: string, ruta: string }[]>,
 *   comprimir: (entradas: { nombre: string, ruta: string }[], destino: string) => Promise<void>,
 *   extraerUploads: (rutaZip: string, renombrar: (nombre: string) => string | null) => Promise<void>,
 *   rutaTemporal: (sufijo: string) => string,
 *   rutaBackupUploads: (nombre: string) => Promise<string>,
 *   tamano: (ruta: string) => Promise<number>,
 *   borrar: (ruta: string) => Promise<void>,
 *   sha256: (ruta: string) => Promise<string>,
 * }} RepositorioRespaldo
 */

/**
 * @typedef {{
 *   repo: RepositorioRespaldo,
 *   ahoraLocal: () => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 * }} Puertos
 */

const TIPO = 'backup';

/** @param {Puertos} p */
export const crearCasosRespaldo = ({ repo, ahoraLocal, transaccion, auditor }) => {
  /**
   * @param {ContextoAuditoria} ctx
   * @param {string} accion
   * @param {Record<string, unknown>} despues
   * @param {{ motivo?: string | null, resultado?: string }} [extra]
   */
  const auditar = (ctx, accion, despues, extra = {}) =>
    transaccion(() => auditor.registrar(ctx, { accion, entidad: { tipo: TIPO, id: null }, despues, ...extra }));

  /**
   * Size of an uploaded temp file; missing or empty -> 0.
   * @param {string | null} ruta
   */
  const tamanoSubida = async (ruta) => (ruta ? await repo.tamano(ruta).catch(() => 0) : 0);

  return {
    /**
     * GET /api/backup: hot copy into the backups directory (kept, as in Java) and streamed back.
     * @param {ContextoAuditoria} ctx
     * @returns {Promise<Descarga>}
     */
    async descargar(ctx) {
      const nombre = nombreCopiaBd(marcaArchivo(ahoraLocal()));
      /** @type {string} */
      let ruta;
      try {
        ruta = await repo.copiarBd(nombre);
      } catch (e) {
        throw invalido(`No se pudo crear el backup: ${mensajeDe(e)}`);
      }
      const [sha256, bytes] = await Promise.all([repo.sha256(ruta), repo.tamano(ruta)]);
      auditar(ctx, 'backup.descargar', { archivo: nombre, sha256, bytes });
      return { ruta, nombreDescarga: NOMBRE_DESCARGA_BD, borrar: false };
    },

    /**
     * POST /api/backup/exportar-uploads: ZIP of the regular files at the top of the uploads dir,
     * kept in dirUploadsBackups (persistent, mode 0600) and streamed back.
     * @param {ContextoAuditoria} ctx
     * @returns {Promise<Descarga>}
     */
    async exportarUploads(ctx) {
      const nombreDescarga = nombreZipUploads(marcaArchivo(ahoraLocal()));
      const destino = await repo.rutaBackupUploads(nombreDescarga);
      try {
        await repo.comprimir(await repo.listarUploads(), destino);
      } catch (e) {
        await repo.borrar(destino);
        throw invalido(`No se pudo crear el backup de uploads: ${mensajeDe(e)}`);
      }
      const [sha256, bytes] = await Promise.all([repo.sha256(destino), repo.tamano(destino)]);
      auditar(ctx, 'backup.exportar-uploads', { archivo: nombreDescarga, sha256, bytes });
      return { ruta: destino, nombreDescarga, borrar: false };
    },

    /**
     * Validates an uploaded database and leaves it pending for the next start. Raw Java messages
     * (the HTTP route adds "No se pudo leer el archivo: "; installation uses them as they are).
     * @param {string | null} ruta temp file of the upload
     * @param {ContextoAuditoria} ctx
     */
    async restaurar(ruta, ctx) {
      const bytes = await tamanoSubida(ruta);
      if (!ruta || bytes === 0) throw invalido('Archivo de backup vacío');
      const sha256 = await repo.sha256(ruta);
      try {
        await repo.dejarPendiente(ruta, validarInspeccion);
      } catch (e) {
        const motivo = e instanceof ErrorDominio ? e.message : `No se pudo preparar la restauración: ${mensajeDe(e)}`;
        auditar(ctx, 'backup.restaurar', { sha256, bytes, estado: 'rechazado' }, { motivo, resultado: 'RECHAZADO' });
        throw e instanceof ErrorDominio ? e : invalido(motivo);
      }
      auditar(ctx, 'backup.restaurar', { sha256, bytes, estado: 'pendiente' }, { motivo: 'Se aplicará al reiniciar el servicio' });
    },

    /**
     * POST /api/backup/restaurar-uploads: extracts the ZIP over the uploads directory.
     * @param {string | null} ruta temp file of the upload
     * @param {ContextoAuditoria} ctx
     */
    async restaurarUploads(ruta, ctx) {
      const bytes = await tamanoSubida(ruta);
      if (!ruta || bytes === 0) throw invalido('Archivo ZIP vacío');
      const sha256 = await repo.sha256(ruta);
      try {
        await repo.extraerUploads(ruta, nombreEnUploads);
      } catch (e) {
        const motivo = mensajeDe(e) === RUTA_ZIP_INVALIDA ? RUTA_ZIP_INVALIDA : `No se pudo restaurar uploads: ${mensajeDe(e)}`;
        auditar(ctx, 'backup.restaurar-uploads', { sha256, bytes }, { motivo, resultado: 'RECHAZADO' });
        throw invalido(motivo);
      }
      auditar(ctx, 'backup.restaurar-uploads', { sha256, bytes });
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosRespaldo>} CasosRespaldo */
