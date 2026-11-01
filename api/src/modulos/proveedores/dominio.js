// @ts-check
// Suppliers (catalog without history: may be physically deleted when it has no documents).
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   id: number,
 *   nombre: string,
 *   telefono: string | null,
 *   correo: string | null,
 *   direccion: string | null,
 * }} Proveedor
 */

/** @typedef {Omit<Proveedor, 'id'>} DatosProveedor */

/**
 * Validates and builds supplier data (Java ProveedorAplicacion.validarNombre).
 * @param {{ nombre?: string | null, telefono?: string | null, correo?: string | null, direccion?: string | null }} d
 * @returns {Readonly<DatosProveedor>}
 */
export const crearDatosProveedor = (d) => {
  if (d.nombre == null || d.nombre.trim() === '') throw invalido('El nombre es obligatorio');
  return Object.freeze({
    nombre: d.nombre,
    telefono: d.telefono ?? null,
    correo: d.correo ?? null,
    direccion: d.direccion ?? null,
  });
};
