// @ts-check
// Environment configuration validated with Zod at startup. The server does not start if invalid.
import path from 'node:path';
import { z } from 'zod';

const lista = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));

const Entorno = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().default('0.0.0.0'),
  TZ: z.string().default('America/Bogota'),
  DATA_DIR: z.string().min(1).default('./data'),
  INVENTARIO_DB: z.string().optional(),
  SESIONES_DB: z.string().optional(),
  APP_UPLOADS_DIR: z.string().optional(),
  APP_LOGS_DIR: z.string().optional(),
  APP_BACKUPS_DIR: z.string().optional(),
  AUTH_SECRET_FILE: z.string().optional(),
  AUTH_RECOVERY_SECRET: z.string().default(''),
  SECRETO_FIRMA: z.string().min(32, 'SECRETO_FIRMA must have at least 32 characters'),
  CORS_ORIGENES: lista,
  TRUST_PROXY: lista,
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
 *   secretoFirma: string,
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
  SECRETO_FIRMA: 'falta o tiene menos de 32 caracteres. En Windows ejecute scripts\\Instalar-Api.ps1 (lo genera en api\\.env); en Linux: openssl rand -hex 32',
  INSTALL_TOKEN: 'solo para pruebas automatizadas: bórrela de api/.env en producción',
  PORT: 'debe ser un número entre 1 y 65535',
  PASSWORD_MIN: 'debe ser un número entre 8 y 72',
  NODE_ENV: 'use development, test o production',
  LOG_NIVEL: 'use fatal, error, warn, info, debug, trace o silent',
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
    secretoFirma: e.SECRETO_FIRMA,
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
