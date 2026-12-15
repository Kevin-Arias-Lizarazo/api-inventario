// @ts-check
// S1/S2/S4 cloud URL configuration use cases (T1): persistence in an injected DATA_DIR/nube-url
// file, effective startup value precedence env > file > empty, and restart flag. The parent wires
// it in main.js with the path and the startup values; this module never imports config.
import { invalido } from '#nucleo/errores.js';
import {
  borrarUrlNubeArchivo,
  esUrlNubeValida,
  guardarUrlNubeArchivo,
  leerUrlNubeArchivo,
  normalizarUrlNube,
} from './archivo-configuracion.js';

export const MENSAJE_GUARDADO = 'Se guardó la URL de la nube. Reinicie el servidor local para aplicarla';
export const MENSAJE_BORRADO = 'Se borró la URL de la nube. Reinicie el servidor local para aplicarla';
export const MENSAJE_URL_INVALIDA = 'La URL de la nube no es válida';

/** @typedef {'entorno' | 'archivo' | 'nada'} OrigenUrlNube */
/**
 * @typedef {{
 *   nubeUrl: string,
 *   nubeUrlOrigen: OrigenUrlNube,
 *   reinicioRequerido: boolean,
 * }} ConfiguracionNube
 */

/**
 * @param {{ archivoUrl: string, urlEntorno?: string, urlEfectiva: string }} deps
 * archivoUrl: injected path of DATA_DIR/nube-url.
 * urlEntorno: normalized NUBE_URL from the environment (empty when unset).
 * urlEfectiva: effective base URL this process started with (config.nubeUrl).
 */
export const crearCasosConfiguracion = ({ archivoUrl, urlEntorno = '', urlEfectiva }) => {
  if (typeof archivoUrl !== 'string' || archivoUrl.trim() === '') {
    throw new TypeError('archivoUrl: es obligatorio');
  }
  if (typeof urlEfectiva !== 'string') {
    throw new TypeError('urlEfectiva: es obligatorio');
  }
  const entorno = normalizarUrlNube(urlEntorno);
  const efectiva = normalizarUrlNube(urlEfectiva);
  /** @type {OrigenUrlNube} */
  const origen = entorno !== '' ? 'entorno' : efectiva !== '' ? 'archivo' : 'nada';

  /** @returns {Promise<ConfiguracionNube>} */
  const configuracion = async () => {
    const guardada = await leerUrlNubeArchivo(archivoUrl);
    const reinicioRequerido = origen === 'entorno'
      ? guardada !== '' && guardada !== efectiva
      : guardada !== efectiva;
    return { nubeUrl: efectiva, nubeUrlOrigen: origen, reinicioRequerido };
  };

  return {
    configuracion,

    /**
     * Saves a normalized URL or deletes the stored one with null. Never touches the credential.
     * @param {{ nubeUrl: string | null }} cmd
     * @returns {Promise<{ mensaje: string }>}
     */
    async guardar({ nubeUrl }) {
      if (nubeUrl === null) {
        await borrarUrlNubeArchivo(archivoUrl);
        return { mensaje: MENSAJE_BORRADO };
      }
      if (typeof nubeUrl !== 'string' || !esUrlNubeValida(nubeUrl)) {
        throw invalido(MENSAJE_URL_INVALIDA, 'URL_NUBE_INVALIDA');
      }
      await guardarUrlNubeArchivo(archivoUrl, normalizarUrlNube(nubeUrl));
      return { mensaje: MENSAJE_GUARDADO };
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosConfiguracion>} CasosConfiguracion */
