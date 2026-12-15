// @ts-check
// S6 periodic emitter process: a 5 s in-process timer (never cron or a registered service, regla 3.1)
// that only starts when NUBE_SYNC_HABILITADA is true. Each tick runs one emitter attempt; a paused
// divergence fires the N5 notice to the cloud without blocking the tick and records the pending
// notice in the persisted emitter state until the call settles.
import { construirAvisoDivergencia } from './notificacion.js';

/** @typedef {import('./emisor.js').ResultadoEmisor} ResultadoEmisor */
/** @typedef {import('./emisor.js').EstadoEmisorPort} EstadoEmisorPort */
/** @typedef {import('./notificacion.js').AvisoDivergenciaNube} AvisoDivergenciaNube */

export const INTERVALO_EMISOR_MS = 5_000;

/**
 * @typedef {import('#dependencias/contratos.js').ClienteNube & {
 *   notificarDivergencia?: (aviso: AvisoDivergenciaNube) => Promise<unknown>,
 * }} ClienteNubeNotificable
 */

/**
 * @typedef {{
 *   setInterval: (fn: () => void, ms: number) => { unref?: () => void } | unknown,
 *   clearInterval: (id: unknown) => void,
 * }} Temporizador
 */

/** @type {Temporizador} */
const TEMPORIZADOR_GLOBAL = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(/** @type {NodeJS.Timeout} */ (id)),
};

/** @type {import('./emisor.js').RegistroMinimo} */
const REGISTRO_NULO = { warn() {} };

/**
 * @param {{
 *   habilitada: boolean,
 *   emisor: { procesarUnaVez: () => Promise<ResultadoEmisor> },
 *   estado: EstadoEmisorPort,
 *   cliente?: ClienteNubeNotificable,
 *   reloj: { ahoraIso: () => string },
 *   registro?: import('./emisor.js').RegistroMinimo,
 *   intervaloMs?: number,
 *   temporizador?: Temporizador,
 * }} deps
 */
export const crearProcesoEmisor = ({
  habilitada,
  emisor,
  estado,
  cliente,
  reloj,
  registro = REGISTRO_NULO,
  intervaloMs = INTERVALO_EMISOR_MS,
  temporizador = TEMPORIZADOR_GLOBAL,
}) => {
  if (typeof habilitada !== 'boolean') throw new TypeError('habilitada: debe ser booleano');
  if (!Number.isSafeInteger(intervaloMs) || intervaloMs < 1) {
    throw new TypeError('intervaloMs: debe ser un entero mayor o igual que 1');
  }

  /** @type {unknown} */
  let idTemporizador = null;
  let ejecutando = false;

  /**
   * Updates the divergence notice flag only while the same divergence is still paused.
   * @param {Record<string, unknown>} base
   * @param {boolean} pendiente
   */
  const fijarPendiente = (base, pendiente) => {
    try {
      const actual = estado.leer();
      if (!actual.pausado || actual.motivo !== 'divergencia') return;
      const detalleActual = actual.detalle ?? {};
      if (JSON.stringify(detalleActual.esperado ?? null) !== JSON.stringify(base.esperado ?? null)) return;
      if (JSON.stringify(detalleActual.local ?? null) !== JSON.stringify(base.local ?? null)) return;
      estado.guardar({ detalle: { ...detalleActual, notificacionPendiente: pendiente } });
    } catch (error) {
      registro.warn({ err: error }, 'no se pudo actualizar el aviso pendiente de divergencia');
    }
  };

  /** @param {ResultadoEmisor} resultado */
  const avisarDivergencia = (resultado) => {
    const detalle = resultado.detalle ?? null;
    if (detalle === null) return;
    const aviso = construirAvisoDivergencia({ detalle, ocurridoEn: reloj.ahoraIso() });
    fijarPendiente(detalle, true);
    const notificar = cliente?.notificarDivergencia;
    if (typeof notificar !== 'function') {
      registro.warn(
        { motivo: 'divergencia', notificacionPendiente: true },
        'el cliente de la nube no ofrece el aviso de divergencia; queda pendiente',
      );
      return;
    }
    void Promise.resolve()
      .then(() => notificar.call(cliente, aviso))
      .then(() => { fijarPendiente(detalle, false); })
      .catch((error) => {
        const codigo = typeof error === 'object' && error !== null && 'codigo' in error
          ? String(error.codigo)
          : 'error-aviso';
        registro.warn(
          { motivo: 'divergencia', codigo, notificacionPendiente: true },
          'no se pudo avisar la divergencia a la nube; queda pendiente',
        );
      });
  };

  const ejecutarAhora = async () => {
    if (ejecutando) return null;
    ejecutando = true;
    try {
      const resultado = await emisor.procesarUnaVez();
      if (resultado.accion === 'pausar' && resultado.motivo === 'divergencia') avisarDivergencia(resultado);
      return resultado;
    } catch (error) {
      registro.warn({ err: error }, 'fallo inesperado del emisor de sincronización');
      return null;
    } finally {
      ejecutando = false;
    }
  };

  const activo = () => idTemporizador !== null;

  const iniciar = () => {
    if (!habilitada || idTemporizador !== null) return activo();
    idTemporizador = temporizador.setInterval(() => { void ejecutarAhora(); }, intervaloMs);
    const programado = /** @type {{ unref?: () => void } | null} */ (idTemporizador);
    if (programado && typeof programado.unref === 'function') programado.unref();
    return true;
  };

  const detener = () => {
    if (idTemporizador === null) return;
    temporizador.clearInterval(idTemporizador);
    idTemporizador = null;
  };

  iniciar();

  return { activo, iniciar, detener, ejecutarAhora };
};
