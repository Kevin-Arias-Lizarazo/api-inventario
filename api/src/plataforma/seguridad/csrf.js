// @ts-check
// Signed double-submit CSRF (replaces Spring's CookieCsrfTokenRepository; csurf is abandoned).
// GET /api/auth/csrf returns {token} and sets cookie XSRF-TOKEN; writes must send X-XSRF-TOKEN
// equal to the cookie and with a valid HMAC.

export const COOKIE_CSRF = 'XSRF-TOKEN';
export const CABECERA_CSRF = 'x-xsrf-token';

/**
 * @param {{ secreto: string, resumen: import('#dependencias/contratos.js').Resumen, aleatorio: import('#dependencias/contratos.js').Aleatorio }} deps
 */
export const crearCsrf = ({ secreto, resumen, aleatorio }) => {
  const firmar = (/** @type {string} */ valor) => resumen.hmac(secreto, `csrf:${valor}`);

  return {
    /** @returns {string} */
    emitir() {
      const valor = aleatorio.token(24);
      return `${valor}.${firmar(valor)}`;
    },

    /**
     * @param {string | undefined} cabecera
     * @param {string | undefined} cookie
     */
    valido(cabecera, cookie) {
      if (!cabecera || !cookie) return false;
      if (!resumen.igualesTiempoConstante(cabecera, cookie)) return false;
      const i = cabecera.lastIndexOf('.');
      if (i <= 0) return false;
      return resumen.igualesTiempoConstante(cabecera.slice(i + 1), firmar(cabecera.slice(0, i)));
    },
  };
};

/** @typedef {ReturnType<typeof crearCsrf>} Csrf */
