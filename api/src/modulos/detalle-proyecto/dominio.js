// @ts-check
// Project detail (read-only): materials and consumables assigned, labour estimated from the
// minutas and the current contract salary, and the other expenses, with totals. Money is integer
// cents here; conversion to pesos happens in esquemas.js.
// - Material price: the assignment snapshot (average at assignment time) or, for legacy rows
//   without snapshot, the current average flagged as estimated.
// - Labour: salarioMensual / 30 * diasAsignados, rounded half-up to the cent; null without an
//   ACTIVO contract (and then left out of the labour total).

/** @typedef {import('#nucleo/tipos.js').Centavos} Centavos */

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 *   dividirMitadArriba: (a: string | number, b: string | number, decimales: number) => string,
 * }} Aritmetica
 */

/** @typedef {'MATERIAL' | 'CONSUMIBLE'} TipoMaterial */

/**
 * @typedef {{ id: number, codigo: string | null, nombre: string | null, cliente: string | null,
 *   estado: string | null, fechaInicio: string | null, fechaFin: string | null }} ProyectoResumen
 */

/**
 * Assignment row as read (cents).
 * @typedef {{
 *   asignacionId: number, tipo: TipoMaterial, productoId: number | null, nombre: string | null,
 *   unidad: string | null, cantidad: number | null, fecha: string | null,
 *   snapshotCentavos: number | null, promedioActualCentavos: number | null,
 * }} FilaMaterial
 */

/**
 * @typedef {{
 *   asignacionId: number, tipo: TipoMaterial, productoId: number | null, nombre: string | null,
 *   unidad: string | null, cantidad: number | null, fecha: string | null,
 *   precioUnitarioCentavos: number | null, subtotalCentavos: number | null, precioEstimado: boolean,
 * }} LineaMaterial
 */

/** @typedef {{ empleadoId: number, nombre: string | null, diasAsignados: number, salarioMensual: number | null }} FilaEmpleado */

/**
 * @typedef {{
 *   empleadoId: number, nombre: string | null, diasAsignados: number,
 *   salarioMensualCentavos: number | null, costoEstimadoCentavos: number | null,
 * }} LineaEmpleado
 */

/**
 * @typedef {{
 *   id: number, fecha: string, categoria: { id: number, nombre: string } | null, descripcion: string | null,
 *   proveedor: { id: number, nombre: string | null } | null, montoCentavos: number,
 * }} OtroGasto
 */

/**
 * @typedef {{ materialesCentavos: number, manoDeObraCentavos: number, otrosGastosCentavos: number, totalCentavos: number }} Totales
 */

/**
 * @typedef {{
 *   proyecto: ProyectoResumen, materiales: LineaMaterial[], empleados: LineaEmpleado[],
 *   otrosGastos: OtroGasto[], totales: Totales,
 * }} DetalleProyecto
 */

export const DIAS_MES = 30;

/**
 * @param {FilaMaterial} f
 * @param {Aritmetica} d
 * @returns {LineaMaterial}
 */
export const lineaMaterial = (f, d) => {
  const precioEstimado = f.snapshotCentavos == null;
  const precio = f.snapshotCentavos ?? f.promedioActualCentavos;
  const subtotal = precio == null || f.cantidad == null
    ? null
    : Number(d.escalarMitadArriba(d.multiplicar(f.cantidad, precio), 0));
  return {
    asignacionId: f.asignacionId, tipo: f.tipo, productoId: f.productoId, nombre: f.nombre, unidad: f.unidad,
    cantidad: f.cantidad, fecha: f.fecha,
    precioUnitarioCentavos: precio, subtotalCentavos: subtotal, precioEstimado,
  };
};

/**
 * @param {FilaEmpleado} f
 * @param {Aritmetica} d
 * @returns {LineaEmpleado}
 */
export const lineaEmpleado = (f, d) => {
  // Salary is stored in pesos (legacy REAL column): cents rounded half-up.
  const salario = f.salarioMensual == null ? null : Number(d.escalarMitadArriba(d.multiplicar(f.salarioMensual, 100), 0));
  const costo = salario == null ? null : Number(d.dividirMitadArriba(d.multiplicar(salario, f.diasAsignados), DIAS_MES, 0));
  return { empleadoId: f.empleadoId, nombre: f.nombre, diasAsignados: f.diasAsignados, salarioMensualCentavos: salario, costoEstimadoCentavos: costo };
};

/**
 * @param {LineaMaterial[]} materiales
 * @param {LineaEmpleado[]} empleados
 * @param {OtroGasto[]} otros
 * @returns {Totales}
 */
export const totalizar = (materiales, empleados, otros) => {
  const m = materiales.reduce((a, l) => a + (l.subtotalCentavos ?? 0), 0);
  const e = empleados.reduce((a, l) => a + (l.costoEstimadoCentavos ?? 0), 0);
  const o = otros.reduce((a, g) => a + g.montoCentavos, 0);
  return { materialesCentavos: m, manoDeObraCentavos: e, otrosGastosCentavos: o, totalCentavos: m + e + o };
};
