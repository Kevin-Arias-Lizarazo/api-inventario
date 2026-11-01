// @ts-check
// Projects (catalog: physically deleted when no minutas reference them, as in Java).
import { invalido } from '#nucleo/errores.js';

/** @typedef {'ACTIVO' | 'FINALIZADO'} EstadoProyecto */

/**
 * @typedef {{
 *   id: number,
 *   codigo: string | null,
 *   nombre: string | null,
 *   cliente: string | null,
 *   ubicacion: string | null,
 *   descripcion: string | null,
 *   fechaInicio: string | null,
 *   fechaFin: string | null,
 *   estado: string | null,
 * }} Proyecto
 */

/** @typedef {Omit<Proyecto, 'id'>} DatosProyecto */

/**
 * @typedef {{
 *   nombre?: string | null,
 *   cliente?: string | null,
 *   ubicacion?: string | null,
 *   descripcion?: string | null,
 *   fechaInicio?: string | null,
 *   fechaFin?: string | null,
 *   estado?: string | null,
 * }} ComandoProyecto
 */

/** @type {ReadonlyArray<string>} */
const ESTADOS = ['ACTIVO', 'FINALIZADO'];

/** @param {string | null | undefined} s */
const enBlanco = (s) => s == null || s.trim() === '';

/**
 * Java ProyectoAplicacion.validarNombre.
 * @param {ComandoProyecto} cmd
 * @returns {string}
 */
export const validarNombre = (cmd) => {
  if (enBlanco(cmd.nombre)) throw invalido('El nombre es obligatorio');
  return /** @type {string} */ (cmd.nombre);
};

/**
 * Blank state defaults to ACTIVO; anything else must be a known state (Java validarEstado).
 * @param {string | null | undefined} estado
 * @returns {EstadoProyecto}
 */
export const resolverEstado = (estado) => {
  const e = enBlanco(estado) ? 'ACTIVO' : /** @type {string} */ (estado);
  if (!ESTADOS.includes(e)) throw invalido('Estado de proyecto inválido');
  return /** @type {EstadoProyecto} */ (e);
};

/**
 * Builds the persisted data of a project. The use case calls validarNombre and the
 * uniqueness check first, so errors surface in the same order as Java.
 * @param {ComandoProyecto} cmd
 * @param {string | null} codigo
 * @returns {Readonly<DatosProyecto>}
 */
export const crearDatosProyecto = (cmd, codigo) =>
  Object.freeze({
    codigo,
    nombre: validarNombre(cmd),
    cliente: cmd.cliente ?? null,
    ubicacion: cmd.ubicacion ?? null,
    descripcion: cmd.descripcion ?? null,
    fechaInicio: cmd.fechaInicio ?? null,
    fechaFin: cmd.fechaFin ?? null,
    estado: resolverEstado(cmd.estado),
  });

/**
 * Java creates the row first and then sets codigo = "P" + id.
 * @param {number} id
 */
export const codigoProyecto = (id) => `P${id}`;

/**
 * Java ProyectoAplicacion.finalizar: state FINALIZADO, end date today when blank.
 * @param {Proyecto} p
 * @param {string} hoy local date "YYYY-MM-DD"
 * @returns {Readonly<DatosProyecto>}
 */
export const finalizarProyecto = (p, hoy) =>
  Object.freeze({
    codigo: p.codigo,
    nombre: p.nombre,
    cliente: p.cliente,
    ubicacion: p.ubicacion,
    descripcion: p.descripcion,
    fechaInicio: p.fechaInicio,
    fechaFin: enBlanco(p.fechaFin) ? hoy : p.fechaFin,
    estado: 'FINALIZADO',
  });

/**
 * Java ProyectoAplicacion.listar(estado): exact-match filter when given.
 * @param {Proyecto[]} lista
 * @param {string | null | undefined} estado
 */
export const filtrarPorEstado = (lista, estado) => (enBlanco(estado) ? lista : lista.filter((p) => p.estado === estado));
