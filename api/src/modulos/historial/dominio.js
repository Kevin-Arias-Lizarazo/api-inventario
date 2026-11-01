// @ts-check
// Unified, read-only assignment/delivery history (tools, materials, consumables and PPE).
// Pure rules: filter preconditions and the derived state of each entry.
import { invalido } from '#nucleo/errores.js';

/** @typedef {'HERRAMIENTA' | 'MATERIAL' | 'CONSUMIBLE' | 'EPP'} TipoHistorial */
/** @typedef {'EMPLEADO' | 'PROYECTO'} TipoDestinatario */
/** @typedef {'ACTIVA' | 'DEVUELTA' | 'ENTREGADA' | 'ANULADA'} EstadoHistorial */

/**
 * One normalized row of the history, as read from storage.
 * @typedef {{
 *   tipo: TipoHistorial,
 *   id: number,
 *   fecha: string | null,
 *   cantidad: number | null,
 *   producto: { id: number, nombre: string | null, codigo: string | null } | null,
 *   destinatario: { tipo: TipoDestinatario, id: number, nombre: string | null } | null,
 *   detalle: string | null,
 *   devuelta: boolean,
 *   fechaDevolucion: string | null,
 *   fechaVencimiento: string | null,
 *   anuladoEn: string | null,
 *   motivoAnulacion: string | null,
 * }} RegistroHistorial
 */

/**
 * History entry exposed to clients (state derived, raw flags dropped).
 * @typedef {Omit<RegistroHistorial, 'devuelta' | 'anuladoEn'> & { estado: EstadoHistorial }} EntradaHistorial
 */

/** @type {readonly TipoHistorial[]} */
export const TIPOS_HISTORIAL = ['HERRAMIENTA', 'MATERIAL', 'CONSUMIBLE', 'EPP'];

/** @param {string | undefined} v */
const vacio = (v) => v == null || v.trim() === '';

/**
 * Normalizes a `tipo` filter value (trimmed, upper case).
 * @param {string} v
 * @returns {string}
 */
export const normalizarTipo = (v) => v.trim().toUpperCase();

/**
 * Filter preconditions that the generic listing whitelist cannot express:
 * `tipo` must be a known kind, and `productoId` needs `tipo` because ids collide across product tables.
 * @param {Record<string, string>} filtros
 */
export const validarFiltrosHistorial = (filtros) => {
  const tipo = filtros.tipo;
  if (!vacio(tipo) && !TIPOS_HISTORIAL.includes(/** @type {TipoHistorial} */ (normalizarTipo(/** @type {string} */ (tipo))))) {
    throw invalido(`Tipo de historial no válido: ${tipo}`);
  }
  if (!vacio(filtros.productoId) && vacio(tipo)) {
    throw invalido('El filtro productoId requiere tipo');
  }
};

/**
 * ANULADA when voided (C4); tools are ACTIVA until returned; everything else is a final delivery.
 * @param {RegistroHistorial} r
 * @returns {EstadoHistorial}
 */
export const estadoDe = (r) => {
  if (r.anuladoEn != null) return 'ANULADA';
  if (r.tipo === 'HERRAMIENTA') return r.devuelta ? 'DEVUELTA' : 'ACTIVA';
  return 'ENTREGADA';
};

/**
 * @param {RegistroHistorial} r
 * @returns {EntradaHistorial}
 */
export const aEntrada = (r) => ({
  tipo: r.tipo,
  id: r.id,
  fecha: r.fecha,
  cantidad: r.cantidad,
  producto: r.producto,
  destinatario: r.destinatario,
  detalle: r.detalle,
  estado: estadoDe(r),
  fechaDevolucion: r.fechaDevolucion,
  fechaVencimiento: r.fechaVencimiento,
  motivoAnulacion: r.motivoAnulacion,
});
