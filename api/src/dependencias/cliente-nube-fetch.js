// @ts-check
// HTTP transport to nube-inventario over global fetch. It only classifies raw answers; the
// retry/pause policy lives in the sync module. The installation credential is read from its
// 0600 file on every request and sent only in the Authorization header (protocolo §1.2).
import { readFile } from 'node:fs/promises';

/**
 * @param {string} codigo
 * @param {string} mensaje
 * @returns {Error & { codigo: string }}
 */
const errorCliente = (codigo, mensaje) => {
  const error = /** @type {Error & { codigo: string }} */ (new Error(mensaje));
  error.codigo = codigo;
  return error;
};

/**
 * @param {unknown} valor
 * @returns {valor is Record<string, unknown>}
 */
const esObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/**
 * @param {unknown} valor
 * @returns {string}
 */
const texto = (valor) => (typeof valor === 'string' ? valor : '');

/**
 * @param {unknown} valor
 * @returns {string | null}
 */
const textoONulo = (valor) => (typeof valor === 'string' ? valor : null);

/**
 * @param {string | null} cabecera
 * @returns {number | null}
 */
const segundosRetryAfter = (cabecera) => {
  if (cabecera === null) return null;
  const limpio = cabecera.trim();
  if (!/^\d+$/.test(limpio)) return null;
  const segundos = Number(limpio);
  return Number.isSafeInteger(segundos) ? segundos : null;
};

/**
 * @param {unknown} valor
 * @returns {valor is import('./contratos.js').EsperadoNube}
 */
const esEsperado = (valor) =>
  esObjeto(valor) &&
  typeof valor.seq === 'number' &&
  Number.isInteger(valor.seq) &&
  valor.seq >= 1 &&
  typeof valor.hashPrevio === 'string';

/**
 * @param {Response} respuesta
 * @returns {Promise<Record<string, unknown>>}
 */
const leerCuerpo = async (respuesta) => {
  try {
    const datos = await respuesta.json();
    return esObjeto(datos) ? datos : {};
  } catch {
    return {};
  }
};

/**
 * @param {string} archivoCredencial
 * @returns {Promise<string>}
 */
const leerCredencial = async (archivoCredencial) => {
  let contenido;
  try {
    contenido = await readFile(archivoCredencial, 'utf8');
  } catch {
    throw errorCliente('NUBE_CREDENCIAL', 'No se pudo leer la credencial de instalación');
  }
  const credencial = contenido.trim();
  if (credencial === '') throw errorCliente('NUBE_CREDENCIAL', 'La credencial de instalación está vacía');
  return credencial;
};

/**
 * @typedef {{
 *   estado: number,
 *   cuerpo: Record<string, unknown>,
 *   retryAfter: string | null,
 * }} RespuestaHttp
 */

/**
 * @param {typeof globalThis.fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit} init
 * @returns {Promise<RespuestaHttp>}
 */
const pedir = async (fetchImpl, url, init) => {
  let respuesta;
  try {
    respuesta = await fetchImpl(url, init);
  } catch {
    throw errorCliente('NUBE_RED', 'No se pudo contactar con la nube');
  }
  return {
    estado: respuesta.status,
    cuerpo: await leerCuerpo(respuesta),
    retryAfter: respuesta.headers.get('retry-after'),
  };
};

/**
 * @param {number} estado
 * @param {Record<string, unknown>} cuerpo
 * @returns {import('./contratos.js').ResultadoInesperado}
 */
const inesperado = (estado, cuerpo) => ({ tipo: 'inesperado', estado, mensaje: texto(cuerpo.mensaje) });

/**
 * @typedef {import('./contratos.js').ResultadoInvalido
 *   | import('./contratos.js').ResultadoNoAutorizado
 *   | import('./contratos.js').ResultadoDemasiadoGrande
 *   | import('./contratos.js').ResultadoLimite
 *   | import('./contratos.js').ResultadoErrorServidor
 *   | import('./contratos.js').ResultadoNoDisponible} ResultadoErrorComun
 */

/**
 * @param {number} estado
 * @param {Record<string, unknown>} cuerpo
 * @param {string | null} retryAfter
 * @returns {ResultadoErrorComun | null}
 */
const clasificarErrorComun = (estado, cuerpo, retryAfter) => {
  const mensaje = texto(cuerpo.mensaje);
  switch (estado) {
    case 400:
      return { tipo: 'invalido', estado: 400, mensaje };
    case 401:
      return { tipo: 'no-autorizado', estado: 401, mensaje };
    case 413:
      return { tipo: 'demasiado-grande', estado: 413, mensaje };
    case 429:
      return { tipo: 'limite', estado: 429, mensaje, retryAfterSeg: segundosRetryAfter(retryAfter) };
    case 500:
      return { tipo: 'error-servidor', estado: 500, mensaje, requestId: textoONulo(cuerpo.requestId) };
    case 503:
      return { tipo: 'no-disponible', estado: 503, mensaje, requestId: textoONulo(cuerpo.requestId) };
    default:
      return null;
  }
};

/**
 * @param {number} estado
 * @param {Record<string, unknown>} cuerpo
 * @param {string | null} retryAfter
 * @returns {import('./contratos.js').ResultadoLote}
 */
const clasificarLote = (estado, cuerpo, retryAfter) => {
  if (estado === 200) {
    const { aceptadoHasta, hash, duplicado } = cuerpo;
    if (
      typeof aceptadoHasta === 'number' &&
      Number.isInteger(aceptadoHasta) &&
      typeof hash === 'string' &&
      typeof duplicado === 'boolean'
    ) {
      return { tipo: 'aceptado', estado: 200, aceptadoHasta, hash, duplicado };
    }
    return inesperado(estado, cuerpo);
  }
  if (estado === 409) {
    const esperado = cuerpo.esperado;
    if (esEsperado(esperado)) {
      return {
        tipo: 'conflicto',
        estado: 409,
        mensaje: texto(cuerpo.mensaje),
        esperado: { seq: esperado.seq, hashPrevio: esperado.hashPrevio },
      };
    }
    return inesperado(estado, cuerpo);
  }
  return clasificarErrorComun(estado, cuerpo, retryAfter) ?? inesperado(estado, cuerpo);
};

/**
 * @param {Record<string, unknown>} cuerpo
 * @returns {import('./contratos.js').EstadoNube | null}
 */
const leerEstadoRemoto = (cuerpo) => {
  const {
    ultimoSeqConfirmado,
    ultimaConfirmacion,
    ultimoSeqAplicado,
    pendientesAplicar,
    ultimoErrorAplicacion,
    versionEsquemaSoportada,
  } = cuerpo;
  if (
    typeof ultimoSeqConfirmado !== 'number' ||
    typeof ultimoSeqAplicado !== 'number' ||
    typeof pendientesAplicar !== 'number'
  ) {
    return null;
  }
  if (ultimaConfirmacion !== null && typeof ultimaConfirmacion !== 'string') return null;
  if (!Array.isArray(versionEsquemaSoportada)) return null;
  /** @type {number[]} */
  const versiones = [];
  for (const version of versionEsquemaSoportada) {
    if (typeof version !== 'number') return null;
    versiones.push(version);
  }
  /** @type {{ seq: number, mensaje: string, fecha: string } | null} */
  let errorAplicacion = null;
  if (ultimoErrorAplicacion !== null) {
    if (
      !esObjeto(ultimoErrorAplicacion) ||
      typeof ultimoErrorAplicacion.seq !== 'number' ||
      typeof ultimoErrorAplicacion.mensaje !== 'string' ||
      typeof ultimoErrorAplicacion.fecha !== 'string'
    ) {
      return null;
    }
    errorAplicacion = {
      seq: ultimoErrorAplicacion.seq,
      mensaje: ultimoErrorAplicacion.mensaje,
      fecha: ultimoErrorAplicacion.fecha,
    };
  }
  return {
    ultimoSeqConfirmado,
    ultimaConfirmacion: textoONulo(ultimaConfirmacion),
    ultimoSeqAplicado,
    pendientesAplicar,
    ultimoErrorAplicacion: errorAplicacion,
    versionEsquemaSoportada: versiones,
  };
};

/**
 * @param {number} estado
 * @param {Record<string, unknown>} cuerpo
 * @param {string | null} retryAfter
 * @returns {import('./contratos.js').ResultadoEstadoNube}
 */
const clasificarEstado = (estado, cuerpo, retryAfter) => {
  if (estado === 200) {
    const remoto = leerEstadoRemoto(cuerpo);
    if (remoto !== null) return { tipo: 'estado', estado: 200, estadoRemoto: remoto };
    return inesperado(estado, cuerpo);
  }
  return clasificarErrorComun(estado, cuerpo, retryAfter) ?? inesperado(estado, cuerpo);
};

/**
 * @param {number} estado
 * @param {Record<string, unknown>} cuerpo
 * @param {string | null} retryAfter
 * @returns {import('./contratos.js').ResultadoActivacion}
 */
const clasificarActivacion = (estado, cuerpo, retryAfter) => {
  if (estado === 201) {
    const { instalacionId, credencial } = cuerpo;
    if (typeof instalacionId === 'string' && typeof credencial === 'string') {
      return { tipo: 'activada', estado: 201, instalacionId, credencial };
    }
    return inesperado(estado, cuerpo);
  }
  if (estado === 409) return { tipo: 'conflicto', estado: 409, mensaje: texto(cuerpo.mensaje) };
  return clasificarErrorComun(estado, cuerpo, retryAfter) ?? inesperado(estado, cuerpo);
};

/**
 * @param {{
 *   url: string,
 *   archivoCredencial: string,
 *   fetch?: typeof globalThis.fetch,
 * }} opciones
 * @returns {import('./contratos.js').ClienteNube}
 */
export const crearClienteNubeFetch = ({ url, archivoCredencial, fetch: fetchImpl = globalThis.fetch }) => {
  const base = String(url ?? '').trim().replace(/\/+$/, '');
  if (base === '') throw new Error('La URL de la nube es obligatoria');
  if (String(archivoCredencial ?? '').trim() === '') {
    throw new Error('La ruta de la credencial de instalación es obligatoria');
  }
  if (typeof fetchImpl !== 'function') throw new Error('fetch no está disponible');

  /** @returns {Promise<string>} */
  const autorizacion = async () => `Bearer ${await leerCredencial(archivoCredencial)}`;

  return {
    async enviarLote(lote) {
      const respuesta = await pedir(fetchImpl, `${base}/api/sincronizacion/lotes`, {
        method: 'POST',
        headers: {
          authorization: await autorizacion(),
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(lote),
      });
      return clasificarLote(respuesta.estado, respuesta.cuerpo, respuesta.retryAfter);
    },

    async leerEstado() {
      const respuesta = await pedir(fetchImpl, `${base}/api/sincronizacion/estado`, {
        method: 'GET',
        headers: {
          authorization: await autorizacion(),
          accept: 'application/json',
        },
      });
      return clasificarEstado(respuesta.estado, respuesta.cuerpo, respuesta.retryAfter);
    },

    async activarInstalacion(datos) {
      const respuesta = await pedir(fetchImpl, `${base}/api/activacion/instalacion`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          token: datos.token,
          etiqueta: datos.etiqueta,
          identificador: datos.identificador,
        }),
      });
      return clasificarActivacion(respuesta.estado, respuesta.cuerpo, respuesta.retryAfter);
    },

    async notificarDivergencia(aviso) {
      const respuesta = await pedir(fetchImpl, `${base}/api/notificaciones`, {
        method: 'POST',
        headers: {
          authorization: await autorizacion(),
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(aviso),
      });
      if (respuesta.estado === 204) return { tipo: 'aceptado', estado: 204 };
      return clasificarErrorComun(respuesta.estado, respuesta.cuerpo, respuesta.retryAfter)
        ?? inesperado(respuesta.estado, respuesta.cuerpo);
    },
  };
};
