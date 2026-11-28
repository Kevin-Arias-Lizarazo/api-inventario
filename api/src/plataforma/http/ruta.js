// @ts-check
// The ONLY place allowed to call app.get/post/... Every route declares access policy,
// input schemas and output schema; the server refuses to start if any is missing.
// Per request: policy -> LECTOR rule -> CSRF on writes -> precondition (optional, before any
// upload is read) -> multipart upload -> Zod validation -> handler -> output filter.
import { createReadStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import multer from 'multer';
import { z } from 'zod';
import { ErrorHttp, NO_AUTORIZADO, ACCESO_DENEGADO, SOLO_LECTURA } from './errores.js';
import { COOKIE_CSRF, CABECERA_CSRF } from '../seguridad/csrf.js';
import { MONTO_ENTERO, MONTO_MAXIMO_CENTAVOS, MONTO_DEMASIADO_GRANDE } from '#nucleo/dinero.js';

/** @typedef {'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} Metodo */
/** @typedef {'ROOT' | 'ADMIN' | 'SUPERVISOR' | 'USUARIO' | 'LECTOR'} Nivel */
/** @typedef {'publico' | 'autenticado' | { roles: Nivel[] }} Acceso */

/**
 * @typedef {{ id: number, username: string, nivel: Nivel }} UsuarioSesion
 */

/**
 * @typedef {{ ruta: string, nombreOriginal: string, tamano: number, tipoMime: string }} ArchivoSubido
 */

/**
 * @typedef {{
 *   usuario: UsuarioSesion | null,
 *   sesionId: number | null,
 *   ip: string,
 *   requestId: string,
 *   ruta: string,
 *   auditoria: import('../auditoria/bitacora.js').ContextoAuditoria,
 *   req: import('express').Request,
 *   res: import('express').Response,
 * }} Ctx
 */

/**
 * @typedef {{
 *   params: any,
 *   query: any,
 *   body: any,
 *   archivos: Record<string, ArchivoSubido>,
 * }} Datos
 */

/**
 * @typedef {{
 *   metodo: Metodo,
 *   path: string,
 *   acceso: Acceso,
 *   entrada: { params?: z.ZodType, query?: z.ZodType, body?: z.ZodType },
 *   salida: z.ZodType | null | 'crudo',
 *   handler: (datos: Datos, ctx: Ctx) => unknown,
 *   estado?: number,
 *   permiteLector?: boolean,
 *   csrf?: boolean,
 *   multipart?: { archivos: string[], maxBytes?: number },
 *   precondicion?: (req: import('express').Request) => void | Promise<void>,
 * }} DefinicionRuta
 * salida: Zod schema (response is built with parse, undeclared keys are dropped),
 * null for 204 No Content, or 'crudo' when the handler writes the response itself (PDF, SSE, files).
 * precondicion: cheap check run after the access policy and BEFORE the multipart body is read;
 * throwing (ErrorDominio / ErrorHttp) rejects the request without writing any temp file (SEG-1).
 * It must not trust the body: only the method, path, headers and session are available.
 */

const LECTURA = new Set(['GET', 'HEAD', 'OPTIONS']);
const METODOS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_MULTIPART = 10 * 1024 * 1024;

/** Output did not match its schema: a server bug, never the client's fault. */
class ErrorSalida extends Error {}

/** @param {DefinicionRuta} d */
const validarDefinicion = (d) => {
  const id = `${d?.metodo} ${d?.path}`;
  if (!d || !METODOS.has(d.metodo)) throw new Error(`Route ${id}: invalid method`);
  if (typeof d.path !== 'string' || !d.path.startsWith('/')) throw new Error(`Route ${id}: invalid path`);
  if (d.acceso === undefined) throw new Error(`Route ${id}: missing "acceso"`);
  if (d.acceso !== 'publico' && d.acceso !== 'autenticado' && !(Array.isArray(d.acceso?.roles) && d.acceso.roles.length > 0)) {
    throw new Error(`Route ${id}: invalid "acceso"`);
  }
  if (!d.entrada || typeof d.entrada !== 'object') throw new Error(`Route ${id}: missing "entrada"`);
  if (!('salida' in d) || d.salida === undefined) throw new Error(`Route ${id}: missing "salida"`);
  if (typeof d.handler !== 'function') throw new Error(`Route ${id}: missing "handler"`);
  if (d.path.includes(':') && !d.entrada.params) throw new Error(`Route ${id}: path params require entrada.params`);
  if (d.precondicion !== undefined && typeof d.precondicion !== 'function') throw new Error(`Route ${id}: invalid "precondicion"`);
};

/**
 * Static segments before params, so /paginado wins over /:id regardless of registration order.
 * @param {string} a @param {string} b
 */
const compararRutas = (a, b) => {
  const sa = a.split('/');
  const sb = b.split('/');
  for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
    const pa = sa[i].startsWith(':') || sa[i].startsWith('*');
    const pb = sb[i].startsWith(':') || sb[i].startsWith('*');
    if (pa !== pb) return pa ? 1 : -1;
  }
  return sb.length - sa.length;
};

/**
 * @param {{
 *   csrf: import('../seguridad/csrf.js').Csrf,
 *   registro: import('#dependencias/contratos.js').Registro,
 *   dirTemporal: string,
 * }} deps
 * dirTemporal: folder for multipart uploads (C18: DATA_DIR/tmp on disk, never the /tmp tmpfs).
 */
export const crearRegistroRutas = ({ csrf, registro, dirTemporal }) => {
  /** @type {DefinicionRuta[]} */
  const definiciones = [];

  /** @param {DefinicionRuta} def */
  const ruta = (def) => {
    validarDefinicion(def);
    if (definiciones.some((d) => d.metodo === def.metodo && d.path === def.path)) {
      throw new Error(`Route ${def.metodo} ${def.path} registered twice`);
    }
    definiciones.push(def);
  };

  /** @param {DefinicionRuta} def @returns {import('express').RequestHandler} */
  const politica = (def) => (req, _res, next) => {
    const usuario = /** @type {any} */ (req).usuario ?? null;
    if (def.acceso !== 'publico' && !usuario) return next(NO_AUTORIZADO());
    if (usuario?.nivel === 'LECTOR' && !LECTURA.has(req.method) && !def.permiteLector) return next(SOLO_LECTURA());
    if (typeof def.acceso === 'object' && !def.acceso.roles.includes(usuario.nivel)) return next(ACCESO_DENEGADO());
    if (!LECTURA.has(req.method) && def.csrf !== false) {
      const cabecera = req.get(CABECERA_CSRF);
      const cookie = req.cookies?.[COOKIE_CSRF];
      if (!csrf.valido(cabecera, cookie)) return next(ACCESO_DENEGADO());
    }
    next();
  };

  /**
   * Runs the route's precondition before any body is read (SEG-1).
   * @param {DefinicionRuta} def @returns {import('express').RequestHandler | null}
   */
  const precondicion = (def) => {
    const verificar = def.precondicion;
    if (!verificar) return null;
    return async (req, _res, next) => {
      try {
        await verificar(req);
      } catch (err) {
        next(err ?? new Error(`Precondition of ${def.metodo} ${def.path} failed`));
        return;
      }
      next();
    };
  };

  /** @param {DefinicionRuta} def @returns {import('express').RequestHandler | null} */
  const subidas = (def) => {
    if (!def.multipart) return null;
    const max = def.multipart.maxBytes ?? MAX_MULTIPART;
    return multer({
      dest: dirTemporal,
      limits: { fileSize: max, files: def.multipart.archivos.length, fields: 20, parts: 30, fieldSize: 64 * 1024 },
    }).fields(def.multipart.archivos.map((name) => ({ name, maxCount: 1 })));
  };

  /** @param {DefinicionRuta} def @returns {import('express').RequestHandler} */
  const ejecutar = (def) => async (req, res, next) => {
    /** @type {Record<string, ArchivoSubido>} */
    const archivos = {};
    const temporales = /** @type {string[]} */ ([]);
    const archivosReq = /** @type {Record<string, Express.Multer.File[]> | undefined} */ (/** @type {any} */ (req).files);
    if (archivosReq && !Array.isArray(archivosReq)) {
      for (const [campo, lista] of Object.entries(archivosReq)) {
        const f = lista[0];
        temporales.push(f.path);
        if (f.size > 0) archivos[campo] = { ruta: f.path, nombreOriginal: f.originalname, tamano: f.size, tipoMime: f.mimetype };
      }
    }
    const limpiar = () => Promise.all(temporales.map((t) => rm(t, { force: true }))).catch(() => {});
    res.on('close', limpiar);
    try {
      const datos = {
        params: def.entrada.params ? def.entrada.params.parse(req.params) : {},
        query: def.entrada.query ? def.entrada.query.parse({ ...req.query }) : {},
        body: def.entrada.body ? def.entrada.body.parse(req.body ?? {}) : undefined,
        archivos,
      };
      const usuario = /** @type {UsuarioSesion | null} */ (/** @type {any} */ (req).usuario ?? null);
      const sesionId = /** @type {number | null} */ (/** @type {any} */ (req).sesionId ?? null);
      const requestId = String(/** @type {any} */ (req).id ?? '');
      const rutaTexto = `${req.method} ${req.originalUrl.split('?')[0]}`;
      /** @type {Ctx} */
      const ctx = {
        usuario,
        sesionId,
        ip: req.ip ?? 'desconocida',
        requestId,
        ruta: rutaTexto,
        auditoria: {
          actor: { usuarioId: usuario?.id ?? null, username: usuario?.username ?? null, nivel: usuario?.nivel ?? null, sesionId },
          origen: { ip: req.ip ?? null, requestId, ruta: rutaTexto },
        },
        req,
        res,
      };
      const resultado = await def.handler(datos, ctx);
      if (def.salida === 'crudo') return;
      if (def.salida === null) {
        res.status(def.estado ?? 204).end();
        return;
      }
      const r = def.salida.safeParse(resultado);
      if (!r.success) throw new ErrorSalida(`Output of ${def.metodo} ${def.path} does not match its schema: ${r.error.message}`);
      res.status(def.estado ?? 200).json(r.data);
    } catch (err) {
      if (err instanceof ErrorSalida) {
        registro.error({ err }, 'response schema mismatch');
        return next(new ErrorHttp(500, 'Error interno del servidor'));
      }
      next(err);
    }
  };

  /**
   * Mounts all declared routes on the app, most specific first.
   * @param {import('express').Express} app
   */
  const montar = (app) => {
    const ordenadas = [...definiciones].sort((a, b) => compararRutas(a.path, b.path));
    for (const def of ordenadas) {
      /** @type {import('express').RequestHandler[]} */
      const cadena = [politica(def)];
      // The precondition goes before multer so a rejected request never writes a temp file.
      const pre = precondicion(def);
      if (pre) cadena.push(pre);
      const sub = subidas(def);
      if (sub) cadena.push(sub);
      cadena.push(ejecutar(def));
      const m = /** @type {'get' | 'post' | 'put' | 'patch' | 'delete'} */ (def.metodo.toLowerCase());
      app[m](def.path, ...cadena);
    }
  };

  return { ruta, montar, definiciones };
};

/** @typedef {ReturnType<typeof crearRegistroRutas>['ruta']} Ruta */

// ---- Download helpers for 'crudo' routes ----

/**
 * Sends an in-memory attachment (PDF reports).
 * @param {import('express').Response} res
 * @param {{ datos: Buffer, nombre: string, tipo: string }} a
 */
export const enviarBuffer = (res, a) => {
  res.status(200);
  res.setHeader('Content-Type', a.tipo);
  res.setHeader('Content-Disposition', `attachment; filename="${a.nombre}"`);
  res.setHeader('Content-Length', String(a.datos.length));
  res.end(a.datos);
};

/**
 * Streams a file as an attachment (backups) without loading it in memory.
 * borrar: delete the file once sent (temporary archives).
 * @param {import('express').Response} res
 * @param {{ ruta: string, nombre: string, tipo: string, borrar?: boolean }} a
 * @returns {Promise<void>}
 */
export const enviarArchivo = async (res, a) => {
  try {
    const { size } = await stat(a.ruta);
    res.status(200);
    res.setHeader('Content-Type', a.tipo);
    res.setHeader('Content-Disposition', `attachment; filename="${a.nombre}"`);
    res.setHeader('Content-Length', String(size));
    try {
      await pipeline(createReadStream(a.ruta), res);
    } catch {
      // Client aborted or read failed after headers were sent: just drop the connection.
      res.destroy();
    }
  } finally {
    if (a.borrar) await rm(a.ruta, { force: true }).catch(() => {});
  }
};

// ---- Shared schemas used by many modules ----

/** Positive integer path id. */
export const IdParams = z.strictObject({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

/** Free-form query for paged listings: whitelists are enforced by plataforma/db/listados.js. */
export const ConsultaQuery = z.record(z.string().max(64), z.string().max(500));

/**
 * Money input (C5): integer cents. Empty text -> null and integer text is accepted (Jackson-like
 * leniency); decimals, exponents or other text -> 400 "El monto debe ser un número entero de centavos".
 * @param {number} [min] smallest accepted amount (inclusive)
 * @param {string} [mensajeMin] message when below `min`
 */
export const CentavosEntrada = (min, mensajeMin) => {
  let n = z.number({ error: MONTO_ENTERO }).int({ error: MONTO_ENTERO })
    .max(MONTO_MAXIMO_CENTAVOS, { error: MONTO_DEMASIADO_GRANDE })
    .min(-MONTO_MAXIMO_CENTAVOS, { error: MONTO_DEMASIADO_GRANDE });
  if (min != null) n = n.min(min, { error: mensajeMin ?? MONTO_ENTERO });
  return z.preprocess((v) => {
    if (typeof v !== 'string') return v;
    const s = v.trim();
    if (s === '') return null;
    return /^-?\d{1,16}$/.test(s) ? Number(s) : v;
  }, n.nullable()).optional();
};

/** Empty body (writes that take no input). */
export const SinCuerpo = z.unknown();

/**
 * Paged response schema.
 * @template {z.ZodType} T
 * @param {T} elemento
 */
export const PaginaSalida = (elemento) =>
  z.object({
    contenido: z.array(elemento),
    pagina: z.number().int(),
    tamano: z.number().int(),
    total: z.number().int(),
    totalPaginas: z.number().int(),
  });
