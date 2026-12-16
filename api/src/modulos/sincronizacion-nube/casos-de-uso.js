// @ts-check
// S7 activation and S8 pending-view use cases. Ports are injected; HTTP and files stay in adapters.
import { conflicto, invalido } from '#nucleo/errores.js';

/** @typedef {import('./estado.js').EstadoEmisor} EstadoEmisor */
/** @typedef {import('#dependencias/contratos.js').ClienteNube} ClienteNube */

/** @typedef {import('./notificacion.js').LocalDivergencia} LocalDivergencia */

/**
 * @typedef {{
 *   activa: () => Promise<boolean>,
 *   guardarCredencial: (credencial: string) => Promise<void>,
 *   obtenerIdentificador: () => Promise<string>,
 * }} CustodiaNube
 */

/**
 * @typedef {{
 *   resumenPendientes: () => { cantidad: number, masAntiguoEn: string | null },
 * }} ColaPendientes
 */

/**
 * @typedef {{
 *   leer: () => EstadoEmisor,
 *   guardar: (cambios: { reintentarHasta?: string | null }) => EstadoEmisor,
 * }} EstadoPendientesPort
 */

/** @typedef {{ reanudar: () => EstadoEmisor }} EmisorReanudable */

/**
 * @typedef {{
 *   pendientes: number,
 *   masAntiguoEn: string | null,
 *   antiguedadMasAntiguaSeg: number | null,
 *   emisor: {
 *     estado: 'activo' | 'esperando' | 'pausado',
 *     pausado: boolean,
 *     motivo: string | null,
 *     reintentarHasta: string | null,
 *     desdeSeq: number | null,
 *     actualizadoEn: string | null,
 *     notificacionPendiente: boolean,
 *   },
 *   recomendacion: string,
 * }} ResumenPendientes
 */

export const RECOMENDACION_SOPORTE = 'Se recomienda comunicar con soporte.';

/** @param {unknown} valor @returns {valor is Record<string, unknown>} */
const esObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/**
 * @param {{
 *   cliente: ClienteNube,
 *   custodia: CustodiaNube,
 *   cola: ColaPendientes,
 *   estado: EstadoPendientesPort,
 *   emisor: EmisorReanudable,
 *   reloj: { ahora: () => Date },
 *   etiquetaPorDefecto?: string,
 *   proceso?: { ejecutarAhora: () => Promise<unknown> } | null,
 *   cargaInicial?: { ejecutar: () => unknown } | null,
 * }} deps
 */
export const crearCasosSincronizacion = ({
  cliente,
  custodia,
  cola,
  estado,
  emisor,
  reloj,
  etiquetaPorDefecto = 'api-inventario',
  proceso = null,
  cargaInicial = null,
}) => {
  let activacionEnCurso = false;

  /** @returns {ResumenPendientes} */
  const pendientes = () => {
    const ahora = reloj.ahora();
    const { cantidad, masAntiguoEn } = cola.resumenPendientes();
    const creadoMs = masAntiguoEn === null ? NaN : Date.parse(masAntiguoEn);
    const antiguedadMasAntiguaSeg = Number.isFinite(creadoMs)
      ? Math.max(0, Math.floor((ahora.getTime() - creadoMs) / 1000))
      : null;
    const actual = estado.leer();
    const esperaVigente = actual.reintentarHasta !== null
      && Date.parse(actual.reintentarHasta) > ahora.getTime();
    const estadoEmisor = actual.pausado ? 'pausado' : esperaVigente ? 'esperando' : 'activo';
    const notificacionPendiente = esObjeto(actual.detalle) && actual.detalle.notificacionPendiente === true;
    return {
      pendientes: cantidad,
      masAntiguoEn,
      antiguedadMasAntiguaSeg,
      emisor: {
        estado: estadoEmisor,
        pausado: actual.pausado,
        motivo: actual.motivo,
        reintentarHasta: actual.reintentarHasta,
        desdeSeq: actual.desdeSeq,
        actualizadoEn: actual.actualizadoEn,
        notificacionPendiente,
      },
      recomendacion: RECOMENDACION_SOPORTE,
    };
  };

  return {
    /**
     * Activates this installation in the cloud (S7): refuses while a credential already exists,
     * sends the local machine identifier and never returns the received credential.
     * @param {{ token: string, etiqueta?: string }} cmd
     * @returns {Promise<{ instalacionId: string }>}
     */
    async activar({ token, etiqueta }) {
      if (activacionEnCurso) throw conflicto('La activación ya está en curso');
      if (await custodia.activa()) throw conflicto('La instalación ya está activada en la nube');
      if (typeof token !== 'string' || token.trim() === '') throw invalido('El token de activación es obligatorio');
      const etiquetaFinal = typeof etiqueta === 'string' && etiqueta.trim() !== ''
        ? etiqueta.trim()
        : etiquetaPorDefecto;
      activacionEnCurso = true;
      try {
        const identificador = await custodia.obtenerIdentificador();
        /** @type {import('#dependencias/contratos.js').ResultadoActivacion} */
        let resultado;
        try {
          resultado = await cliente.activarInstalacion({ token: token.trim(), etiqueta: etiquetaFinal, identificador });
        } catch (error) {
          const codigo = typeof error === 'object' && error !== null && 'codigo' in error
            ? String(error.codigo)
            : 'error-aviso';
          if (codigo === 'NUBE_RED') throw invalido('No se pudo contactar con la nube');
          throw invalido('No se pudo completar la activación');
        }
        if (resultado.tipo === 'activada') {
          await custodia.guardarCredencial(resultado.credencial);
          if (cargaInicial) await cargaInicial.ejecutar();
          return { instalacionId: resultado.instalacionId };
        }
        if (resultado.tipo === 'conflicto') {
          throw conflicto(resultado.mensaje || 'La instalación ya está activada en la nube');
        }
        if (resultado.tipo === 'no-autorizado') {
          throw invalido(resultado.mensaje || 'Token de arranque invalido');
        }
        throw invalido(resultado.mensaje || 'No se pudo completar la activación');
      } finally {
        activacionEnCurso = false;
      }
    },

    pendientes,

    /** ADMIN resume: clears the pause and the divergence cursor; next tick revalidates with the cloud. */
    reanudar() {
      emisor.reanudar();
      return pendientes();
    },

    /** ADMIN retry: clears a Retry-After wait and forces one attempt without waiting for the timer. */
    reintentar() {
      estado.guardar({ reintentarHasta: null });
      if (proceso) {
        void Promise.resolve().then(() => proceso.ejecutarAhora()).catch(() => {});
      }
      return pendientes();
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosSincronizacion>} CasosSincronizacion */
