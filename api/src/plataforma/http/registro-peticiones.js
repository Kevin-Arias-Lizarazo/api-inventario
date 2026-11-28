// @ts-check
// C15a: what the operational log (pino-http, stdout) records for each request.
// - Signed file URLs (C1) carry their credential in `exp`/`sig`: both are removed from the logged
//   url, query and referer. Secret headers are redacted by the logger (dependencias/registro-pino.js).
// - SPA static files are not logged at all: they add volume without telling anything.
// The rate limiter only covers /api, so the size cap of this log is Docker's rotation
// (`logging:` in the docker-compose files).
import { pinoHttp } from 'pino-http';

/** Query parameters that are a credential by themselves (signed file URLs, C1). */
const PARAMETROS_SECRETOS = new Set(['exp', 'sig']);

/** @param {string} nombre */
const esSecreto = (nombre) => {
  let decodificado = nombre;
  try {
    decodificado = decodeURIComponent(nombre.replaceAll('+', ' '));
  } catch {
    // Malformed escape: compare the raw name.
  }
  return PARAMETROS_SECRETOS.has(decodificado.trim().toLowerCase());
};

/**
 * URL (path or absolute) without the secret query parameters; the rest keeps its order.
 * A URL without secret parameters is returned unchanged.
 * @param {string} url
 * @returns {string}
 */
export const limpiarUrl = (url) => {
  const i = url.indexOf('?');
  if (i < 0) return url;
  const pares = url.slice(i + 1).split('&');
  const conservados = pares.filter((par) => !esSecreto(par.split('=')[0]));
  if (conservados.length === pares.length) return url;
  const base = url.slice(0, i);
  return conservados.length ? `${base}?${conservados.join('&')}` : base;
};

/**
 * Copy of a parsed query object without the secret parameters.
 * @param {unknown} query
 * @returns {unknown}
 */
const limpiarQuery = (query) => {
  if (!query || typeof query !== 'object') return query;
  return Object.fromEntries(Object.entries(query).filter(([k]) => !esSecreto(k)));
};

/**
 * True for SPA static files: hashed bundles under /assets/ and root files such as /favicon.ico
 * (not /index.html, a page load). API calls, signed files and page loads are still logged.
 * @param {string | undefined} metodo
 * @param {string | undefined} url
 * @returns {boolean}
 */
export const esRecursoEstatico = (metodo, url) => {
  if (metodo !== 'GET' && metodo !== 'HEAD') return false;
  const ruta = (url ?? '').split('?')[0];
  if (ruta.startsWith('/assets/')) return true;
  return /^\/[^/]+\.[A-Za-z0-9]+$/.test(ruta) && !ruta.endsWith('.html');
};

/**
 * pino-http request serializer. It receives pino's standard serialization (a fresh object with
 * id, method, url, query, params, headers...) whose `query` and `headers` are the live request's
 * own objects: they are replaced by cleaned copies, never modified.
 * @param {Record<string, unknown>} r
 * @returns {Record<string, unknown>}
 */
export const serializarPeticion = (r) => {
  if (typeof r.url === 'string') r.url = limpiarUrl(r.url);
  if ('query' in r) r.query = limpiarQuery(r.query);
  const cabeceras = /** @type {Record<string, unknown> | undefined} */ (r.headers);
  const referer = cabeceras?.referer;
  if (typeof referer === 'string' && referer.includes('?')) {
    r.headers = { ...cabeceras, referer: limpiarUrl(referer) };
  }
  return r;
};

/**
 * pino-http middleware: request id (X-Request-Id), cleaned request serializer and no automatic
 * line for SSE subscriptions or SPA static files.
 * @param {{
 *   registro: import('#dependencias/contratos.js').Registro,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 * }} deps
 */
export const crearRegistroHttp = ({ registro, aleatorio }) =>
  pinoHttp({
    logger: /** @type {any} */ (registro.nativo),
    genReqId: (_req, res) => {
      const id = aleatorio.uuid();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    serializers: { req: serializarPeticion },
    autoLogging: {
      ignore: (req) => req.url === '/api/cambios/suscripcion' || esRecursoEstatico(req.method, req.url),
    },
  });
