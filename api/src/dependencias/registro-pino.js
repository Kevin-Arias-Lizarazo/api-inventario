// @ts-check
// Operational logger over pino. Separate from the audit trail.
import pino from 'pino';

const REDACTAR = [
  'req.headers.authorization',
  'req.headers.cookie',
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
 * @param {{ nivel: string }} opciones
 * @returns {import('./contratos.js').Registro}
 */
export const crearRegistroPino = ({ nivel }) =>
  envolver(pino({ level: nivel, redact: { paths: REDACTAR, censor: '[REDACTADO]' } }));
