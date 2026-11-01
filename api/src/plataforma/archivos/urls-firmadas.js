// @ts-check
// C1: /archivos/* requires a signed URL (HMAC, 10 min). The API stores bare "/archivos/<name>"
// and signs it when serializing (fotoUrl, firmaUrl...). Incoming URLs are normalized back.

const VIGENCIA_MS = 10 * 60 * 1000;
const PREFIJO = '/archivos/';
// New uploads are "<uuid32>.<ext>"; legacy Java uploads keep their original extension.
// Never allows path separators or dot-dot.
export const NOMBRE_VALIDO = /^[A-Za-z0-9_-]{1,64}\.[A-Za-z0-9]{1,5}$/;

/**
 * @param {{ secreto: string, resumen: import('#dependencias/contratos.js').Resumen, reloj: import('#dependencias/contratos.js').Reloj }} deps
 */
export const crearUrlsFirmadas = ({ secreto, resumen, reloj }) => {
  /** @param {string} nombre @param {number} exp */
  const firma = (nombre, exp) => resumen.hmac(secreto, `archivo:${nombre}:${exp}`);

  /**
   * Strips query/host from a stored or client-sent file URL: "/archivos/<name>" or null.
   * @param {string | null | undefined} url
   * @returns {string | null}
   */
  const normalizar = (url) => {
    if (url == null || url === '') return url ?? null;
    let ruta = url;
    try {
      ruta = new URL(url, 'http://local').pathname;
    } catch {
      return url;
    }
    return ruta.startsWith(PREFIJO) ? ruta : url;
  };

  /**
   * Signs a stored file URL. Non-/archivos/ URLs are returned unchanged.
   * @param {string | null | undefined} url
   * @returns {string | null}
   */
  const firmar = (url) => {
    const base = normalizar(url);
    if (!base || !base.startsWith(PREFIJO)) return base ?? null;
    const nombre = base.slice(PREFIJO.length);
    const exp = Math.floor((reloj.ahora().getTime() + VIGENCIA_MS) / 1000);
    return `${base}?exp=${exp}&sig=${firma(nombre, exp)}`;
  };

  /**
   * @param {string} nombre
   * @param {string | undefined} exp
   * @param {string | undefined} sig
   */
  const valida = (nombre, exp, sig) => {
    if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
    if (Number(exp) * 1000 < reloj.ahora().getTime()) return false;
    return resumen.igualesTiempoConstante(sig, firma(nombre, Number(exp)));
  };

  return { firmar, normalizar, valida };
};

/** @typedef {ReturnType<typeof crearUrlsFirmadas>} UrlsFirmadas */
