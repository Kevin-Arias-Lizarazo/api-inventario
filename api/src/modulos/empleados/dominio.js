// @ts-check
// Employees (catalog: physically deleted when nothing references them, as in Java).
// fotoUrl is stored normalized ("/archivos/<name>") and signed only when serialized (C1).
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   id: number,
 *   codigo: string | null,
 *   nombre: string | null,
 *   documento: string | null,
 *   cargo: string | null,
 *   telefono: string | null,
 *   correo: string | null,
 *   direccion: string | null,
 *   fechaIngreso: string | null,
 *   hojaVida: string | null,
 *   fotoUrl: string | null,
 * }} Empleado
 */

/** @typedef {Omit<Empleado, 'id'>} DatosEmpleado */

/**
 * Java domain Empleado also carries `contratado` (transient: has an ACTIVO contract).
 * Java only fills it in GET /api/empleados and GET /api/empleados/{id}; elsewhere it is null.
 * @typedef {Empleado & { contratado: boolean | null }} EmpleadoVista
 */

/**
 * @typedef {{
 *   nombre?: string | null,
 *   documento?: string | null,
 *   cargo?: string | null,
 *   telefono?: string | null,
 *   correo?: string | null,
 *   direccion?: string | null,
 *   fechaIngreso?: string | null,
 *   hojaVida?: string | null,
 *   fotoUrl?: string | null,
 * }} ComandoEmpleado
 */

/**
 * Java EmpleadoAplicacion.validar.
 * @param {ComandoEmpleado} cmd
 * @returns {string}
 */
export const validarNombre = (cmd) => {
  if (cmd.nombre == null || cmd.nombre.trim() === '') throw invalido('El nombre es obligatorio');
  return cmd.nombre;
};

/**
 * @param {ComandoEmpleado} cmd
 * @param {string | null} codigo
 * @param {string | null} fotoUrl already normalized by the caller
 * @returns {Readonly<DatosEmpleado>}
 */
export const crearDatosEmpleado = (cmd, codigo, fotoUrl) =>
  Object.freeze({
    codigo,
    nombre: validarNombre(cmd),
    documento: cmd.documento ?? null,
    cargo: cmd.cargo ?? null,
    telefono: cmd.telefono ?? null,
    correo: cmd.correo ?? null,
    direccion: cmd.direccion ?? null,
    fechaIngreso: cmd.fechaIngreso ?? null,
    hojaVida: cmd.hojaVida ?? null,
    fotoUrl,
  });

/**
 * Java creates the row first and then sets codigo = "E" + id.
 * @param {number} id
 */
export const codigoEmpleado = (id) => `E${id}`;

/**
 * Java EmpleadoAplicacion.normalizar: NFD, strip combining marks, lowercase.
 * @param {string | null | undefined} texto
 */
export const normalizarTexto = (texto) => (texto == null ? '' : texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());

/**
 * Java EmpleadoAplicacion.listar filters (contracted first, then accent-insensitive search).
 * @param {EmpleadoVista[]} lista
 * @param {string | null | undefined} q
 * @param {boolean} soloContratados
 */
export const filtrarEmpleados = (lista, q, soloContratados) => {
  let r = soloContratados ? lista.filter((e) => e.contratado === true) : lista;
  if (q != null && q.trim() !== '') {
    const criterio = normalizarTexto(q);
    r = r.filter((e) =>
      normalizarTexto(e.nombre).includes(criterio)
      || normalizarTexto(e.documento).includes(criterio)
      || normalizarTexto(e.cargo).includes(criterio));
  }
  return r;
};
