// @ts-check
// HTTP schemas and cookie helpers for /api/auth.
import { z } from 'zod';

const texto = (max = 255) => z.string().max(max).nullable().optional();

export const LoginEntrada = z.strictObject({
  username: texto(100),
  password: texto(200),
});

export const CambiarContrasenaEntrada = z.strictObject({
  username: texto(100),
  actual: texto(200),
  nueva: texto(200),
});

// Java parsed usuarioId from a String map; accept number or numeric string.
export const CambiarContrasenaTerceroEntrada = z.strictObject({
  usuarioId: z
    .union([z.number().int().positive(), z.string().max(20).regex(/^\s*\d*\s*$/, 'debe ser numérico'), z.null()])
    .optional()
    .transform((v) => (v == null || (typeof v === 'string' && v.trim() === '') ? null : Number(v))),
  contrasena: texto(200),
  secretoRoot: texto(200),
});

export const UsuarioRespuesta = z.object({
  id: z.number().int(),
  username: z.string(),
  nombre: z.string().nullable(),
  nivel: z.string().nullable(),
  activo: z.boolean().nullable(),
  fechaCreacion: z.string().nullable(),
  ultimoAcceso: z.string().nullable(),
  fechaBloqueo: z.string().nullable(),
  motivoBloqueo: z.string().nullable(),
});

export const LoginSalida = z.object({ accessToken: z.string(), usuario: UsuarioRespuesta });

export const CsrfSalida = z.object({ token: z.string() });

/**
 * @param {import('#plataforma/http/ruta.js').Ctx} ctx
 * @returns {import('./casos-de-uso.js').Solicitante}
 */
export const aSolicitante = (ctx) => ({
  usuarioId: ctx.usuario?.id ?? null,
  username: ctx.usuario?.username ?? null,
  nivel: ctx.usuario?.nivel ?? null,
  sesionId: ctx.sesionId,
  ip: ctx.ip,
  auditoria: ctx.auditoria,
});
