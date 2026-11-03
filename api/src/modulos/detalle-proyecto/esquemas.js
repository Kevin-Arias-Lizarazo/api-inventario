// @ts-check
// HTTP schemas for GET /api/proyectos/:id/detalle. Money leaves as pesos (converted here, and
// only here, from integer cents).
import { z } from 'zod';
import { aPesos } from '#nucleo/dinero.js';

/** @typedef {import('./dominio.js').DetalleProyecto} DetalleProyecto */

export const DetalleQuery = z.object({
  fechaDesde: z.string().max(30).optional(),
  fechaHasta: z.string().max(30).optional(),
});

const str = () => z.string().nullable();
const num = () => z.number().nullable();

export const DetalleSalida = z.object({
  proyecto: z.object({
    id: z.number().int(), codigo: str(), nombre: str(), cliente: str(), estado: str(), fechaInicio: str(), fechaFin: str(),
  }),
  materiales: z.array(z.object({
    asignacionId: z.number().int(),
    tipo: z.enum(['MATERIAL', 'CONSUMIBLE']),
    productoId: num(),
    nombre: str(),
    unidad: str(),
    cantidad: num(),
    precioUnitario: num(),
    subtotal: num(),
    precioEstimado: z.boolean(),
    fecha: str(),
  })),
  empleados: z.array(z.object({
    empleadoId: z.number().int(),
    nombre: str(),
    diasAsignados: z.number().int(),
    salarioMensual: num(),
    costoEstimado: num(),
  })),
  otrosGastos: z.array(z.object({
    id: z.number().int(),
    fecha: z.string(),
    categoria: z.object({ id: z.number().int(), nombre: z.string() }).nullable(),
    descripcion: str(),
    proveedor: z.object({ id: z.number().int(), nombre: str() }).nullable(),
    monto: z.number(),
  })),
  totales: z.object({ materiales: z.number(), manoDeObra: z.number(), otrosGastos: z.number(), total: z.number() }),
});

/** @param {number} c */
const pesos = (c) => /** @type {number} */ (aPesos(c));

/** @param {DetalleProyecto} d */
export const aSalidaDetalle = (d) => ({
  proyecto: d.proyecto,
  materiales: d.materiales.map((m) => ({
    asignacionId: m.asignacionId, tipo: m.tipo, productoId: m.productoId, nombre: m.nombre, unidad: m.unidad,
    cantidad: m.cantidad, precioUnitario: aPesos(m.precioUnitarioCentavos), subtotal: aPesos(m.subtotalCentavos),
    precioEstimado: m.precioEstimado, fecha: m.fecha,
  })),
  empleados: d.empleados.map((e) => ({
    empleadoId: e.empleadoId, nombre: e.nombre, diasAsignados: e.diasAsignados,
    salarioMensual: aPesos(e.salarioMensualCentavos), costoEstimado: aPesos(e.costoEstimadoCentavos),
  })),
  otrosGastos: d.otrosGastos.map((g) => ({
    id: g.id, fecha: g.fecha, categoria: g.categoria, descripcion: g.descripcion, proveedor: g.proveedor, monto: pesos(g.montoCentavos),
  })),
  totales: {
    materiales: pesos(d.totales.materialesCentavos),
    manoDeObra: pesos(d.totales.manoDeObraCentavos),
    otrosGastos: pesos(d.totales.otrosGastosCentavos),
    total: pesos(d.totales.totalCentavos),
  },
});
