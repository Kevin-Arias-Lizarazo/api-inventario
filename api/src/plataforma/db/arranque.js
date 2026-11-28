// @ts-check
// Startup sequence of the main database, run by main.js right after the pending-restore swap:
//   open -> copy before migrating, only when migrations are pending (C30) -> migrate
//   -> if that fails right after a restore swap: put the previous database back, log it in
//      Spanish and prepare that one instead (C03); main.js records backup.restauracion_fallida.
// A restore never leaves the service unable to start. Without a good copy nothing is migrated.
// The canonical auditoria triggers are ensured afterwards (integridad.js), with the audit trail
// already open so the repair is audited in the same transaction.
import { copiarAntesDeMigrar, volverABaseAnterior } from './respaldo.js';
import { compararVersiones, leerMigraciones, leerVersiones, migracionesPendientes, migrar } from './migrador.js';

/** Startup problem the operator has to fix; main.js prints only its Spanish message. */
export class ErrorArranque extends Error {
  /**
   * @param {string} mensaje Spanish and actionable
   * @param {unknown} [causa]
   */
  constructor(mensaje, causa) {
    super(mensaje, { cause: causa });
    this.name = 'ErrorArranque';
  }
}

/**
 * A restore swapped in at startup and rolled back because its database could not be prepared.
 * @typedef {{ sha256: string | null, copiaAnterior: string, error: string }} Reversion
 */

/**
 * @typedef {{
 *   restauracion: import('./respaldo.js').ResultadoRestauracion | null,
 *   rutaBd: string,
 *   dirBackups: string,
 *   dirMigraciones: string,
 *   marcaTiempo: string,
 *   abrir: () => import('./conexion.js').BasesDeDatos,
 *   reloj: { ahoraIso: () => string },
 *   registro: import('#dependencias/contratos.js').Registro,
 *   migrar?: (sqlite: import('better-sqlite3').Database, dir: string, reloj: { ahoraIso: () => string }) => string[],
 * }} OpcionesArranque
 * abrir: opens both databases (abrirBasesDeDatos). migrar: injectable for tests (default: the migrator).
 */

/**
 * @typedef {{
 *   bases: import('./conexion.js').BasesDeDatos,
 *   aplicadas: string[],
 *   copiaMigracion: string | null,
 *   reversion: Reversion | null,
 * }} BaseDeDatosPreparada
 */

/** @param {unknown} e */
const mensajeDe = (e) => (e instanceof Error ? e.message : String(e));

/**
 * False for the empty file of a first start: there is nothing to protect before migrating it.
 * @param {import('better-sqlite3').Database} sqlite
 */
const tieneTablas = (sqlite) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' LIMIT 1").get();

/**
 * C30 + migrations on the open main database. Right after a restore swap, versions this app does
 * not have also fail (the migrator ignores them; the upload was checked against the version that
 * was running then, which may not be this one).
 * @param {import('better-sqlite3').Database} sqlite
 * @param {OpcionesArranque} o
 * @param {boolean} trasRestaurar
 * @returns {Promise<{ aplicadas: string[], copia: string | null }>}
 */
const copiarYMigrar = async (sqlite, o, trasRestaurar) => {
  if (trasRestaurar) {
    const { desconocidas } = compararVersiones(leerVersiones(sqlite), leerMigraciones(o.dirMigraciones));
    if (desconocidas.length) {
      throw new Error(`La base restaurada es de una versión más nueva o distinta de la aplicación (${desconocidas.join(', ')})`);
    }
  }
  const pendientes = migracionesPendientes(sqlite, o.dirMigraciones);
  /** @type {string | null} */
  let copia = null;
  if (pendientes.length && tieneTablas(sqlite)) {
    try {
      copia = await copiarAntesDeMigrar({
        sqlite, dirBackups: o.dirBackups, version: pendientes[pendientes.length - 1], marcaTiempo: o.marcaTiempo,
      });
    } catch (err) {
      throw new ErrorArranque(
        `No se pudo crear la copia de seguridad previa a la migración en ${o.dirBackups} (${mensajeDe(err)}). `
          + 'No se aplicó ninguna migración. Revise el espacio libre y los permisos de esa carpeta y vuelva a iniciar el servicio.',
        err,
      );
    }
    o.registro.info({ copia, pendientes }, 'Copia de seguridad previa a la migración creada');
  }
  return { aplicadas: (o.migrar ?? migrar)(sqlite, o.dirMigraciones, o.reloj), copia };
};

/** @param {import('./conexion.js').BasesDeDatos | null} bases */
const cerrarSinFallar = (bases) => {
  try {
    bases?.cerrar();
  } catch {
    // Already closed or never fully opened: nothing else to release.
  }
};

/**
 * Opens the databases and leaves the main one migrated (see the file header).
 * @param {OpcionesArranque} o
 * @returns {Promise<BaseDeDatosPreparada>}
 */
export const prepararBaseDeDatos = async (o) => {
  const swap = o.restauracion?.aplicada ? o.restauracion : null;
  /** @type {import('./conexion.js').BasesDeDatos | null} */
  let bases = null;
  try {
    bases = o.abrir();
    const r = await copiarYMigrar(bases.sqlite, o, swap != null);
    return { bases, aplicadas: r.aplicadas, copiaMigracion: r.copia, reversion: null };
  } catch (err) {
    cerrarSinFallar(bases);
    const copiaAnterior = swap?.copiaAnterior;
    if (!swap || !copiaAnterior) throw err;
    if (swap.copiaAnteriorValida === false) {
      o.registro.error(
        { error: mensajeDe(err), copiaAnterior },
        'La base de datos restaurada no se pudo preparar y la base anterior estaba dañada; no se puede volver atrás automáticamente',
      );
      throw new ErrorArranque(
        'La base de datos restaurada no se pudo preparar y la base anterior estaba dañada, así que no se puede volver atrás automáticamente. '
          + 'La base restaurada y la copia de la base dañada se conservan; intervenga a mano y vuelva a iniciar el servicio.',
        err,
      );
    }
    o.registro.error(
      { error: mensajeDe(err), copiaAnterior },
      'La base de datos restaurada no se pudo preparar; se vuelve a la base de datos anterior a la restauración',
    );
    try {
      await volverABaseAnterior(o.rutaBd, copiaAnterior);
    } catch (errCopia) {
      throw new ErrorArranque(
        `No se pudo volver a la base de datos anterior a la restauración (${mensajeDe(errCopia)}). `
          + `Su copia está en ${copiaAnterior}: restáurela a mano y vuelva a iniciar el servicio.`,
        errCopia,
      );
    }
    /** @type {import('./conexion.js').BasesDeDatos | null} */
    let anteriores = null;
    try {
      anteriores = o.abrir();
      const r = await copiarYMigrar(anteriores.sqlite, o, false);
      o.registro.warn(
        { copiaAnterior },
        'Restauración revertida: el servicio sigue con la base de datos anterior. Revise el backup antes de volver a restaurarlo.',
      );
      return {
        bases: anteriores, aplicadas: r.aplicadas, copiaMigracion: r.copia,
        reversion: { sha256: swap.sha256, copiaAnterior, error: mensajeDe(err) },
      };
    } catch (err2) {
      cerrarSinFallar(anteriores);
      throw err2;
    }
  }
};

/**
 * Audit events of a startup restore, recorded by main.js on the database that stays:
 * backup.restaurar on the restored one, carrying the last seq/hash of the chain it replaced
 * (C04a; keys that do not end in "hash", so they are not redacted),
 * backup.restauracion_fallida on the previous one after a rollback (C03), or
 * backup.restauracion_rechazada on the current one when the staging failed the C03 inspection
 * and was renamed (kept as restaurar-pendiente.rechazado-*.db).
 * @param {import('./respaldo.js').ResultadoRestauracion | null} restauracion
 * @param {Reversion | null} reversion
 * @returns {{ accion: string, entidad: { tipo: string, id: null }, despues: Record<string, unknown>, motivo: string | null, resultado: string }[]}
 */
export const eventosRestauracion = (restauracion, reversion) => {
  if (!restauracion) return [];
  const entidad = { tipo: 'backup', id: null };
  if (reversion) {
    return [{
      accion: 'backup.restauracion_fallida',
      entidad,
      despues: { sha256: reversion.sha256, copiaAnterior: reversion.copiaAnterior, estado: 'revertida', error: reversion.error },
      motivo: 'La base restaurada no se pudo migrar al arrancar; se volvió a la base de datos anterior',
      resultado: 'FALLIDO',
    }];
  }
  if (restauracion.rechazada) {
    return [{
      accion: 'backup.restauracion_rechazada',
      entidad,
      despues: { rechazado: restauracion.rechazado, estado: 'rechazada' },
      motivo: restauracion.motivo,
      resultado: 'RECHAZADO',
    }];
  }
  return [{
    accion: 'backup.restaurar',
    entidad,
    despues: {
      sha256: restauracion.sha256,
      copiaAnterior: restauracion.copiaAnterior,
      estado: restauracion.aplicada ? 'aplicada' : 'no-aplicada',
      ultimoSeqAnterior: restauracion.cadenaAnterior?.seq ?? null,
      ultimoHashAnterior: restauracion.cadenaAnterior?.hash ?? null,
    },
    motivo: restauracion.aplicada ? 'Restauración aplicada al arranque' : restauracion.motivo,
    resultado: restauracion.aplicada ? 'OK' : 'RECHAZADO',
  }];
};
