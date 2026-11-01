// @ts-check
// /api/auditoria — ADMIN only. Same params as Java for Auditoria.jsx, plus verificar/cambios/exportar.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

/** @type {{ roles: import('#plataforma/http/ruta.js').Nivel[] }} */
const SOLO_ADMIN = { roles: ['ADMIN'] };

const entero = z.string().max(10).regex(/^-?\d+$/, 'debe ser numérico').transform(Number);

const EventoSalida = z.object({
  seq: z.number().int(),
  fecha: z.string(),
  usuario: z.string().nullable(),
  rol: z.string().nullable(),
  ip: z.string().nullable(),
  metodo: z.string().nullable(),
  ruta: z.string().nullable(),
  recurso: z.string().nullable(),
  accion: z.string(),
  resultado: z.string(),
  duracionMs: z.number().nullable(),
  detalle: z.string().nullable(),
  entidadId: z.string().nullable(),
  cambios: z.array(z.unknown()),
  hash: z.string(),
});

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosAuditoria} casos
 */
export const registrarRutasAuditoria = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/auditoria', acceso: SOLO_ADMIN,
    entrada: {
      query: z.object({
        fecha: z.string().max(20).optional(),
        usuario: z.string().max(100).optional(),
        accion: z.string().max(100).optional(),
        resultado: z.string().max(20).optional(),
        pagina: entero.optional(),
        tamano: entero.optional(),
      }),
    },
    salida: PaginaSalida(EventoSalida),
    handler: ({ query }) => casos.consultar(query),
  });

  ruta({
    metodo: 'GET', path: '/api/auditoria/fechas', acceso: SOLO_ADMIN,
    entrada: {}, salida: z.array(z.string()),
    handler: () => casos.fechas(),
  });

  ruta({
    metodo: 'GET', path: '/api/auditoria/cambios', acceso: SOLO_ADMIN,
    entrada: { query: z.strictObject({ entidad: z.string().min(1).max(64), id: z.string().min(1).max(64) }) },
    salida: z.array(EventoSalida),
    handler: ({ query }) => casos.historia(query.entidad, query.id),
  });

  ruta({
    metodo: 'GET', path: '/api/auditoria/verificar', acceso: SOLO_ADMIN,
    entrada: {},
    salida: z.object({ valida: z.boolean(), total: z.number().int(), primerRoto: z.number().int().nullable(), ultimoHash: z.string() }),
    handler: (_d, ctx) => casos.verificar(ctx.auditoria),
  });

  ruta({
    metodo: 'GET', path: '/api/auditoria/exportar', acceso: SOLO_ADMIN,
    entrada: {}, salida: 'crudo',
    handler: (_d, ctx) => {
      const cuerpo = casos.exportar(ctx.auditoria);
      ctx.res.status(200);
      ctx.res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      ctx.res.setHeader('Content-Disposition', 'attachment; filename="auditoria.jsonl"');
      ctx.res.send(cuerpo);
    },
  });
};
