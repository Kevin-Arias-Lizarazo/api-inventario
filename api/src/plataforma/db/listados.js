// @ts-check
// Paged, filterable listings with whitelisted fields. Port of Java `Especificaciones`:
// same validation order, same Spanish messages, LIKE with escaped % and _, case-insensitive.
import { and, or, eq, isNull, isNotNull, asc, desc, sql } from 'drizzle-orm';
import { invalido } from '#nucleo/errores.js';

/** @typedef {import('drizzle-orm').SQL} SQL */
/** @typedef {import('drizzle-orm').Column | SQL | import('drizzle-orm').SQL.Aliased} Columna */
/** @typedef {'TEXTO_EXACTO' | 'TEXTO_CONTIENE' | 'ID' | 'NUMERO' | 'FECHA' | 'BOOLEANO' | 'NULO'} TipoFiltro */

/**
 * A filter field: either a column with a type, or a custom predicate (optionally typed for early validation).
 * @typedef {{ columna: Columna, tipo: TipoFiltro } | { predicado: (valor: string) => SQL | undefined, tipo?: TipoFiltro }} CampoFiltro
 */

/**
 * @typedef {{
 *   campos: Record<string, CampoFiltro>,
 *   buscables: Columna[],
 *   ordenables: Record<string, Columna>,
 *   ordenPorDefecto?: string,
 *   id: Columna,
 *   movimientos?: boolean,
 *   fechaMovimiento?: Columna,
 * }} ConfigListado
 * movimientos=true: default order is `fecha desc, id desc` (Java ordenarMovimientos) and
 * fechaDesde/fechaHasta are validated (Java validarRangoFechas).
 */

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const ENTERO = /^[+-]?\d+$/;

/** @param {string} v */
export const escaparLike = (v) => v.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');

/**
 * Case-insensitive "contains" with escaped wildcards.
 * @param {Columna} columna
 * @param {string} valor
 * @returns {SQL}
 */
export const contiene = (columna, valor) =>
  sql`lower(${columna}) LIKE ${'%' + escaparLike(valor.toLowerCase()) + '%'} ESCAPE '\\'`;

/**
 * @param {string} clave
 * @param {string} valor
 * @param {TipoFiltro | undefined} tipo
 */
const validarValor = (clave, valor, tipo) => {
  if (valor == null || valor.trim() === '' || !tipo) return;
  const v = valor.trim().toLowerCase();
  if ((tipo === 'ID' || tipo === 'NUMERO') && !ENTERO.test(valor.trim())) {
    throw invalido(`Valor no numérico en ${clave}: ${valor}`);
  }
  if ((tipo === 'BOOLEANO' || tipo === 'NULO') && v !== 'true' && v !== 'false') {
    throw invalido(`Valor booleano inválido en ${clave}: ${valor}`);
  }
};

/**
 * @param {import('#nucleo/paginacion.js').ConsultaPaginada} c
 * @param {ConfigListado} cfg
 */
export const validar = (c, cfg) => {
  for (const [clave, valor] of Object.entries(c.filtros)) {
    const campo = cfg.campos[clave];
    if (!campo) throw invalido(`Campo de filtro desconocido: ${clave}`);
    validarValor(clave, valor, campo.tipo);
  }
  if (c.q != null && c.q.trim() !== '' && cfg.buscables.length === 0) {
    throw invalido('La búsqueda libre no está configurada para este recurso');
  }
};

/** @param {string} clave @param {string} valor */
const validarFormatoFecha = (clave, valor) => {
  const v = valor.trim();
  const d = new Date(`${v}T00:00:00Z`);
  if (!FECHA_ISO.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw invalido(`Formato de fecha inválido en ${clave}: ${valor}`);
  }
};

/** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
export const validarRangoFechas = (c) => {
  const desde = c.filtros.fechaDesde;
  const hasta = c.filtros.fechaHasta;
  if (desde && desde.trim()) validarFormatoFecha('fechaDesde', desde);
  if (hasta && hasta.trim()) validarFormatoFecha('fechaHasta', hasta);
  if (desde && desde.trim() && hasta && hasta.trim() && desde.trim() > hasta.trim()) {
    throw invalido('La fecha desde no puede ser posterior a la fecha hasta');
  }
};

/**
 * @param {import('#nucleo/paginacion.js').ConsultaPaginada} c
 * @param {ConfigListado} cfg
 * @returns {SQL | undefined}
 */
export const condicion = (c, cfg) => {
  /** @type {(SQL | undefined)[]} */
  const lista = [];
  for (const [clave, valor] of Object.entries(c.filtros)) {
    if (valor == null || valor.trim() === '') continue;
    const campo = cfg.campos[clave];
    if ('predicado' in campo) {
      lista.push(campo.predicado(valor));
      continue;
    }
    const col = campo.columna;
    const v = valor.trim();
    switch (campo.tipo) {
      case 'TEXTO_EXACTO': lista.push(eq(/** @type {any} */ (col), valor)); break;
      case 'TEXTO_CONTIENE': lista.push(contiene(col, valor)); break;
      case 'ID':
      case 'NUMERO': lista.push(eq(/** @type {any} */ (col), Number.parseInt(v, 10))); break;
      case 'FECHA': lista.push(sql`${col} LIKE ${escaparLike(v) + '%'} ESCAPE '\\'`); break;
      case 'BOOLEANO': lista.push(eq(/** @type {any} */ (col), v.toLowerCase() === 'true')); break;
      case 'NULO': lista.push(v.toLowerCase() === 'true' ? isNotNull(/** @type {any} */ (col)) : isNull(/** @type {any} */ (col))); break;
    }
  }
  if (c.q != null && c.q.trim() !== '') {
    const q = /** @type {string} */ (c.q);
    lista.push(or(...cfg.buscables.map((b) => contiene(b, q))));
  }
  const definidas = lista.filter((x) => x !== undefined);
  return definidas.length === 0 ? undefined : and(...definidas);
};

/**
 * @param {import('#nucleo/paginacion.js').ConsultaPaginada} c
 * @param {ConfigListado} cfg
 * @returns {SQL[]}
 */
export const orden = (c, cfg) => {
  let campo = c.orden;
  if (cfg.movimientos && (campo == null || campo.trim() === '')) {
    return [desc(/** @type {any} */ (cfg.fechaMovimiento ?? cfg.ordenables.fecha)), desc(/** @type {any} */ (cfg.id))];
  }
  if (campo == null || campo.trim() === '') campo = cfg.ordenPorDefecto ?? 'id';
  const columna = Object.hasOwn(cfg.ordenables, campo) ? cfg.ordenables[campo] : undefined;
  if (!columna) throw invalido(`Campo de orden no permitido: ${campo}`);
  let direccion = 'asc';
  if (c.dir != null && c.dir.trim() !== '') {
    const d = c.dir.trim().toLowerCase();
    if (d !== 'asc' && d !== 'desc') throw invalido(`Dirección de orden no válida: ${c.dir}`);
    direccion = d;
  }
  const f = direccion === 'desc' ? desc : asc;
  return [f(/** @type {any} */ (columna)), f(/** @type {any} */ (cfg.id))];
};

/**
 * Validates and builds the paged query, delegating the actual SELECTs to the repository
 * (so it can add joins and base conditions such as "not voided").
 * @template F
 * @param {import('#nucleo/paginacion.js').ConsultaPaginada} c
 * @param {ConfigListado} cfg
 * @param {{
 *   base?: SQL | undefined,
 *   contar: (where: SQL | undefined) => number,
 *   listar: (where: SQL | undefined, orderBy: SQL[], limit: number, offset: number) => F[],
 * }} consultas
 * @returns {import('#nucleo/paginacion.js').Pagina<F>}
 */
export const paginar = (c, cfg, consultas) => {
  validar(c, cfg);
  if (cfg.movimientos) validarRangoFechas(c);
  const orderBy = orden(c, cfg);
  const filtros = condicion(c, cfg);
  const where = consultas.base && filtros ? and(consultas.base, filtros) : (consultas.base ?? filtros);
  const total = consultas.contar(where);
  const contenido = consultas.listar(where, orderBy, c.tamano, c.pagina * c.tamano);
  return {
    contenido,
    pagina: c.pagina,
    tamano: c.tamano,
    total,
    totalPaginas: Math.ceil(total / c.tamano),
  };
};
