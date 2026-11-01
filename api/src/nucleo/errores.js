// @ts-check
// Domain error. The HTTP adapter translates `tipo` into a status code.

/** @typedef {'invalido' | 'no-autorizado' | 'prohibido' | 'no-encontrado' | 'conflicto'} TipoError */

export class ErrorDominio extends Error {
  /**
   * @param {string} codigo machine-readable code, e.g. 'PROVEEDOR_NO_ENCONTRADO'
   * @param {string} mensaje user-facing Spanish message (copied verbatim from the Java backend)
   * @param {TipoError} [tipo]
   */
  constructor(codigo, mensaje, tipo = 'invalido') {
    super(mensaje);
    this.name = 'ErrorDominio';
    this.codigo = codigo;
    this.mensaje = mensaje;
    this.tipo = tipo;
  }
}

/** @param {string} mensaje @param {string} [codigo] */
export const invalido = (mensaje, codigo = 'INVALIDO') => new ErrorDominio(codigo, mensaje, 'invalido');
/** @param {string} mensaje @param {string} [codigo] */
export const noEncontrado = (mensaje, codigo = 'NO_ENCONTRADO') => new ErrorDominio(codigo, mensaje, 'no-encontrado');
/** @param {string} mensaje @param {string} [codigo] */
export const conflicto = (mensaje, codigo = 'CONFLICTO') => new ErrorDominio(codigo, mensaje, 'conflicto');
/** @param {string} mensaje @param {string} [codigo] */
export const prohibido = (mensaje, codigo = 'PROHIBIDO') => new ErrorDominio(codigo, mensaje, 'prohibido');
/** @param {string} mensaje @param {string} [codigo] */
export const noAutorizado = (mensaje, codigo = 'NO_AUTORIZADO') => new ErrorDominio(codigo, mensaje, 'no-autorizado');
