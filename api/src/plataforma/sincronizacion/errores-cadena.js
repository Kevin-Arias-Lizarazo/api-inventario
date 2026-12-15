// @ts-check
// Hash-chain core error, copied verbatim from nube-inventario/src/nucleo/errores.js (`ErrorCadena`).
// N1: the local src/nucleo/errores.js is a different file (another ErrorDominio, no chain error), so
// nube's errores.js is NOT copied and the chain core does not import src/nucleo/errores.js: only the
// chain-core error class lives here, next to the copied core.
// Independent of ErrorDominio; host adapters map it. Messages never include record payload contents.

/**
 * @typedef {'modo-desconocido' | 'valor-no-canonico' | 'hash-previo-inconsistente' | 'registro-con-hash'
 *   | 'hash-previo-invalido' | 'sha256-invalido' | 'opciones-invalidas'} CodigoCadena
 */

export class ErrorCadena extends Error {
  /**
   * @param {CodigoCadena} codigo stable machine code
   * @param {string} mensaje
   */
  constructor(codigo, mensaje) {
    super(mensaje);
    this.name = 'ErrorCadena';
    this.codigo = codigo;
  }
}
