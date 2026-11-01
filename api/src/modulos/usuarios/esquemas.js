// @ts-check
// HTTP schemas for /api/usuarios. Business rules (and their Spanish messages) live in the use cases.
import { z } from 'zod';

const texto = (max = 255) => z.string().max(max).nullable().optional();

export const UsuarioCrearEntrada = z.strictObject({
  id: z.unknown().optional(),
  username: texto(100),
  nombre: texto(200),
  contrasena: texto(200),
  nivel: texto(20),
});

export const NivelEntrada = z.strictObject({
  nivel: texto(20),
});

export const UsuarioSalida = z.object({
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

/**
 * @param {import('../../plataforma/http/ruta.js').Ctx} ctx
 * @returns {import('./casos-de-uso.js').Actor}
 */
export const aActor = (ctx) => ({ usuarioId: /** @type {number} */ (ctx.usuario?.id), auditoria: ctx.auditoria });
