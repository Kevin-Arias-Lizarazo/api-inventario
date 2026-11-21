// @ts-check
// HTTP schemas for GET /api/proyectos/:id/detalle. Money leaves as integer cents (C5).
import { z } from 'zod';

/** @typedef {import('./dominio.js').DetalleProyecto} DetalleProyecto */

export const DetalleQuery = z.object({
  fechaDesde: z.string().max(30).optional(),
  fechaHasta: z.string().max(30).optional(),
});

const str = () => z.string().nullable();
const num = () => z.number().nullable();
const cent = () => z.number().int().nullable();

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
    precioUnitario: cent(),
    subtotal: cent(),
    precioEstimado: z.boolean(),
    fecha: str(),
  })),
  empleados: z.array(z.object({
    empleadoId: z.number().int(),
    nombre: str(),
    diasAsignados: z.number().int(),
    salarioMensual: cent(),
    costoEstimado: cent(),
  })),
  otrosGastos: z.array(z.object({
    id: z.number().int(),
    fecha: z.string(),
    categoria: z.object({ id: z.number().int(), nombre: z.string() }).nullable(),
    descripcion: str(),
    proveedor: z.object({ id: z.number().int(), nombre: str() }).nullable(),
    monto: z.number().int(),
  })),
  totales: z.object({ materiales: z.number().int(), manoDeObra: z.number().int(), otrosGastos: z.number().int(), total: z.number().int() }),
});

/** @param {DetalleProyecto} d */
export const aSalidaDetalle = (d) => ({
  proyecto: d.proyecto,
  materiales: d.materiales.map((m) => ({
    asignacionId: m.asignacionId, tipo: m.tipo, productoId: m.productoId, nombre: m.nombre, unidad: m.unidad,
    cantidad: m.cantidad, precioUnitario: m.precioUnitarioCentavos, subtotal: m.subtotalCentavos,
    precioEstimado: m.precioEstimado, fecha: m.fecha,
  })),
  empleados: d.empleados.map((e) => ({
    empleadoId: e.empleadoId, nombre: e.nombre, diasAsignados: e.diasAsignados,
    salarioMensual: e.salarioMensualCentavos, costoEstimado: e.costoEstimadoCentavos,
  })),
  otrosGastos: d.otrosGastos.map((g) => ({
    id: g.id, fecha: g.fecha, categoria: g.categoria, descripcion: g.descripcion, proveedor: g.proveedor, monto: g.montoCentavos,
  })),
  totales: {
    materiales: d.totales.materialesCentavos,
    manoDeObra: d.totales.manoDeObraCentavos,
    otrosGastos: d.totales.otrosGastosCentavos,
    total: d.totales.totalCentavos,
  },
});
