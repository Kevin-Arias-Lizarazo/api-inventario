// @ts-check
// HTTP schemas for /api/buscar (Java ResultadoBusqueda: recurso, id, etiqueta).
import { z } from 'zod';

/** Spring @RequestParam(required = false) String q; unknown params are ignored. */
export const BusquedaQuery = z.object({ q: z.string().max(200).optional() });

export const ResultadoSalida = z.object({
  recurso: z.string(),
  id: z.number().int(),
  etiqueta: z.string().nullable(),
});
