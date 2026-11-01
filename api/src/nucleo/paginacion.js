// @ts-check
// Paged-listing types shared by all modules (pure, no dependencies).

/**
 * @template T
 * @typedef {{ contenido: T[], pagina: number, tamano: number, total: number, totalPaginas: number }} Pagina
 */

/**
 * @typedef {{
 *   pagina: number,
 *   tamano: number,
 *   q: string | null,
 *   orden: string | null,
 *   dir: string | null,
 *   filtros: Record<string, string>,
 * }} ConsultaPaginada
 */

export const RESERVADAS = ['pagina', 'tamano', 'q', 'orden', 'dir'];

/** @param {number | null | undefined} t @param {number} [porDefecto] */
export const tamanoSeguro = (t, porDefecto = 50) => (t == null || !Number.isFinite(t) || t < 1 ? porDefecto : Math.min(t, 100));

/** @param {number | null | undefined} p */
export const paginaSegura = (p) => (p == null || !Number.isFinite(p) || p < 0 ? 0 : p);

/** @param {string | undefined} v @returns {number | null} */
const entero = (v) => (v != null && /^[+-]?\d+$/.test(v.trim()) ? Number.parseInt(v, 10) : null);

/**
 * Same semantics as Java ConsultaPaginada.desdeParams.
 * @param {Record<string, string>} params
 * @param {number} [tamanoPorDefecto]
 * @returns {ConsultaPaginada}
 */
export const consultaDesdeParams = (params, tamanoPorDefecto = 50) => {
  /** @type {Record<string, string>} */
  const filtros = {};
  for (const [k, v] of Object.entries(params)) if (!RESERVADAS.includes(k)) filtros[k] = v;
  return {
    pagina: paginaSegura(entero(params.pagina)),
    tamano: tamanoSeguro(entero(params.tamano), tamanoPorDefecto),
    q: params.q ?? null,
    orden: params.orden ?? null,
    dir: params.dir ?? null,
    filtros,
  };
};

/**
 * In-memory pagination (Java PaginaResultado.deLista).
 * @template T
 * @param {T[]} lista
 * @param {number | null | undefined} pagina
 * @param {number | null | undefined} tamano
 * @returns {Pagina<T>}
 */
export const paginarLista = (lista, pagina, tamano) => {
  const p = paginaSegura(pagina);
  const t = tamanoSeguro(tamano);
  const desde = p * t;
  return {
    contenido: desde >= lista.length ? [] : lista.slice(desde, desde + t),
    pagina: p,
    tamano: t,
    total: lista.length,
    totalPaginas: Math.ceil(lista.length / t),
  };
};
