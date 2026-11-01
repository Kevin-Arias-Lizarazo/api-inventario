// @ts-check
// System clock. Local formats use the container TZ (America/Bogota), like the Java backend.

/** @param {number} n @param {number} [w] */
const p = (n, w = 2) => String(n).padStart(w, '0');

/**
 * @param {string} zona IANA time zone
 * @returns {import('./contratos.js').Reloj}
 */
export const crearRelojSistema = (zona) => {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  });
  /** @param {Date} d */
  const partes = (d) => {
    /** @type {Record<string, string>} */
    const r = {};
    for (const x of fmt.formatToParts(d)) r[x.type] = x.value;
    return r;
  };
  return {
    ahora: () => new Date(),
    ahoraIso: () => new Date().toISOString(),
    ahoraLocalIso: () => {
      const d = new Date();
      const r = partes(d);
      return `${r.year}-${r.month}-${r.day}T${r.hour}:${r.minute}:${r.second}.${p(d.getMilliseconds(), 3)}`;
    },
    hoyLocal: () => {
      const r = partes(new Date());
      return `${r.year}-${r.month}-${r.day}`;
    },
  };
};
