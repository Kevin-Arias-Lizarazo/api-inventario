// @ts-check
// HTTP schemas for /api/reportes/*.pdf (responses are raw PDF bytes).
import { z } from 'zod';

/** Spring @RequestParam(required = false) String desde/hasta; unknown params are ignored. */
export const RangoQuery = z.object({
  desde: z.string().max(30).optional(),
  hasta: z.string().max(30).optional(),
});

/** Spring MediaType.APPLICATION_PDF. */
export const TIPO_PDF = 'application/pdf';
