// @ts-check
// Operational logger over pino. Separate from the audit trail.
// Secret request headers are redacted (C15a); signed-URL parameters are removed from the logged
// URL by the HTTP request serializer (plataforma/http/registro-peticiones.js).
import pino from 'pino';

const REDACTAR = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-install-token"]',
  'req.headers["x-xsrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.contrasena',
  '*.secretoRoot',
  '*.token',
];

/**
 * @param {pino.Logger} base
 * @returns {import('./contratos.js').Registro}
 */
const envolver = (base) => ({
  trace: (o, m) => base.trace(o, m),
  debug: (o, m) => base.debug(o, m),
  info: (o, m) => base.info(o, m),
  warn: (o, m) => base.warn(o, m),
  error: (o, m) => base.error(o, m),
  fatal: (o, m) => base.fatal(o, m),
  hijo: (ctx) => envolver(base.child(ctx)),
  nativo: base,
});

/**
 * @param {{ nivel: string, destino?: { write: (linea: string) => void } }} opciones
 * destino: where JSON lines are written; stdout when omitted (tests inject a collector).
 * @returns {import('./contratos.js').Registro}
 */
export const crearRegistroPino = ({ nivel, destino }) => {
  /** @type {pino.LoggerOptions} */
  const opciones = { level: nivel, redact: { paths: REDACTAR, censor: '[REDACTADO]' } };
  return envolver(destino ? pino(opciones, destino) : pino(opciones));
};
