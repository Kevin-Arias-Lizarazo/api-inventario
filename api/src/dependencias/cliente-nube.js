// @ts-check
// HTTP transport to nube-inventario over the platform fetch (Node global, no dependency).
// Moves bytes only: no retries, no credential storage, no status interpretation. The emitter module
// owns the response table and the retry policy (protocolo §2.4-§2.5); see ClienteNube in contratos.js.

const TIMEOUT_POR_DEFECTO_MS = 10_000;

/** @typedef {{ url?: string, timeoutMs?: number }} ConfigNube */

/** Transport failure against nube-inventario. Shape described in the ClienteNube contract. */
export class ErrorNube extends Error {
  /**
   * @param {'NUBE_URL' | 'NUBE_TIMEOUT' | 'NUBE_RED'} codigo
   * @param {string} mensaje Spanish, never host, URL or credential
   * @param {{ nombre: string, codigo?: string }} causa sanitized original error
   */
  constructor(codigo, mensaje, causa) {
    super(mensaje, { cause: causa });
    this.name = 'ErrorNube';
    this.codigo = codigo;
  }
}

/** @param {unknown} err */
const causaSaneada = (err) => {
  if (!(err instanceof Error)) return { nombre: typeof err };
  const origen = /** @type {{ code?: unknown }} */ (err);
  return typeof origen.code === 'string' ? { nombre: err.name, codigo: origen.code } : { nombre: err.name };
};

/** @param {Response} res */
const leerCuerpo = async (res) => {
  const texto = await res.text();
  if (texto === '') return {};
  try {
    const valor = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' ? valor : {};
  } catch {
    return {};
  }
};

/**
 * @param {{ nube?: ConfigNube }} [opciones] `nube` is the config group (NUBE_URL, NUBE_TIMEOUT_MS),
 *   injected: this module never reads the environment.
 * @returns {import('./contratos.js').ClienteNube}
 */
export const crearClienteNube = ({ nube = {} } = {}) => {
  const base = (nube.url ?? '').replace(/\/+$/, '');
  const timeoutMs = nube.timeoutMs ?? TIMEOUT_POR_DEFECTO_MS;

  /**
   * @param {'GET' | 'POST'} metodo
   * @param {string} ruta
   * @param {{ credencial?: string, cuerpo?: object }} [opciones]
   * @returns {Promise<{ estado: number, cuerpo: object, cabeceras: Headers }>}
   */
  const pedir = async (metodo, ruta, { credencial, cuerpo } = {}) => {
    if (base === '') throw new ErrorNube('NUBE_URL', 'La dirección de la nube no está configurada', { nombre: 'ErrorNube' });
    /** @type {Record<string, string>} */
    const cabeceras = { Accept: 'application/json' };
    if (credencial !== undefined) cabeceras.Authorization = `Bearer ${credencial}`;
    if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: control.signal,
      });
      return { estado: res.status, cuerpo: await leerCuerpo(res), cabeceras: res.headers };
    } catch (err) {
      const causa = causaSaneada(err);
      if (control.signal.aborted) {
        throw new ErrorNube('NUBE_TIMEOUT', `La petición a la nube no respondió en ${timeoutMs} ms`, causa);
      }
      throw new ErrorNube('NUBE_RED', 'No se pudo conectar con la nube', causa);
    } finally {
      clearTimeout(temporizador);
    }
  };

  return {
    async enviarLote({ credencial, cuerpo }) {
      const r = await pedir('POST', '/api/sincronizacion/lotes', { credencial, cuerpo });
      const retryAfter = r.cabeceras.get('retry-after');
      return { estado: r.estado, cuerpo: r.cuerpo, cabeceras: retryAfter === null ? {} : { retryAfter } };
    },
    async leerEstado({ credencial }) {
      const r = await pedir('GET', '/api/sincronizacion/estado', { credencial });
      return { estado: r.estado, cuerpo: r.cuerpo };
    },
    async activarInstalacion({ token, etiqueta, identificador }) {
      const r = await pedir('POST', '/api/activacion/instalacion', { cuerpo: { token, etiqueta, identificador } });
      return { estado: r.estado, cuerpo: r.cuerpo };
    },
    async notificar({ credencial, evento }) {
      const r = await pedir('POST', '/api/notificaciones', { credencial, cuerpo: evento });
      return { estado: r.estado };
    },
  };
};
