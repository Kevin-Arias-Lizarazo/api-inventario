// @ts-check
// HTTP schemas for /api/instalacion (multipart form, like the Java @RequestParam version).
import { z } from 'zod';

export const CompletarEntrada = z.strictObject({
  rootPassword: z.string({ error: 'es obligatorio' }).max(200),
  adminPassword: z.string().max(200).optional(),
  tokenInstalacion: z.string().max(200).optional(),
});

export const EstadoSalida = z.object({ pendiente: z.boolean() });

export const InstalacionSalida = z.object({
  usuario: z.object({
    id: z.number().int(),
    username: z.string(),
    nombre: z.string().nullable(),
    nivel: z.string().nullable(),
    activo: z.boolean().nullable(),
    fechaCreacion: z.string().nullable(),
    ultimoAcceso: z.string().nullable(),
    fechaBloqueo: z.string().nullable(),
    motivoBloqueo: z.string().nullable(),
  }),
  secretoRecuperacion: z.string().nullable(),
  adminPasswordTemporal: z.string().nullable(),
});
