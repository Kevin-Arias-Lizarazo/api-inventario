// @ts-check
// Read-only project detail (materials, labour, other expenses and totals). No writes, so no
// transaction/audit/SSE ports.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { lineaMaterial, lineaEmpleado, totalizar } from './dominio.js';

/** @typedef {import('./dominio.js').DetalleProyecto} DetalleProyecto */
/** @typedef {{ desde: string | null, hasta: string | null }} Rango */

/**
 * @typedef {{
 *   proyecto: (id: number) => import('./dominio.js').ProyectoResumen | null,
 *   materiales: (proyectoId: number, r: Rango) => import('./dominio.js').FilaMaterial[],
 *   empleados: (proyectoId: number, r: Rango) => import('./dominio.js').FilaEmpleado[],
 *   otrosGastos: (proyectoId: number, r: Rango) => import('./dominio.js').OtroGasto[],
 * }} RepositorioDetalle
 */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {string | null | undefined} v
 * @param {string} campo
 */
const fecha = (v, campo) => {
  if (v == null || v.trim() === '') return null;
  const f = v.trim();
  if (!FECHA.test(f)) throw invalido(`Formato de fecha inválido para ${campo}: ${f}`);
  return f;
};

/** @param {{ repo: RepositorioDetalle, decimal: import('./dominio.js').Aritmetica }} p */
export const crearCasosDetalleProyecto = ({ repo, decimal }) => ({
  /**
   * GET /api/proyectos/:id/detalle?fechaDesde&fechaHasta
   * @param {number} id
   * @param {{ fechaDesde?: string | null, fechaHasta?: string | null }} q
   * @returns {DetalleProyecto}
   */
  obtener(id, q) {
    const proyecto = repo.proyecto(id);
    if (!proyecto) throw noEncontrado('Proyecto no encontrado');
    const rango = { desde: fecha(q.fechaDesde, 'fechaDesde'), hasta: fecha(q.fechaHasta, 'fechaHasta') };
    if (rango.desde != null && rango.hasta != null && rango.desde > rango.hasta) {
      throw invalido('La fecha desde no puede ser mayor que la fecha hasta');
    }
    const materiales = repo.materiales(id, rango).map((f) => lineaMaterial(f, decimal));
    const empleados = repo.empleados(id, rango).map((f) => lineaEmpleado(f, decimal));
    const otrosGastos = repo.otrosGastos(id, rango);
    return { proyecto, materiales, empleados, otrosGastos, totales: totalizar(materiales, empleados, otrosGastos) };
  },
});

/** @typedef {ReturnType<typeof crearCasosDetalleProyecto>} CasosDetalleProyecto */
