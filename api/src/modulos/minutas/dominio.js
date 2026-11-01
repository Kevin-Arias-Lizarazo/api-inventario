// @ts-check
// Attendance records (minutas): an employee with an ACTIVO contract present on a project at a
// date/time. Business documents: C4 voids them instead of deleting. Messages are copied
// verbatim from Java MinutaAplicacion.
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
 *   id: number, codigo: string | null, nombre: string | null, cliente: string | null,
 *   ubicacion: string | null, descripcion: string | null, fechaInicio: string | null,
 *   fechaFin: string | null, estado: string | null,
 * }} Proyecto
 */

/**
 * @typedef {{
 *   id: number, hora: string | null, fecha: string | null, empleadoId: number | null,
 *   proyectoId: number | null, empleado: Empleado | null, proyecto: Proyecto | null,
 * }} Minuta
 */

/**
 * @typedef {{
 *   hora: string | null, fecha: string | null, empleadoId: number, proyectoId: number | null,
 * }} DatosMinuta
 */

/**
 * @typedef {{
 *   hora?: string | null, fecha?: string | null, empleadoId?: number | null, proyectoId?: number | null,
 * }} ComandoMinuta
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/**
 * @typedef {{
 *   empleadoId: number, empleadoNombre: string | null, diasConMinuta: string[], diasSinMinuta: string[],
 *   totalConMinuta: number, totalSinMinuta: number,
 * }} ResumenInasistencia
 */

/**
 * Java validarEmpleado (null part; existence is checked by the caller).
 * @param {ComandoMinuta} cmd
 * @returns {number}
 */
export const exigirEmpleado = (cmd) => {
  if (cmd.empleadoId == null) throw invalido('Debe seleccionar un empleado');
  return cmd.empleadoId;
};

/**
 * @param {ComandoMinuta} cmd
 * @param {number} empleadoId
 * @returns {DatosMinuta}
 */
export const datosMinuta = (cmd, empleadoId) => ({
  hora: cmd.hora ?? null,
  fecha: cmd.fecha ?? null,
  empleadoId,
  proyectoId: cmd.proyectoId ?? null,
});

/** Java String.compareTo with Comparator.nullsFirst. @param {string | null} a @param {string | null} b */
const compararNullsFirst = (a, b) => {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/** @param {number | null} a @param {number | null} b */
const compararNumeros = (a, b) => {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a < b ? -1 : 1;
};

/**
 * Java listarFiltradas (in memory): fecha exact, employee, free text over project/employee name,
 * then fecha, hora, id (nulls first) ascending or fully reversed.
 * @template {Minuta} M
 * @param {M[]} lista
 * @param {{ fecha: string | null, empleadoId: number | null, q: string | null, orden: string }} f
 * @returns {M[]}
 */
export const filtrarMinutas = (lista, f) => {
  let r = lista;
  if (f.fecha != null && f.fecha.trim() !== '') r = r.filter((m) => f.fecha === m.fecha);
  if (f.empleadoId != null) r = r.filter((m) => m.empleado != null && m.empleado.id === f.empleadoId);
  if (f.q != null && f.q.trim() !== '') {
    const criterio = f.q.trim().toLowerCase();
    r = r.filter((m) => (m.proyecto?.nombre != null && m.proyecto.nombre.toLowerCase().includes(criterio))
      || (m.empleado?.nombre != null && m.empleado.nombre.toLowerCase().includes(criterio)));
  }
  /** @param {M} a @param {M} b */
  const comparador = (a, b) => compararNullsFirst(a.fecha, b.fecha) || compararNullsFirst(a.hora, b.hora) || compararNumeros(a.id, b.id);
  const asc = f.orden.toLowerCase() === 'asc';
  return [...r].sort((a, b) => (asc ? comparador(a, b) : comparador(b, a)));
};

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Java LocalDate.parse(ISO_LOCAL_DATE) with the endpoint's messages.
 * @param {string | null | undefined} valor
 * @param {string} nombre
 * @returns {string}
 */
export const validarFechaParametro = (valor, nombre) => {
  if (valor == null || valor.trim() === '') throw invalido(`El parámetro '${nombre}' es obligatorio`);
  const d = new Date(`${valor}T00:00:00Z`);
  if (!FECHA_ISO.test(valor) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== valor) {
    throw invalido(`El parámetro '${nombre}' debe tener formato yyyy-MM-dd`);
  }
  return valor;
};

/**
 * Inclusive calendar [desde..hasta] as ISO dates.
 * @param {string} desde
 * @param {string} hasta
 * @returns {string[]}
 */
export const diasDelRango = (desde, hasta) => {
  if (hasta < desde) {
    throw invalido("El rango de fechas es inválido: 'hasta' no puede ser anterior a 'desde'");
  }
  const dias = [];
  const d = new Date(`${desde}T00:00:00Z`);
  const fin = new Date(`${hasta}T00:00:00Z`).getTime();
  while (d.getTime() <= fin) {
    dias.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dias;
};

/**
 * Java resumenInasistencias: one entry per reported employee splitting the calendar into days
 * with and without a minuta.
 * @param {{ id: number, nombre: string | null }[]} empleados in report order
 * @param {Map<number, Set<string>>} presentes employee -> dates with a minuta
 * @param {string[]} dias
 * @returns {ResumenInasistencia[]}
 */
export const construirResumen = (empleados, presentes, dias) => empleados.map((e) => {
  const con = presentes.get(e.id) ?? new Set();
  const diasConMinuta = dias.filter((d) => con.has(d));
  const diasSinMinuta = dias.filter((d) => !con.has(d));
  return {
    empleadoId: e.id,
    empleadoNombre: e.nombre,
    diasConMinuta,
    diasSinMinuta,
    totalConMinuta: diasConMinuta.length,
    totalSinMinuta: diasSinMinuta.length,
  };
});
