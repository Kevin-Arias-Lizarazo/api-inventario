// @ts-check
// Operator diagnostics: pure rules that turn the raw system state into actionable notices (Spanish UI copy).

/**
 * @typedef {{ libreBytes: number, totalBytes: number }} Disco
 * @typedef {{ fecha: string, archivo: string }} Backup
 * @typedef {{ cantidad: number, bytes: number, ultimo: Backup | null }} ResumenBackups
 * @typedef {{ aplicada: boolean, motivo: string | null }} ResultadoRestauracion
 *
 * Security posture, never values: where the signing key comes from, whether a proxy is trusted,
 * how many CORS origins are allowed, and whether forwarded requests arrive without TRUST_PROXY.
 * @typedef {{
 *   perfil: 'on-premise' | 'servidor',
 *   claveFirma: 'generada' | 'entorno',
 *   proxyConfiable: boolean,
 *   origenesCors: number,
 *   proxySinConfigurar: boolean,
 * }} SeguridadSistema
 *
 * @typedef {{
 *   version: string,
 *   iniciadoEn: string,
 *   segundosEncendido: number,
 *   instalacionPendiente: boolean,
 *   restauracionPendiente: boolean,
 *   ultimaRestauracion: ResultadoRestauracion | null,
 *   baseDatosBytes: number,
 *   disco: Disco | null,
 *   backups: ResumenBackups,
 *   seguridad: SeguridadSistema,
 *   avisos: string[],
 * }} EstadoSistema
 */

/** Free space below this many bytes, or below the fraction, raises a notice. */
export const DISCO_MINIMO_BYTES = 1024 * 1024 * 1024;
export const DISCO_MINIMO_FRACCION = 0.1;
/** A backup older than this many days raises a notice. */
export const DIAS_MAXIMOS_SIN_BACKUP = 7;

const MS_DIA = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;

/**
 * Actionable notices for the operator, most urgent first.
 * @param {{
 *   ahora: Date,
 *   disco: Disco | null,
 *   backups: ResumenBackups,
 *   restauracionPendiente: boolean,
 *   ultimaRestauracion: ResultadoRestauracion | null,
 *   seguridad?: SeguridadSistema | null,
 * }} e
 * @returns {string[]}
 */
export const avisosDeEstado = ({ ahora, disco, backups, restauracionPendiente, ultimaRestauracion, seguridad = null }) => {
  /** @type {string[]} */
  const avisos = [];
  if (seguridad?.proxySinConfigurar) {
    avisos.push('Llegan peticiones reenviadas por un proxy (cabecera X-Forwarded-For) pero TRUST_PROXY está vacío: '
      + 'todos los usuarios comparten la IP del proxy y 30 claves fallidas bloquean el login de todos. '
      + 'Si usa un proxy inverso, ponga su IP en TRUST_PROXY (el registro del servidor la muestra como ipProxy) y reinicie. '
      + 'Si no usa proxy, alguien envía esa cabecera a mano: no cambie nada.');
  }
  if (ultimaRestauracion && !ultimaRestauracion.aplicada) {
    avisos.push(`La última restauración no se aplicó: ${ultimaRestauracion.motivo ?? 'motivo desconocido'}. Revise el archivo y vuelva a intentarlo.`);
  }
  if (restauracionPendiente) {
    avisos.push('Hay una restauración validada esperando: reinicie el servicio para aplicarla.');
  }
  if (disco && disco.totalBytes > 0
    && (disco.libreBytes < DISCO_MINIMO_BYTES || disco.libreBytes / disco.totalBytes < DISCO_MINIMO_FRACCION)) {
    avisos.push(`Queda poco espacio en disco (${Math.floor(disco.libreBytes / MB)} MB libres). Libere espacio o mueva backups antiguos fuera del equipo.`);
  }
  if (!backups.ultimo) {
    avisos.push('Todavía no hay ningún backup. Descargue uno ahora y guárdelo fuera del equipo.');
  } else {
    const dias = Math.floor((ahora.getTime() - Date.parse(backups.ultimo.fecha)) / MS_DIA);
    if (dias >= DIAS_MAXIMOS_SIN_BACKUP) {
      avisos.push(`El último backup tiene ${dias} días. Descargue uno nuevo.`);
    }
  }
  return avisos;
};
