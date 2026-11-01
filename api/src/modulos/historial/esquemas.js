// @ts-check
// HTTP schemas for /api/historial-asignaciones (read-only). The query is the generic paged-listing
// record: the filter whitelist and its messages are enforced by the listing helpers.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

export const HistorialSalida = z.object({
  tipo: z.enum(['HERRAMIENTA', 'MATERIAL', 'CONSUMIBLE', 'EPP']),
  id: z.number().int(),
  fecha: z.string().nullable(),
  cantidad: z.number().nullable(),
  producto: z.object({
    id: z.number().int(),
    nombre: z.string().nullable(),
    codigo: z.string().nullable(),
  }).nullable(),
  destinatario: z.object({
    tipo: z.enum(['EMPLEADO', 'PROYECTO']),
    id: z.number().int(),
    nombre: z.string().nullable(),
  }).nullable(),
  detalle: z.string().nullable(),
  estado: z.enum(['ACTIVA', 'DEVUELTA', 'ENTREGADA', 'ANULADA']),
  fechaDevolucion: z.string().nullable(),
  fechaVencimiento: z.string().nullable(),
  motivoAnulacion: z.string().nullable(),
});

export const HistorialPagina = PaginaSalida(HistorialSalida);
