// @ts-check
// Project expenses: expense categories (catalog: deactivated, never deleted) and the other costs
// of a project (hauling, contractors, rentals...). C4: an expense is voided, never deleted.
// Money is integer cents (Centavos). Pure rules.
import { invalido } from '#nucleo/errores.js';
import { centavos } from '#nucleo/tipos.js';

/** @typedef {import('#nucleo/tipos.js').Centavos} Centavos */

/** @typedef {{ id: number, nombre: string, activo: boolean }} CategoriaGasto */
/** @typedef {{ nombre: string, activo: boolean }} DatosCategoria */
/** @typedef {{ nombre?: string | null, activo?: boolean | null }} ComandoCategoria */

/**
 * Expense as stored (category and supplier joined).
 * @typedef {{
 *   id: number, proyectoId: number, fecha: string,
 *   categoria: { id: number, nombre: string } | null,
 *   descripcion: string | null,
 *   proveedor: { id: number, nombre: string | null } | null,
 *   montoCentavos: Centavos, creadoEn: string,
 * }} GastoProyecto
 */

/**
 * @typedef {{
 *   proyectoId: number, fecha: string, categoriaId: number, descripcion: string | null,
 *   proveedorId: number | null, montoCentavos: Centavos,
 * }} DatosGasto
 */

/**
 * @typedef {{
 *   proyectoId?: number | null, fecha?: string | null, categoriaId?: number | null,
 *   descripcion?: string | null, proveedorId?: number | null, montoCentavos?: number | null,
 * }} ComandoGasto
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

export const NOMBRE_DUPLICADO = 'Ya existe una categoría con ese nombre';
export const PROYECTO_NO_ENCONTRADO = 'Proyecto no encontrado';
export const CATEGORIA_NO_ENCONTRADA = 'Categoría no encontrada';
export const CATEGORIA_INACTIVA = 'La categoría está inactiva';
export const MONTO_POSITIVO = 'El monto debe ser mayor a cero';

/** @param {string | null | undefined} s */
const vacio = (s) => s == null || s.trim() === '';

/**
 * @param {ComandoCategoria} cmd
 * @param {CategoriaGasto | null} actual null when creating (active by default)
 * @returns {DatosCategoria}
 */
export const validarCategoria = (cmd, actual) => {
  if (vacio(cmd.nombre)) throw invalido('El nombre es obligatorio');
  return { nombre: /** @type {string} */ (cmd.nombre).trim(), activo: cmd.activo ?? actual?.activo ?? true };
};

/**
 * Field checks of an expense (existence of project, category and supplier is checked by the use case).
 * @param {ComandoGasto} cmd
 * @returns {DatosGasto}
 */
export const validarGasto = (cmd) => {
  if (cmd.proyectoId == null) throw invalido('Debe seleccionar un proyecto');
  if (vacio(cmd.fecha)) throw invalido('La fecha es obligatoria');
  const fecha = /** @type {string} */ (cmd.fecha).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(fecha)) throw invalido('La fecha no es válida');
  if (cmd.categoriaId == null) throw invalido('Debe seleccionar una categoría');
  if (cmd.montoCentavos == null || cmd.montoCentavos <= 0) throw invalido(MONTO_POSITIVO);
  return {
    proyectoId: cmd.proyectoId,
    fecha,
    categoriaId: cmd.categoriaId,
    descripcion: vacio(cmd.descripcion) ? null : /** @type {string} */ (cmd.descripcion).trim(),
    proveedorId: cmd.proveedorId ?? null,
    montoCentavos: centavos(cmd.montoCentavos),
  };
};
