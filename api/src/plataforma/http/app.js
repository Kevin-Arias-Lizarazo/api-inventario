// @ts-check
// Express application: security headers, CORS, limits, authentication, access log,
// declared routes (via ruta()), SPA and error handler.
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { manejadorErrores, ACCESO_DENEGADO } from './errores.js';

const LECTURA = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * @param {{
 *   config: import('#config/index.js').Config,
 *   deps: import('#dependencias/contratos.js').Dependencias,
 *   sesiones: import('../seguridad/sesiones.js').Sesiones,
 *   limites: ReturnType<typeof import('../seguridad/limites.js').crearLimites>,
 *   logAccesos: import('../auditoria/log-accesos.js').LogAccesos,
 *   rutas: ReturnType<typeof import('./ruta.js').crearRegistroRutas>,
 *   alProxySinConfigurar?: () => void,
 * }} opciones
 * @returns {import('express').Express}
 */
export const crearApp = ({ config, deps, sesiones, limites, logAccesos, rutas, alProxySinConfigurar = () => {} }) => {
  const app = express();
  app.disable('x-powered-by');
  // S5: trust X-Forwarded-For only from an explicit proxy list; req.ip is used everywhere.
  app.set('trust proxy', config.trustProxy.length > 0 ? config.trustProxy : false);
  app.set('etag', false);

  // Behind a proxy without TRUST_PROXY every client shares the proxy IP, so the per-IP login block
  // and rate limits would hit everybody. Keep the safe default, but warn the operator once.
  if (config.trustProxy.length === 0) {
    let avisado = false;
    app.use((req, _res, next) => {
      if (!avisado && req.get('x-forwarded-for') !== undefined) {
        avisado = true;
        deps.registro.warn(
          { ipProxy: req.socket.remoteAddress ?? null },
          'X-Forwarded-For received but TRUST_PROXY is empty: every client is seen as the proxy IP. Set TRUST_PROXY to the proxy IP',
        );
        // Also surfaced to the operator in GET /api/sistema/estado (no IP there).
        alProxySinConfigurar();
      }
      next();
    });
  }

  app.use(
    pinoHttp({
      logger: /** @type {any} */ (deps.registro.nativo),
      genReqId: (req, res) => {
        const id = deps.aleatorio.uuid();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/cambios/suscripcion' },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'same-origin' },
      hsts: config.entorno === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );

  const origenes = new Set(config.corsOrigenes);
  app.use(
    cors({
      origin: (/** @type {string | undefined} */ origen, /** @type {(e: Error | null, ok?: boolean) => void} */ cb) => cb(null, origen !== undefined && origenes.has(origen)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-XSRF-TOKEN', 'X-Install-Token'],
      maxAge: 600,
    }),
  );

  // Writes with a foreign Origin are rejected (CORS is not auth, but this closes cross-site writes).
  app.use((req, _res, next) => {
    const origen = req.get('origin');
    if (!origen || LECTURA.has(req.method)) return next();
    const propio = `${req.protocol}://${req.get('host')}`;
    if (origen === propio || origenes.has(origen)) return next();
    next(ACCESO_DENEGADO());
  });

  app.use('/api', limites.global);
  app.use(['/api/auth', '/api/instalacion'], limites.auth);

  // strict: false because POST /api/importar/{recurso} receives a JSON string (Java @RequestBody String);
  // every route still validates its body with Zod, so primitives are rejected elsewhere.
  app.use(express.json({ limit: '1mb', strict: false }));
  app.use(express.text({ type: ['text/plain', 'text/csv'], limit: '1mb' }));
  app.use(cookieParser());

  // Bearer authentication (Java TokenAuthFiltro). No session -> anonymous; policy decides later.
  app.use((req, _res, next) => {
    const auth = req.get('authorization');
    if (auth?.startsWith('Bearer ')) {
      const s = sesiones.porAccess(auth.slice(7).trim());
      if (s) {
        /** @type {any} */ (req).usuario = { id: s.usuarioId, username: s.username, nivel: s.nivel };
        /** @type {any} */ (req).sesionId = s.id;
      }
    }
    next();
  });

  // Access log for /api/** (Java FiltroRegistroPeticiones).
  app.use('/api', (req, res, next) => {
    const inicio = process.hrtime.bigint();
    res.on('finish', () => {
      const u = /** @type {any} */ (req).usuario;
      logAccesos.escribir({
        fecha: deps.reloj.ahoraIso(),
        usuario: u?.username ?? 'anonimo',
        rol: u?.nivel ?? null,
        ip: req.ip ?? 'desconocida',
        metodo: req.method,
        ruta: req.originalUrl,
        recurso: null,
        accion: 'PETICION',
        resultado: String(res.statusCode),
        duracionMs: Number((process.hrtime.bigint() - inicio) / 1_000_000n),
        detalle: null,
        requestId: String(/** @type {any} */ (req).id ?? ''),
      });
    });
    next();
  });

  rutas.montar(app);

  // Unknown API paths: Spring answered 401 to anonymous (anyRequest().authenticated()) and 404 otherwise.
  app.use('/api', (req, res) => {
    if (!(/** @type {any} */ (req).usuario)) res.status(401).json({ mensaje: 'No autorizado' });
    else res.status(404).json({ mensaje: 'No encontrado' });
  });

  // SPA: static assets and client-side routes (Java SpaForwardFiltro).
  if (config.dirSpa && existsSync(path.join(config.dirSpa, 'index.html'))) {
    const indice = path.join(config.dirSpa, 'index.html');
    app.use(express.static(config.dirSpa, { index: 'index.html', maxAge: '1h', fallthrough: true }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/archivos/') || req.path.startsWith('/assets/')) return next();
      const ultimo = req.path.slice(req.path.lastIndexOf('/') + 1);
      if (ultimo.includes('.')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indice);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ mensaje: 'No encontrado' });
  });
  app.use(manejadorErrores(deps.registro));
  return app;
};
