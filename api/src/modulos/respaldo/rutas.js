// @ts-check
// /api/backup/** — ADMIN or ROOT (Java SecurityConfig). Downloads only: the database hot copy
// and the uploads ZIP. Restoring from an HTTP upload is no longer offered.
import { enviarArchivo } from '#plataforma/http/ruta.js';
import { TIPO_BINARIO } from './esquemas.js';

/** @type {import('#plataforma/http/ruta.js').Acceso} */
const ACCESO = { roles: ['ADMIN', 'ROOT'] };

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosRespaldo} casos
 */
export const registrarRutasRespaldo = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/backup', acceso: ACCESO,
    entrada: {}, salida: 'crudo',
    handler: async (_d, ctx) => {
      const d = await casos.descargar(ctx.auditoria);
      await enviarArchivo(ctx.res, { ruta: d.ruta, nombre: d.nombreDescarga, tipo: TIPO_BINARIO, borrar: d.borrar });
    },
  });

  ruta({
    metodo: 'POST', path: '/api/backup/exportar-uploads', acceso: ACCESO,
    entrada: {}, salida: 'crudo',
    handler: async (_d, ctx) => {
      const d = await casos.exportarUploads(ctx.auditoria);
      await enviarArchivo(ctx.res, { ruta: d.ruta, nombre: d.nombreDescarga, tipo: TIPO_BINARIO, borrar: d.borrar });
    },
  });
};
