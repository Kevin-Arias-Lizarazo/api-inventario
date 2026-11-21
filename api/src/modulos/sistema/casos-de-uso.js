// @ts-check
// GET /api/sistema/estado: read-only operator diagnostics. Never exposes paths, secrets or tokens.
import { avisosDeEstado } from './dominio.js';

/** @typedef {import('./dominio.js').EstadoSistema} EstadoSistema */

/**
 * @typedef {{
 *   disco: () => Promise<import('./dominio.js').Disco | null>,
 *   tamanoBaseDatos: () => Promise<number>,
 *   backups: () => Promise<import('./dominio.js').ResumenBackups>,
 *   restauracionPendiente: () => Promise<boolean>,
 * }} RepositorioSistema
 */

/**
 * @typedef {{
 *   repo: RepositorioSistema,
 *   version: string,
 *   iniciadoEn: Date,
 *   ahora: () => Date,
 *   instalacionPendiente: () => boolean,
 *   ultimaRestauracion: import('./dominio.js').ResultadoRestauracion | null,
 *   seguridad: () => import('./dominio.js').SeguridadSistema,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosSistema = ({ repo, version, iniciadoEn, ahora, instalacionPendiente, ultimaRestauracion, seguridad }) => ({
  /** @returns {Promise<EstadoSistema>} */
  async estado() {
    const [disco, baseDatosBytes, backups, restauracionPendiente] = await Promise.all([
      repo.disco(), repo.tamanoBaseDatos(), repo.backups(), repo.restauracionPendiente(),
    ]);
    const momento = ahora();
    const postura = seguridad();
    return {
      version,
      iniciadoEn: iniciadoEn.toISOString(),
      segundosEncendido: Math.max(0, Math.floor((momento.getTime() - iniciadoEn.getTime()) / 1000)),
      instalacionPendiente: instalacionPendiente(),
      restauracionPendiente,
      ultimaRestauracion,
      baseDatosBytes,
      disco,
      backups,
      seguridad: postura,
      avisos: avisosDeEstado({ ahora: momento, disco, backups, restauracionPendiente, ultimaRestauracion, seguridad: postura }),
    };
  },
});

/** @typedef {ReturnType<typeof crearCasosSistema>} CasosSistema */
