// @ts-check
// PPE (EPP) and clothing deliveries to employees with an ACTIVO contract. Business documents:
// C4 voids them instead of deleting. A PPE delivery takes one unit out of the inventory through a
// labelled EGRESO movement (the inventory movement is the only writer of stock); voiding or
// switching the PPE gives the unit back. Messages are copied verbatim from the Java classes.
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, documento: string | null,
 *   cargo: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 *   fechaIngreso: string | null, hojaVida: string | null, fotoUrl: string | null,
 * }} Empleado
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, descripcion: string | null,
 *   stock: number | null, ultimoCosto: number | null, stockMinimo: number | null,
 *   fechaVencimiento: string | null, fotoUrl: string | null,
 * }} Epp
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, observacion: string | null, fotoUrl: string | null,
 *   firmaUrl: string | null, fechaVencimiento: string | null, empleadoId: number | null,
 *   eppId: number | null, empleado: Empleado | null, epp: Epp | null,
 * }} EntregaEpp
 */

/**
 * @typedef {{
 *   fecha: string | null, observacion: string | null, fotoUrl: string | null, firmaUrl: string | null,
 *   fechaVencimiento: string | null, empleadoId: number, eppId: number,
 * }} DatosEntregaEpp
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, fotoUrl: string | null, firmaUrl: string | null,
 *   observacion: string | null, empleadoId: number | null, empleado: Empleado | null,
 * }} EntregaRopa
 */

/**
 * @typedef {{
 *   fecha: string | null, fotoUrl: string | null, firmaUrl: string | null, observacion: string | null,
 *   empleadoId: number | null,
 * }} DatosEntregaRopa
 */

/**
 * @typedef {{
 *   fecha?: string | null, observacion?: string | null, fotoUrl?: string | null, firmaUrl?: string | null,
 *   fechaVencimiento?: string | null, empleadoId?: number | null, eppId?: number | null,
 * }} ComandoEntregaEpp
 */

/**
 * @typedef {{
 *   fecha?: string | null, fotoUrl?: string | null, firmaUrl?: string | null, observacion?: string | null,
 *   empleadoId?: number | null,
 * }} ComandoEntregaRopa
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

export const SIN_UNIDADES = 'No hay unidades disponibles de este EPP';
export const SIN_CONTRATO = 'El empleado no tiene un contrato activo';

/** Java validarEmpleado (PPE: required). @param {number | null | undefined} empleadoId @returns {number} */
export const exigirEmpleado = (empleadoId) => {
  if (empleadoId == null) throw invalido('Debe seleccionar un empleado');
  return empleadoId;
};

/** Java resolverEpp (null part). @param {number | null | undefined} eppId @returns {number} */
export const exigirEpp = (eppId) => {
  if (eppId == null) throw invalido('Debe seleccionar un EPP del inventario');
  return eppId;
};

/** Java stock(epp): null stock counts as 0. @param {Epp} epp */
export const hayUnidades = (epp) => (epp.stock ?? 0) > 0;

/** Label of the EGRESO movement of a PPE delivery (used to void it). @param {number} entregaId */
export const etiquetaEntregaEpp = (entregaId) => `Entrega EPP #${entregaId}`;

/**
 * Observation of the INGRESO that gives back the unit of a delivery created by the Java backend
 * (Java changed the stock directly, so it has no labelled movement to void).
 * @param {number} entregaId
 */
export const observacionReverso = (entregaId) => `Reverso de la entrega EPP #${entregaId}`;

/** Java String.compareTo with Comparator.nullsFirst. @param {string | null} a @param {string | null} b */
const compararNullsFirst = (a, b) => {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/**
 * Java EntregaEppAplicacion.listarFiltradas (in memory): fecha exact, employee, PPE, then
 * fecha (nulls first) and id ascending, or fully reversed.
 * @template {EntregaEpp} E
 * @param {E[]} lista
 * @param {{ fecha: string | null, empleadoId: number | null, eppId: number | null, orden: string }} f
 * @returns {E[]}
 */
export const filtrarEntregasEpp = (lista, f) => {
  let r = lista;
  if (f.fecha != null && f.fecha.trim() !== '') r = r.filter((x) => f.fecha === x.fecha);
  if (f.empleadoId != null) r = r.filter((x) => x.empleado != null && x.empleado.id === f.empleadoId);
  if (f.eppId != null) r = r.filter((x) => x.epp != null && x.epp.id === f.eppId);
  /** @param {E} a @param {E} b */
  const comparador = (a, b) => compararNullsFirst(a.fecha, b.fecha) || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);
  const asc = f.orden.toLowerCase() === 'asc';
  return [...r].sort((a, b) => (asc ? comparador(a, b) : comparador(b, a)));
};
