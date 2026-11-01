// @ts-check
// Read-only history of every assignment and delivery. No writes, so no transaction/audit/SSE ports.
import { validarFiltrosHistorial, aEntrada } from './dominio.js';

/** @typedef {import('./dominio.js').RegistroHistorial} RegistroHistorial */
/** @typedef {import('./dominio.js').EntradaHistorial} EntradaHistorial */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */

/**
 * @typedef {{
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<RegistroHistorial>,
 * }} RepositorioHistorial
 * paginar validates the filter whitelist, date range and order (same messages as every listing).
 */

/** @param {{ repo: RepositorioHistorial }} p */
export const crearCasosHistorial = ({ repo }) => ({
  /**
   * GET /api/historial-asignaciones
   * @param {ConsultaPaginada} c
   * @returns {import('../../nucleo/paginacion.js').Pagina<EntradaHistorial>}
   */
  paginar(c) {
    validarFiltrosHistorial(c.filtros);
    const pagina = repo.paginar(c);
    return { ...pagina, contenido: pagina.contenido.map(aEntrada) };
  },
});

/** @typedef {ReturnType<typeof crearCasosHistorial>} CasosHistorial */
