// @ts-check
// Translates errors to {"mensaje": "..."} with the Java backend's status codes and texts.
// 500s never expose a stack trace; they carry the requestId instead.
import { ZodError } from 'zod';
import multer from 'multer';
import { ErrorDominio } from '#nucleo/errores.js';

/** @type {Record<import('#nucleo/errores.js').TipoError, number>} */
const ESTADOS = {
  invalido: 400,
  'no-autorizado': 401,
  prohibido: 403,
  'no-encontrado': 404,
  conflicto: 409,
};

/** HTTP error raised by the platform itself (auth, CSRF, LECTOR rule...). */
export class ErrorHttp extends Error {
  /** @param {number} estado @param {string} mensaje */
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

export const NO_AUTORIZADO = () => new ErrorHttp(401, 'No autorizado');
export const ACCESO_DENEGADO = () => new ErrorHttp(403, 'Acceso denegado');
export const SOLO_LECTURA = () => new ErrorHttp(403, 'El rol LECTOR solo puede consultar información');

/**
 * First Zod issue as "campo: motivo".
 * @param {ZodError} e
 */
export const mensajeZod = (e) => {
  const i = e.issues[0];
  const campo = i?.path?.length ? i.path.join('.') : 'cuerpo';
  return `${campo}: ${i?.message ?? 'valor inválido'}`;
};

/**
 * @param {import('#dependencias/contratos.js').Registro} registro
 * @returns {import('express').ErrorRequestHandler}
 */
export const manejadorErrores = (registro) => (err, req, res, _next) => {
  const requestId = /** @type {any} */ (req).id ?? null;
  if (res.headersSent) {
    registro.error({ err, requestId }, 'error after headers were sent');
    res.end();
    return;
  }
  /** @param {number} estado @param {Record<string, unknown>} cuerpo */
  const enviar = (estado, cuerpo) => res.status(estado).json(cuerpo);

  if (err instanceof ErrorDominio) return enviar(ESTADOS[err.tipo] ?? 400, { mensaje: err.mensaje });
  if (err instanceof ErrorHttp) return enviar(err.estado, { mensaje: err.message });
  if (err instanceof ZodError) return enviar(400, { mensaje: mensajeZod(err) });
  if (err instanceof multer.MulterError) {
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'El archivo excede el tamaño permitido' : 'Petición multipart inválida';
    return enviar(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, { mensaje });
  }
  const tipo = /** @type {any} */ (err)?.type;
  if (tipo === 'entity.parse.failed') return enviar(400, { mensaje: 'Cuerpo JSON inválido' });
  if (tipo === 'entity.too.large') return enviar(413, { mensaje: 'La petición excede el tamaño permitido' });
  const estado = /** @type {any} */ (err)?.status ?? /** @type {any} */ (err)?.statusCode;
  if (typeof estado === 'number' && estado >= 400 && estado < 500) {
    return enviar(estado, { mensaje: estado === 404 ? 'No encontrado' : 'Petición inválida' });
  }
  registro.error({ err, requestId }, 'unhandled error');
  return enviar(500, { mensaje: 'Error interno del servidor', requestId });
};
