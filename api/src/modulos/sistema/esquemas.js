// @ts-check
// HTTP schemas for /api/sistema (new, additive endpoint: operator diagnostics).
import { z } from 'zod';

const Bytes = z.number().int().nonnegative();

export const EstadoSistemaSalida = z.object({
  version: z.string(),
  iniciadoEn: z.string(),
  segundosEncendido: z.number().int().nonnegative(),
  instalacionPendiente: z.boolean(),
  restauracionPendiente: z.boolean(),
  ultimaRestauracion: z.object({ aplicada: z.boolean(), motivo: z.string().nullable() }).nullable(),
  baseDatosBytes: Bytes,
  disco: z.object({ libreBytes: Bytes, totalBytes: Bytes }).nullable(),
  backups: z.object({
    cantidad: z.number().int().nonnegative(),
    bytes: Bytes,
    ultimo: z.object({ fecha: z.string(), archivo: z.string() }).nullable(),
  }),
  // Posture only (origins of secrets and counts), never secret values, IPs or paths.
  seguridad: z.object({
    perfil: z.enum(['on-premise', 'servidor']),
    claveFirma: z.enum(['generada', 'entorno']),
    proxyConfiable: z.boolean(),
    origenesCors: z.number().int().nonnegative(),
    proxySinConfigurar: z.boolean(),
  }),
  avisos: z.array(z.string()),
});
