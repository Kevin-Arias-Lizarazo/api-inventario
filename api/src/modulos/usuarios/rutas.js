// @ts-check
// /api/usuarios — ADMIN only (Java: requestMatchers("/api/usuarios/**").hasRole("ADMIN")).
import { z } from 'zod';
import { IdParams } from '#plataforma/http/ruta.js';
import { UsuarioCrearEntrada, NivelEntrada, UsuarioSalida, aActor } from './esquemas.js';

/** @type {{ roles: import('#plataforma/http/ruta.js').Nivel[] }} */
const SOLO_ADMIN = { roles: ['ADMIN'] };

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosUsuarios} casos
 */
export const registrarRutasUsuarios = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/usuarios', acceso: SOLO_ADMIN,
    entrada: {}, salida: z.array(UsuarioSalida),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'POST', path: '/api/usuarios', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: UsuarioCrearEntrada }, salida: UsuarioSalida,
    handler: ({ body }, ctx) => casos.crear(body, aActor(ctx)),
  });

  ruta({
    metodo: 'PATCH', path: '/api/usuarios/:id/nivel', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: NivelEntrada }, salida: UsuarioSalida,
    handler: ({ params, body }, ctx) => casos.cambiarNivel(params.id, body.nivel, aActor(ctx)),
  });

  ruta({
    metodo: 'POST', path: '/api/usuarios/:id/bloquear', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: UsuarioSalida,
    handler: ({ params }, ctx) => casos.bloquear(params.id, aActor(ctx)),
  });

  ruta({
    metodo: 'POST', path: '/api/usuarios/:id/desbloquear', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: UsuarioSalida,
    handler: ({ params }, ctx) => casos.desbloquear(params.id, aActor(ctx)),
  });
};
