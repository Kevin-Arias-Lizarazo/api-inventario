// @ts-check
// Environment configuration validated with Zod at startup. The server does not start if invalid:
// cargarConfig throws ErrorConfiguracion, whose Spanish message names the variables to fix (never
// their values) and is printed by main.js without a stack trace.
import path from 'node:path';
import { isIP } from 'node:net';
import { z } from 'zod';

/** Startup configuration problem the operator has to fix (printed without stack trace). */
export class ErrorConfiguracion extends Error {
  /** @param {string} mensaje Spanish, actionable, never containing secret values */
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorConfiguracion';
  }
}

const MINIMO_SECRETO_FIRMA = 32;
const MINIMO_SECRETO_RECUPERACION = 24;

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

/** @param {string} v Empty (installation not activated yet) or an http(s) base URL without query or fragment. */
export const urlNubeValida = (v) => {
  if (v === '') return true;
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.search === '' && u.hash === '';
  } catch {
    return false;
  }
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

// Signing keys published in this repository (dev and test compose files): never valid in production.
const SECRETOS_FIRMA_PUBLICOS = new Set([
  'dev-solo-local-cambiar-0123456789abcdef0123456789abcdef',
  'pruebas-0123456789abcdef0123456789abcdef0123456789',
]);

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
  APP_UPLOADS_BACKUPS_DIR: z.string().optional(),
  AUTH_SECRET_FILE: z.string().optional(),
  // It allows resetting the ADMIN password without a session: empty (generated at install time) or long.
  AUTH_RECOVERY_SECRET: z.string().default('').transform((s) => s.trim())
    .refine((s) => s === '' || s.length >= MINIMO_SECRETO_RECUPERACION, {
      message: `debe quedar vacía (el secreto se genera en la instalación) o tener al menos ${MINIMO_SECRETO_RECUPERACION} caracteres`,
    }),
  // C10: optional. Empty = the key persisted in DATA_DIR is used (generated on the first start).
  SECRETO_FIRMA: z.string().default('')
    .refine((s) => s.trim() === '' || s.length >= MINIMO_SECRETO_FIRMA, {
      message: `debe tener al menos ${MINIMO_SECRETO_FIRMA} caracteres; déjela vacía para que el servidor genere una clave y la guarde en DATA_DIR`,
    }),
  // Path alias of the persisted key; normally left empty (DATA_DIR/secreto-firma).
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
  // Sincronización con la nube (docs/api-inventario/sincronizacion-nube.md §4.1). Sending stays off by
  // default: nothing starts on its own. The queue and the credential are their own paths, never
  // inside inventario.db (it travels in GET /api/backup).
  NUBE_URL: z.string().trim().default('').refine(urlNubeValida, {
    message: 'debe quedar vacía (instalación sin activar) o ser una dirección http(s) base de la nube, sin query ni fragmento',
  }),
  NUBE_SYNC_HABILITADA: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  NUBE_COLA_FILE: z.string().optional(),
  NUBE_CREDENCIAL_FILE: z.string().optional(),
  NUBE_INTERVALO_SEG: z.coerce.number().int().min(1).max(3600).default(5),
  NUBE_LOTE_MAX_EVENTOS: z.coerce.number().int().min(1).max(5000).default(500),
  NUBE_LOTE_MAX_BYTES: z.coerce.number().int().min(1024).max(52_428_800).default(5_000_000),
  NUBE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(10_000),
}).refine((e) => !(e.NODE_ENV === 'production' && e.INSTALL_TOKEN), {
  message: 'no se permite en producción; elimínela del entorno',
  path: ['INSTALL_TOKEN'],
}).refine((e) => !(e.NODE_ENV === 'production' && SECRETOS_FIRMA_PUBLICOS.has(e.SECRETO_FIRMA.trim())), {
  message: 'tiene un valor de ejemplo publicado en el repositorio (docker-compose de desarrollo o pruebas). '
    + 'En producción déjela vacía para que el servidor genere una clave propia en DATA_DIR, o use un valor secreto distinto',
  path: ['SECRETO_FIRMA'],
}).refine((e) => !(e.NODE_ENV === 'production' && e.NUBE_URL !== '' && !e.NUBE_URL.startsWith('https://')), {
  message: 'en producción la dirección de la nube debe usar https',
  path: ['NUBE_URL'],
});

/**
 * Spanish, value-free description of one validation issue (the received value is never echoed).
 * @param {{ code?: string, message: string, origin?: unknown, minimum?: unknown, maximum?: unknown, expected?: unknown, values?: unknown }} i
 * @returns {string}
 */
const describir = (i) => {
  switch (i.code) {
    case 'custom':
      return i.message;
    case 'too_small':
      return i.origin === 'string' ? `debe tener al menos ${i.minimum} caracteres` : `debe ser mayor o igual a ${i.minimum}`;
    case 'too_big':
      return i.origin === 'string' ? `debe tener como máximo ${i.maximum} caracteres` : `debe ser menor o igual a ${i.maximum}`;
    case 'invalid_value':
      return Array.isArray(i.values) ? `debe ser uno de: ${i.values.join(', ')}` : 'valor no permitido';
    case 'invalid_type':
      if (i.expected === 'int') return 'debe ser un número entero';
      return i.expected === 'number' ? 'debe ser un número' : 'tipo de valor no válido';
    default:
      return 'valor no válido';
  }
};

/**
 * Operator-facing fix for each variable (Spanish, like the install guide). Never includes values.
 * @type {Record<string, string>}
 */
const AYUDA = {
  SECRETO_FIRMA: 'es opcional: bórrela de api/.env y el servidor genera y guarda una clave en DATA_DIR/secreto-firma. Si la define, use 32 o más caracteres aleatorios, nunca el valor de ejemplo del repositorio',
  SECRETO_FIRMA_FILE: 'ruta del archivo de la clave de firma, relativa a DATA_DIR; normalmente se deja vacía',
  AUTH_RECOVERY_SECRET: 'déjela vacía para que se genere en la instalación; si la define, use 24 o más caracteres aleatorios',
  APP_UPLOADS_DIR: 'use una subcarpeta de DATA_DIR (por ejemplo uploads); nunca la carpeta que guarda secretos, porque el ZIP de archivos subidos los incluiría',
  APP_UPLOADS_BACKUPS_DIR: 'ruta de las copias de los archivos subidos, relativa a DATA_DIR (por ejemplo uploads-backups); no puede quedar dentro de DATA_DIR/tmp, que se borra en cada arranque',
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
  NUBE_URL: 'dirección base de nube-inventario (por ejemplo https://inventario.empresa.com); déjela vacía mientras la instalación no esté activada. En producción solo https',
  NUBE_SYNC_HABILITADA: 'use true o false; en false la sincronización no envía nada y la cola sigue acumulando',
  NUBE_COLA_FILE: 'ruta del archivo SQLite de la cola de salida, relativa a DATA_DIR; nunca en DATA_DIR/tmp, en la carpeta de archivos subidos ni compartida con otra base',
  NUBE_CREDENCIAL_FILE: 'ruta del archivo de la credencial de la nube (permisos 0600), relativa a DATA_DIR; nunca en DATA_DIR/tmp, en la carpeta de archivos subidos ni compartida con una base',
  NUBE_INTERVALO_SEG: 'debe ser un número entero de segundos entre 1 y 3600',
  NUBE_LOTE_MAX_EVENTOS: 'debe ser un número entero entre 1 y 5000 (el máximo que acepta la nube)',
  NUBE_LOTE_MAX_BYTES: 'debe ser un número entero de bytes entre 1024 y 52428800; la nube acepta hasta 5242880',
  NUBE_TIMEOUT_MS: 'debe ser un número entero de milisegundos entre 1000 y 120000',
};

/**
 * Sending to nube-inventario (NUBE_*). Off unless the operator turns it on.
 * @typedef {{
 *   url: string,
 *   habilitada: boolean,
 *   rutaCola: string,
 *   archivoCredencial: string,
 *   intervaloSeg: number,
 *   loteMaxEventos: number,
 *   loteMaxBytes: number,
 *   timeoutMs: number,
 * }} ConfigNube
 */

/** @param {string[]} lineas */
const errorConfiguracion = (lineas) =>
  new ErrorConfiguracion([
    'Configuración inválida: el servidor no arranca hasta corregir estas variables de entorno',
    '(archivo api/.env o sección "environment" del docker-compose):',
    ...lineas.map((l) => `- ${l}`),
  ].join('\n'));

/**
 * @param {string} hijo
 * @param {string} padre
 */
const dentroDe = (hijo, padre) => {
  const rel = path.relative(padre, hijo);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * @typedef {{
 *   entorno: 'development' | 'test' | 'production',
 *   puerto: number,
 *   host: string,
 *   zonaHoraria: string,
 *   dirDatos: string,
 *   dirTemporal: string,
 *   rutaBd: string,
 *   rutaBdSesiones: string,
 *   dirUploads: string,
 *   dirLogs: string,
 *   dirBackups: string,
 *   dirUploadsBackups: string,
 *   archivoSecreto: string,
 *   archivoTokenInstalacion: string,
 *   archivoSecretoFirma: string,
 *   archivoSecretoFirmaAnterior: string | null,
 *   secretoRecuperacionEntorno: string,
 *   secretoFirmaEntorno: string | null,
 *   secretoFirma: string | null,
 *   corsOrigenes: string[],
 *   trustProxy: string[],
 *   passwordMin: number,
 *   logNivel: string,
 *   logRetencionDias: number,
 *   dirSpa: string,
 *   limiteGlobalPorMinuto: number,
 *   limiteAuthPorMinuto: number,
 *   tokenInstalacionFijo: string | null,
 *   nube: ConfigNube,
 * }} Config
 * archivoSecretoFirma: key used when SECRETO_FIRMA is empty (see plataforma/seguridad/secreto-firma.js).
 * archivoSecretoFirmaAnterior: old DATA_DIR/.secreto-firma convention, read once for compatibility.
 * secretoFirmaEntorno: SECRETO_FIRMA as given, or null when empty. secretoFirma is its legacy alias.
 */

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {Config}
 * @throws {ErrorConfiguracion}
 */
export const cargarConfig = (env) => {
  const r = Entorno.safeParse(env);
  if (!r.success) {
    throw errorConfiguracion(r.error.issues.map((i) => {
      const variable = String(i.path[0] ?? 'entorno');
      const ayuda = AYUDA[variable];
      return `${variable}: ${describir(i)}${ayuda ? `\n  Ayuda: ${ayuda}` : ''}`;
    }));
  }
  const e = r.data;
  const datos = path.resolve(e.DATA_DIR);
  /** @param {string | undefined} v @param {string} defecto */
  const ruta = (v, defecto) => path.resolve(datos, v ?? defecto);
  const dirTemporal = path.join(datos, 'tmp');
  const dirUploads = ruta(e.APP_UPLOADS_DIR, 'uploads');
  const archivoSecreto = ruta(e.AUTH_SECRET_FILE, '.env.auth');
  const archivoTokenInstalacion = path.join(datos, 'install-token');
  const archivoSecretoFirma = ruta(e.SECRETO_FIRMA_FILE, 'secreto-firma');
  const rutaColaNube = ruta(e.NUBE_COLA_FILE, 'sincronizacion.db');
  const archivoCredencialNube = ruta(e.NUBE_CREDENCIAL_FILE, 'credencial-nube');
  // Before C10 the key lived in DATA_DIR/.secreto-firma; read it once when the canonical file is absent.
  const archivoSecretoFirmaAnterior = e.SECRETO_FIRMA_FILE ? null : path.join(datos, '.secreto-firma');

  // The uploads ZIP packs every file directly inside dirUploads: no secret may live there.
  if ([archivoSecreto, archivoTokenInstalacion, archivoSecretoFirma, archivoCredencialNube]
    .some((a) => path.dirname(a) === dirUploads)) {
    throw errorConfiguracion([
      'APP_UPLOADS_DIR: no puede ser la carpeta donde se guardan los secretos (DATA_DIR o la de AUTH_SECRET_FILE), '
      + 'porque el ZIP de archivos subidos los incluiría. Use una subcarpeta, por ejemplo APP_UPLOADS_DIR=uploads',
    ]);
  }

  const rutaBd = ruta(e.INVENTARIO_DB, 'inventario.db');
  const rutaBdSesiones = ruta(e.SESIONES_DB, 'sesiones/sesiones.db');
  const dirLogs = ruta(e.APP_LOGS_DIR, 'logs');
  const dirBackups = ruta(e.APP_BACKUPS_DIR, 'backups');
  const dirUploadsBackups = ruta(e.APP_UPLOADS_BACKUPS_DIR, 'uploads-backups');

  // DATA_DIR/tmp is transient (staging/restores): persistent data must never live there.
  /** @type {Array<[string, string]>} */
  const persistentes = [
    ['INVENTARIO_DB', rutaBd],
    ['SESIONES_DB', rutaBdSesiones],
    ['APP_UPLOADS_DIR', dirUploads],
    ['APP_LOGS_DIR', dirLogs],
    ['APP_BACKUPS_DIR', dirBackups],
    ['APP_UPLOADS_BACKUPS_DIR', dirUploadsBackups],
    ['AUTH_SECRET_FILE', archivoSecreto],
    ['SECRETO_FIRMA_FILE', archivoSecretoFirma],
    ['NUBE_COLA_FILE', rutaColaNube],
    ['NUBE_CREDENCIAL_FILE', archivoCredencialNube],
  ];
  const enTemporal = persistentes.filter(([, p]) => dentroDe(p, dirTemporal));
  if (enTemporal.length) {
    throw errorConfiguracion(enTemporal.map(([variable]) =>
      `${variable}: no puede apuntar a DATA_DIR/tmp (${dirTemporal}); esa carpeta es temporal y puede borrarse`));
  }

  // The uploads ZIP packs everything inside dirUploads and restores it over that same folder:
  // it must not overlap the folders that hold backups, logs, sessions or the uploaded-file backups,
  // or the ZIP would include and overwrite them. Overlap in either direction is rejected.
  /** @type {Array<[string, string]>} */
  const ajenasAArchivosSubidos = [
    ['APP_BACKUPS_DIR', dirBackups],
    ['APP_LOGS_DIR', dirLogs],
    ['SESIONES_DB', path.dirname(rutaBdSesiones)],
    ['APP_UPLOADS_BACKUPS_DIR', dirUploadsBackups],
  ];
  const solapadas = ajenasAArchivosSubidos
    .filter(([, p]) => dentroDe(dirUploads, p) || dentroDe(p, dirUploads));
  if (solapadas.length) {
    throw errorConfiguracion([
      `APP_UPLOADS_DIR: no puede ser la misma carpeta ni contener o estar contenida en ${
        solapadas.map(([variable]) => variable).join(', ')
      }, porque el ZIP de archivos subidos las incluiría o sobrescribiría. `
      + 'Use una subcarpeta propia de DATA_DIR para los archivos subidos',
    ]);
  }

  // Neither the queue nor the credential may sit anywhere inside dirUploads: the ZIP of uploaded
  // files would include them and restore them over that folder.
  const nubeEnArchivosSubidos = [['NUBE_COLA_FILE', rutaColaNube], ['NUBE_CREDENCIAL_FILE', archivoCredencialNube]]
    .filter(([, p]) => dentroDe(p, dirUploads));
  if (nubeEnArchivosSubidos.length) {
    throw errorConfiguracion(nubeEnArchivosSubidos.map(([variable]) =>
      `${variable}: no puede quedar dentro de APP_UPLOADS_DIR (${dirUploads}); el ZIP de archivos subidos la incluiría`));
  }

  // Both are files of their own: the credential must never share a file with a database that
  // travels in GET /api/backup (N8), and the queue is a separate SQLite file by design.
  /** @type {Array<[string, string, string]>} */
  const archivosNube = [
    ['NUBE_CREDENCIAL_FILE', archivoCredencialNube, 'la credencial no puede compartir archivo con una base de datos'],
    ['NUBE_COLA_FILE', rutaColaNube, 'la cola vive en un archivo SQLite aparte, no en inventario.db ni en sesiones.db'],
  ];
  /** @type {Array<[string, string]>} */
  const basesDeDatos = [['INVENTARIO_DB', rutaBd], ['SESIONES_DB', rutaBdSesiones]];
  const archivosNubeEnBd = archivosNube.flatMap(([variable, archivo, motivo]) =>
    basesDeDatos.filter(([, base]) => archivo === base).map(([otra]) => `${variable}: ${motivo} (coincide con ${otra})`));
  if (archivosNubeEnBd.length) throw errorConfiguracion(archivosNubeEnBd);

  const secretoFirmaEntorno = e.SECRETO_FIRMA.trim() === '' ? null : e.SECRETO_FIRMA;
  return {
    entorno: e.NODE_ENV,
    puerto: e.PORT,
    host: e.HOST,
    zonaHoraria: e.TZ,
    dirDatos: datos,
    dirTemporal,
    rutaBd,
    rutaBdSesiones,
    dirUploads,
    dirLogs,
    dirBackups,
    dirUploadsBackups,
    archivoSecreto,
    archivoTokenInstalacion,
    archivoSecretoFirma,
    archivoSecretoFirmaAnterior,
    secretoRecuperacionEntorno: e.AUTH_RECOVERY_SECRET,
    secretoFirmaEntorno,
    // Legacy alias kept for callers from previous iterations; main.js uses secretoFirmaEntorno.
    secretoFirma: secretoFirmaEntorno,
    corsOrigenes: e.CORS_ORIGENES,
    trustProxy: e.TRUST_PROXY,
    passwordMin: e.PASSWORD_MIN,
    logNivel: e.LOG_NIVEL,
    logRetencionDias: e.LOG_RETENCION_DIAS,
    dirSpa: e.SPA_DIR ? path.resolve(e.SPA_DIR) : '',
    limiteGlobalPorMinuto: e.LIMITE_GLOBAL_POR_MINUTO,
    limiteAuthPorMinuto: e.LIMITE_AUTH_POR_MINUTO,
    tokenInstalacionFijo: e.INSTALL_TOKEN ?? null,
    nube: {
      url: e.NUBE_URL,
      habilitada: e.NUBE_SYNC_HABILITADA,
      rutaCola: rutaColaNube,
      archivoCredencial: archivoCredencialNube,
      intervaloSeg: e.NUBE_INTERVALO_SEG,
      loteMaxEventos: e.NUBE_LOTE_MAX_EVENTOS,
      loteMaxBytes: e.NUBE_LOTE_MAX_BYTES,
      timeoutMs: e.NUBE_TIMEOUT_MS,
    },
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
  claveFirma: config.secretoFirmaEntorno ? 'entorno' : 'generada',
  proxyConfiable: config.trustProxy.length > 0,
  origenesCors: config.corsOrigenes.length,
});
