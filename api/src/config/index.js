// @ts-check
// Environment configuration validated with Zod at startup. The server does not start if invalid.
import path from 'node:path';
import { isIP } from 'node:net';
import { z } from 'zod';

const lista = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));

// proxy-addr keywords accepted by Express besides IPs and CIDR ranges.
const PROXIES_NOMBRADOS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** @param {string} v IP, CIDR range or proxy-addr keyword. Never "true", "*" or a hop count. */
export const proxyValido = (v) => {
  if (PROXIES_NOMBRADOS.has(v)) return true;
  const [ip, prefijo, ...resto] = v.split('/');
  const version = isIP(ip);
  if (version === 0 || resto.length > 0) return false;
  if (prefijo === undefined) return true;
  if (!/^\d{1,3}$/.test(prefijo)) return false;
  return Number(prefijo) <= (version === 4 ? 32 : 128);
};

/** @param {string} v Exact origin: scheme://host[:port], http(s) only, no path or trailing slash. */
export const origenValido = (v) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === v;
  } catch {
    return false;
  }
};

/**
 * Comma list where every item must pass `valido`; the message names the offending item.
 * @param {(v: string) => boolean} valido
 * @param {string} ayuda
 */
const listaValidada = (valido, ayuda) =>
  lista.superRefine((items, ctx) => {
    for (const item of items) {
      if (!valido(item)) ctx.addIssue({ code: 'custom', message: `"${item.slice(0, 80)}" is not valid: ${ayuda}` });
    }
  });

// Signing secrets committed to the repository (dev/test compose files). Anyone can read them,
// so they would let an attacker forge CSRF tokens and signed file URLs in production.
const SECRETOS_PUBLICOS = new Set([
  'dev-solo-local-cambiar-0123456789abcdef0123456789abcdef',
  'pruebas-0123456789abcdef0123456789abcdef0123456789',
]);

/** @param {string} v */
const secretoFirmaDebil = (v) => v !== '' && (SECRETOS_PUBLICOS.has(v) || new Set(v).size < 10);

const Entorno = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  // Loopback by default: a bare `node src/main.js` on an on-premise PC is not reachable from the LAN.
  // Docker images and compose files set HOST=0.0.0.0 inside the container (published on 127.0.0.1).
  // An empty HOST= would make listen() bind every interface: treat it as the default instead.
  HOST: z.string().trim().default('').transform((v) => v || '127.0.0.1'),
  TZ: z.string().default('America/Bogota'),
  DATA_DIR: z.string().min(1).default('./data'),
  INVENTARIO_DB: z.string().optional(),
  SESIONES_DB: z.string().optional(),
  APP_UPLOADS_DIR: z.string().optional(),
  APP_LOGS_DIR: z.string().optional(),
  APP_BACKUPS_DIR: z.string().optional(),
  AUTH_SECRET_FILE: z.string().optional(),
  AUTH_RECOVERY_SECRET: z.string().default(''),
  // Optional: when empty the server generates one and keeps it in DATA_DIR/SECRETO_FIRMA_FILE.
  SECRETO_FIRMA: z.string().trim().default('')
    .refine((v) => v === '' || v.length >= 32, 'SECRETO_FIRMA must have at least 32 characters'),
  SECRETO_FIRMA_FILE: z.string().optional(),
  CORS_ORIGENES: listaValidada(origenValido, 'use exact origins like https://inventario.empresa.com (no "*", path or trailing slash)'),
  TRUST_PROXY: listaValidada(proxyValido, 'use the proxy IP or CIDR range (e.g. 10.0.0.5 or 172.18.0.0/16), or loopback; never "true", "*" or a hop count'),
  PASSWORD_MIN: z.coerce.number().int().min(8).max(72).default(8),
  LOG_NIVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_RETENCION_DIAS: z.coerce.number().int().min(1).max(3650).default(90),
  SPA_DIR: z.string().default(''),
  LIMITE_GLOBAL_POR_MINUTO: z.coerce.number().int().min(10).default(600),
  LIMITE_AUTH_POR_MINUTO: z.coerce.number().int().min(5).default(30),
  // Fixed install token for automated test environments only (rejected in production).
  INSTALL_TOKEN: z.string().min(16).max(200).optional(),
}).refine((e) => !(e.NODE_ENV === 'production' && e.INSTALL_TOKEN), {
  message: 'INSTALL_TOKEN is not allowed in production',
  path: ['INSTALL_TOKEN'],
}).refine((e) => !(e.NODE_ENV === 'production' && secretoFirmaDebil(e.SECRETO_FIRMA)), {
  message: 'SECRETO_FIRMA is a public example or low-entropy value; remove it to let the server generate one',
  path: ['SECRETO_FIRMA'],
});

/**
 * @typedef {{
 *   entorno: 'development' | 'test' | 'production',
 *   puerto: number,
 *   host: string,
 *   zonaHoraria: string,
 *   dirDatos: string,
 *   rutaBd: string,
 *   rutaBdSesiones: string,
 *   dirUploads: string,
 *   dirLogs: string,
 *   dirBackups: string,
 *   archivoSecreto: string,
 *   archivoTokenInstalacion: string,
 *   secretoRecuperacionEntorno: string,
 *   secretoFirma: string | null,
 *   archivoSecretoFirma: string,
 *   corsOrigenes: string[],
 *   trustProxy: string[],
 *   passwordMin: number,
 *   logNivel: string,
 *   logRetencionDias: number,
 *   dirSpa: string,
 *   limiteGlobalPorMinuto: number,
 *   limiteAuthPorMinuto: number,
 *   tokenInstalacionFijo: string | null,
 * }} Config
 */

/**
 * Operator-facing fix for each variable (Spanish, like the install guide). Never includes values.
 * @type {Record<string, string>}
 */
const AYUDA = {
  SECRETO_FIRMA: 'es opcional: bórrela de api/.env y el servidor genera y guarda una clave en DATA_DIR/.secreto-firma. Si la define, use 32 o más caracteres aleatorios, nunca el valor de ejemplo del repositorio',
  SECRETO_FIRMA_FILE: 'ruta del archivo de la clave de firma, relativa a DATA_DIR; normalmente se deja vacía',
  TRUST_PROXY: 'solo perfil servidor: la IP o rango CIDR del proxy inverso (ej. 172.18.0.1 o 172.18.0.0/16) o loopback; nunca true, * ni un número. Vacía en on-premise',
  CORS_ORIGENES: 'orígenes exactos separados por coma (ej. https://inventario.empresa.com), sin *, ruta ni barra final. Vacía si la aplicación se abre desde la misma dirección que la API',
  INSTALL_TOKEN: 'solo para pruebas automatizadas: bórrela de api/.env en producción',
  PORT: 'debe ser un número entre 1 y 65535',
  PASSWORD_MIN: 'debe ser un número entre 8 y 72',
  NODE_ENV: 'use development, test o production',
  LOG_NIVEL: 'use fatal, error, warn, info, debug, trace o silent',
  LOG_RETENCION_DIAS: 'debe ser un número de días entre 1 y 3650',
  LIMITE_GLOBAL_POR_MINUTO: 'debe ser un número entero de 10 o más',
  LIMITE_AUTH_POR_MINUTO: 'debe ser un número entero de 5 o más',
  DATA_DIR: 'no puede quedar vacía; en Docker es /data',
};

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {Config}
 */
export const cargarConfig = (env) => {
  const r = Entorno.safeParse(env);
  if (!r.success) {
    const detalle = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    const variables = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? '')))].filter(Boolean);
    const ayuda = variables
      .map((v) => `  - ${v}: ${AYUDA[v] ?? 'valor inválido; compare con api/example.txt'}`)
      .join('\n');
    throw new Error(`Invalid configuration: ${detalle}\nRevise api/.env (plantilla: api/example.txt):\n${ayuda}`);
  }
  const e = r.data;
  const datos = path.resolve(e.DATA_DIR);
  /** @param {string | undefined} v @param {string} defecto */
  const ruta = (v, defecto) => path.resolve(datos, v ?? defecto);
  return {
    entorno: e.NODE_ENV,
    puerto: e.PORT,
    host: e.HOST,
    zonaHoraria: e.TZ,
    dirDatos: datos,
    rutaBd: ruta(e.INVENTARIO_DB, 'inventario.db'),
    rutaBdSesiones: ruta(e.SESIONES_DB, 'sesiones/sesiones.db'),
    dirUploads: ruta(e.APP_UPLOADS_DIR, 'uploads'),
    dirLogs: ruta(e.APP_LOGS_DIR, 'logs'),
    dirBackups: ruta(e.APP_BACKUPS_DIR, 'backups'),
    archivoSecreto: ruta(e.AUTH_SECRET_FILE, '.env.auth'),
    archivoTokenInstalacion: path.join(datos, 'install-token'),
    secretoRecuperacionEntorno: e.AUTH_RECOVERY_SECRET.trim(),
    secretoFirma: e.SECRETO_FIRMA === '' ? null : e.SECRETO_FIRMA,
    archivoSecretoFirma: ruta(e.SECRETO_FIRMA_FILE, '.secreto-firma'),
    corsOrigenes: e.CORS_ORIGENES,
    trustProxy: e.TRUST_PROXY,
    passwordMin: e.PASSWORD_MIN,
    logNivel: e.LOG_NIVEL,
    logRetencionDias: e.LOG_RETENCION_DIAS,
    dirSpa: e.SPA_DIR ? path.resolve(e.SPA_DIR) : '',
    limiteGlobalPorMinuto: e.LIMITE_GLOBAL_POR_MINUTO,
    limiteAuthPorMinuto: e.LIMITE_AUTH_POR_MINUTO,
    tokenInstalacionFijo: e.INSTALL_TOKEN ?? null,
  };
};

/**
 * Security posture derived from the config for operator diagnostics: origins and counts only,
 * never the signing key, proxy addresses or CORS origins themselves.
 * @param {Config} config
 * @returns {{ perfil: 'on-premise' | 'servidor', claveFirma: 'generada' | 'entorno', proxyConfiable: boolean, origenesCors: number }}
 */
export const posturaSeguridad = (config) => ({
  perfil: config.trustProxy.length > 0 ? 'servidor' : 'on-premise',
  claveFirma: config.secretoFirma ? 'entorno' : 'generada',
  proxyConfiable: config.trustProxy.length > 0,
  origenesCors: config.corsOrigenes.length,
});
