// @ts-check
// Global search (Java BusquedaAplicacion): accent- and case-insensitive "contains" over a fixed
// set of fields per resource, results in Java order (projects, suppliers, materials,
// consumables, PPE, tools, contracts, minutas), each list in id order.

/** @typedef {'proyecto' | 'proveedor' | 'material' | 'consumible' | 'epp' | 'herramienta' | 'contrato' | 'minuta'} RecursoBusqueda */

/** @typedef {{ recurso: RecursoBusqueda, id: number, etiqueta: string | null }} ResultadoBusqueda */

/**
 * Java Normalizer NFD + remove \p{M} + toLowerCase.
 * @param {string | null | undefined} texto
 */
export const normalizar = (texto) => (texto == null ? '' : texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());

/**
 * @param {string} criterio already normalized
 * @param {(string | null | undefined)[]} valores
 */
export const coincide = (criterio, ...valores) => valores.some((v) => v != null && normalizar(v).includes(criterio));

/**
 * Java `nombre + (codigo != null ? " (" + codigo + ")" : "")` (null nombre prints "null").
 * @param {string | null} nombre
 * @param {string | null} codigo
 */
export const conCodigo = (nombre, codigo) => `${nombre}${codigo != null ? ` (${codigo})` : ''}`;

/**
 * Java etiquetaMinuta (an employee row with a null name prints "null", as in Java).
 * @param {string | null} empleado
 * @param {string} proyecto
 * @param {string} fecha
 */
export const etiquetaMinuta = (empleado, proyecto, fecha) =>
  `Minuta ${empleado}${proyecto.trim() === '' ? '' : ` · ${proyecto}`}${fecha.trim() === '' ? '' : ` · ${fecha}`}`;

/** @param {string | null | undefined} q */
export const consultaVacia = (q) => q == null || q.trim() === '';
