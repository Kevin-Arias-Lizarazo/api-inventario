// @ts-check
// Domain error (the HTTP adapter translates `tipo` into a status code), its two subclasses whose
// response carries data (ErrorSecuencia, ErrorLimite), the infrastructure error and the hash-chain
// core error.

/** @typedef {'invalido' | 'no-autorizado' | 'prohibido' | 'no-encontrado' | 'conflicto' | 'limite'} TipoError */

export class ErrorDominio extends Error {
  /**
   * @param {string} codigo machine-readable code, e.g. 'DISPOSITIVO_REVOCADO'
   * @param {string} mensaje user-facing Spanish message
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

/**
 * Out-of-sequence or divergent lote (409). `esperado` tells the client where to resume: the next seq and
 * the hash it must chain to. Only those two fields are kept, so nothing else can reach the response.
 */
export class ErrorSecuencia extends ErrorDominio {
  /**
   * @param {string} mensaje user-facing Spanish message ('Lote fuera de secuencia', 'Cadena divergente')
   * @param {{ seq: number, hashPrevio: string }} esperado
   * @param {string} [codigo]
   */
  constructor(mensaje, esperado, codigo = 'LOTE_FUERA_DE_SECUENCIA') {
    if (!esperado || !Number.isSafeInteger(esperado.seq) || esperado.seq < 1 || typeof esperado.hashPrevio !== 'string') {
      throw new TypeError('ErrorSecuencia needs esperado { seq: integer >= 1, hashPrevio: string }');
    }
    super(codigo, mensaje, 'conflicto');
    this.name = 'ErrorSecuencia';
    this.esperado = { seq: esperado.seq, hashPrevio: esperado.hashPrevio };
  }
}

/** Rate limit or lockout (429). `reintentarEnSeg` becomes the Retry-After header, rounded up to whole seconds. */
export class ErrorLimite extends ErrorDominio {
  /**
   * @param {string} mensaje user-facing Spanish message
   * @param {number} reintentarEnSeg seconds until a retry may succeed; finite and > 0
   * @param {string} [codigo]
   */
  constructor(mensaje, reintentarEnSeg, codigo = 'LIMITE_EXCEDIDO') {
    if (typeof reintentarEnSeg !== 'number' || !Number.isFinite(reintentarEnSeg) || reintentarEnSeg <= 0) {
      throw new TypeError('ErrorLimite needs reintentarEnSeg: a finite number > 0');
    }
    super(codigo, mensaje, 'limite');
    this.name = 'ErrorLimite';
    this.reintentarEnSeg = Math.ceil(reintentarEnSeg);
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

// Driver error names (MongoServerError, DatabaseError) and codes (28P01, ECONNREFUSED, 11000).
// Anything else may be attacker- or URL-shaped text and is dropped.
const NOMBRE_SEGURO = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const CODIGO_SEGURO = /^[A-Za-z0-9_]{1,32}$/;

/**
 * Summary of a driver error that is safe to keep: its class name and code only. Never the message, the
 * stack, nested causes or any other field (pg and mongodb errors may carry the connection string).
 * @param {unknown} err
 * @returns {{ nombre: string | undefined, codigo: string | undefined }}
 */
const resumirCausa = (err) => {
  const e = typeof err === 'object' && err !== null ? /** @type {{ name?: unknown, code?: unknown }} */ (err) : {};
  const codigo = typeof e.code === 'string' || typeof e.code === 'number' ? String(e.code) : undefined;
  return {
    nombre: typeof e.name === 'string' && NOMBRE_SEGURO.test(e.name) ? e.name : undefined,
    codigo: codigo !== undefined && CODIGO_SEGURO.test(codigo) ? codigo : undefined,
  };
};

/**
 * Infrastructure failure (database, connection, external service). Deliberately NOT an ErrorDominio:
 * `disponible: false` means the dependency cannot serve now (the HTTP adapter answers 503), `true` means
 * it answered but the operation failed (generic 500). `message` is fixed text that never contains host,
 * port, URI, user, password or SQL. The driver error itself is never retained: the non-enumerable `cause`
 * holds only `{ nombre, codigo }` (class name and code), so util.inspect, logs and serializers cannot
 * print a connection string that the driver put in its message or fields.
 */
export class ErrorInfraestructura extends Error {
  /**
   * @param {string} codigo stable machine code, e.g. 'POSTGRES_NO_DISPONIBLE'
   * @param {string} mensaje fixed Spanish text, free of connection data and SQL
   * @param {{ disponible?: boolean, cause?: unknown }} [opciones] `cause` is reduced to `{ nombre, codigo }`
   */
  constructor(codigo, mensaje, { disponible = false, cause } = {}) {
    super(mensaje, cause === undefined ? undefined : { cause: resumirCausa(cause) });
    this.name = 'ErrorInfraestructura';
    this.codigo = codigo;
    this.disponible = disponible;
  }
}

/**
 * @typedef {'modo-desconocido' | 'valor-no-canonico' | 'hash-previo-inconsistente' | 'registro-con-hash'
 *   | 'hash-previo-invalido' | 'sha256-invalido' | 'opciones-invalidas'} CodigoCadena
 */

/**
 * Hash-chain core error. Independent of ErrorDominio; host adapters map it.
 * Messages never include record payload contents.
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
