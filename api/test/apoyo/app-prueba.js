// @ts-check
// Minimal Express app built with the real crearApp() and ruta() for HTTP-level security tests.
// No databases: sessions and rate limits are stubbed; routes are registered by each test.
import { cargarConfig } from '../../src/config/index.js';
import { crearApp } from '../../src/plataforma/http/app.js';
import { crearRegistroRutas } from '../../src/plataforma/http/ruta.js';
import { crearCsrf } from '../../src/plataforma/seguridad/csrf.js';
import { crearRegistroPino } from '../../src/dependencias/registro-pino.js';
import { crearAleatorioNode, crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SECRETO_PRUEBA = 'k9TqW2mZr7Lx4Pv8Hc3Nb6Yd1Fs5Gj0Ae';

/**
 * @param {{
 *   env?: Record<string, string>,
 *   registrar?: (ruta: import('../../src/plataforma/http/ruta.js').Ruta, extras: { csrf: import('../../src/plataforma/seguridad/csrf.js').Csrf }) => void,
 *   sesiones?: Partial<import('../../src/plataforma/seguridad/sesiones.js').Sesiones>,
 *   limites?: ReturnType<typeof import('../../src/plataforma/seguridad/limites.js').crearLimites>,
 *   alProxySinConfigurar?: () => void,
 * }} [opciones]
 */
export const iniciarAppPrueba = async ({ env = {}, registrar = () => {}, sesiones = {}, limites, alProxySinConfigurar } = {}) => {
  const config = cargarConfig({ NODE_ENV: 'test', SECRETO_FIRMA: SECRETO_PRUEBA, LOG_NIVEL: 'silent', ...env });
  const base = crearRegistroPino({ nivel: 'silent' });
  /** @type {{ nivel: string, objeto: unknown, mensaje: string | undefined }[]} */
  const avisos = [];
  /** @type {import('../../src/dependencias/contratos.js').Registro} */
  const registro = {
    ...base,
    warn: (o, m) => { avisos.push({ nivel: 'warn', objeto: o, mensaje: m }); },
    error: (o, m) => { avisos.push({ nivel: 'error', objeto: o, mensaje: m }); },
  };
  const resumen = crearResumenNode();
  const aleatorio = crearAleatorioNode();
  const deps = /** @type {import('../../src/dependencias/contratos.js').Dependencias} */ (/** @type {unknown} */ ({
    registro, resumen, aleatorio, reloj: crearRelojSistema(config.zonaHoraria),
  }));
  const csrf = crearCsrf({ secreto: SECRETO_PRUEBA, resumen, aleatorio });
  // Multipart uploads go to the configured temp folder (C18); an isolated one keeps tests apart.
  const dirTemporal = mkdtempSync(path.join(os.tmpdir(), 'api-prueba-'));
  const rutas = crearRegistroRutas({ csrf, registro, dirTemporal });
  registrar(rutas.ruta, { csrf });
  /** @type {import('express').RequestHandler} */
  const pasar = (_req, _res, next) => next();
  const app = crearApp({
    config,
    deps,
    sesiones: /** @type {any} */ ({ porAccess: () => null, ...sesiones }),
    limites: limites ?? /** @type {any} */ ({ global: pasar, auth: pasar, purgar() {} }),
    logAccesos: /** @type {any} */ ({ escribir() {}, purgar: async () => {} }),
    rutas,
    alProxySinConfigurar,
  });
  /** @type {import('node:http').Server} */
  const servidor = await new Promise((resolver) => {
    const s = app.listen(0, '127.0.0.1', () => resolver(s));
  });
  const direccion = /** @type {import('node:net').AddressInfo} */ (servidor.address());
  return {
    url: `http://127.0.0.1:${direccion.port}`,
    avisos,
    csrf,
    /** @returns {Promise<void>} */
    cerrar: () => new Promise((r) => { servidor.close(() => { rmSync(dirTemporal, { recursive: true, force: true }); r(); }); }),
  };
};
