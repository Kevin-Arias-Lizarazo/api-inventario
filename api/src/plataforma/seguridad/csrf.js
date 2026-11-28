// @ts-check
// Signed double-submit CSRF (replaces Spring's CookieCsrfTokenRepository; csurf is abandoned).
// GET /api/auth/csrf returns {token} and sets cookie XSRF-TOKEN; writes must send X-XSRF-TOKEN
// equal to the cookie and with a valid HMAC.
// SEG-2: like CookieCsrfTokenRepository, a cookie that already carries a validly signed token is
// reused instead of being overwritten, so loading another tab keeps the open tabs working.

export const COOKIE_CSRF = 'XSRF-TOKEN';
export const CABECERA_CSRF = 'x-xsrf-token';

/**
 * @param {{ secreto: string, resumen: import('#dependencias/contratos.js').Resumen, aleatorio: import('#dependencias/contratos.js').Aleatorio }} deps
 */
export const crearCsrf = ({ secreto, resumen, aleatorio }) => {
  const firmar = (/** @type {string} */ valor) => resumen.hmac(secreto, `csrf:${valor}`);

  /**
   * True when the token is "<value>.<HMAC of value>" signed with this secret.
   * @param {string} token
   */
  const firmado = (token) => {
    const i = token.lastIndexOf('.');
    if (i <= 0) return false;
    return resumen.igualesTiempoConstante(token.slice(i + 1), firmar(token.slice(0, i)));
  };

  return {
    /** @returns {string} */
    emitir() {
      const valor = aleatorio.token(24);
      return `${valor}.${firmar(valor)}`;
    },

    /**
     * The cookie token when it is validly signed (to be reused), otherwise null.
     * @param {unknown} cookie
     * @returns {string | null}
     */
    vigente(cookie) {
      return typeof cookie === 'string' && firmado(cookie) ? cookie : null;
    },

    /**
     * @param {string | undefined} cabecera
     * @param {string | undefined} cookie
     */
    valido(cabecera, cookie) {
      if (!cabecera || !cookie) return false;
      if (!resumen.igualesTiempoConstante(cabecera, cookie)) return false;
      return firmado(cabecera);
    },
  };
};

/** @typedef {ReturnType<typeof crearCsrf>} Csrf */
