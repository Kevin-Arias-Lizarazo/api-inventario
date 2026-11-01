// @ts-check
// HTTP schemas for /api/proveedores. The frontend sends the whole object on PUT (id included): accepted and ignored.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

export const ProveedorEntrada = z.strictObject({
  id: z.unknown().optional(),
  nombre: texto(200),
  telefono: texto(50),
  correo: texto(200),
  direccion: texto(300),
});

export const ProveedorSalida = z.object({
  id: z.number().int(),
  nombre: z.string().nullable(),
  telefono: z.string().nullable(),
  correo: z.string().nullable(),
  direccion: z.string().nullable(),
});

export const ProveedoresPagina = PaginaSalida(ProveedorSalida);

/**
 * @param {z.infer<typeof ProveedorEntrada>} dto
 */
export const aComando = (dto) => ({
  nombre: dto.nombre,
  telefono: dto.telefono,
  correo: dto.correo,
  direccion: dto.direccion,
});
