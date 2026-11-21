// @ts-check
// HTTP schemas for /api/dashboard (Java ResumenDashboard, getter order). Money in integer cents (C5).
import { z } from 'zod';

/** Spring @RequestParam(required = false) String desde/hasta; unknown params are ignored. */
export const RangoQuery = z.object({
  desde: z.string().max(30).optional(),
  hasta: z.string().max(30).optional(),
});

export const ResumenSalida = z.object({
  valorInventario: z.number().int(),
  productosSinCosto: z.number().int(),
  alertasReposicion: z.number().int(),
  alertasVencimientoEpp: z.number().int(),
  totalProductos: z.number().int(),
  gastoFacturasRango: z.number().int(),
  comprasRango: z.number().int(),
  valorPorCategoria: z.array(z.object({
    tipo: z.string(),
    cantidad: z.number().int(),
    valor: z.number().int(),
  })),
});
