// @ts-check
// Zod input/output schemas of the local sync routes (S7 activation, S8 pendientes and actions).
import { z } from 'zod';

export const ActivacionEntrada = z.object({
  token: z.string().trim().min(1, { error: 'es obligatorio' }).max(512),
  etiqueta: z.string().trim().min(1).max(100).optional(),
});

export const ActivacionSalida = z.object({
  instalacionId: z.string(),
});

export const EmisorResumenSalida = z.object({
  estado: z.enum(['activo', 'esperando', 'pausado']),
  pausado: z.boolean(),
  motivo: z.string().nullable(),
  reintentarHasta: z.string().nullable(),
  desdeSeq: z.number().int().nullable(),
  actualizadoEn: z.string().nullable(),
  notificacionPendiente: z.boolean(),
});

export const PendientesSalida = z.object({
  pendientes: z.number().int().nonnegative(),
  masAntiguoEn: z.string().nullable(),
  antiguedadMasAntiguaSeg: z.number().int().nonnegative().nullable(),
  emisor: EmisorResumenSalida,
  recomendacion: z.string(),
});

export const ConfiguracionNubeEntrada = z.object({
  nubeUrl: z.union([z.string(), z.null()]),
});

export const ConfiguracionNubeSalida = z.object({
  nubeUrl: z.string(),
  nubeUrlOrigen: z.enum(['entorno', 'archivo', 'nada']),
  reinicioRequerido: z.boolean(),
});

export const MensajeConfiguracionSalida = z.object({
  mensaje: z.string(),
});
