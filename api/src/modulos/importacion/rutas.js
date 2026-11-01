// @ts-check
// /api/importar/** — ADMIN only (Java SecurityConfig).
import { RecursoParams, CsvEntrada, ImportacionSalida, aTextoCsv } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosImportacion} casos
 */
export const registrarRutasImportacion = (ruta, casos) => {
  ruta({
    metodo: 'POST', path: '/api/importar/:recurso', acceso: { roles: ['ADMIN'] },
    entrada: { params: RecursoParams, body: CsvEntrada }, salida: ImportacionSalida,
    handler: ({ params, body }, ctx) => casos.importar(params.recurso, aTextoCsv(body), ctx.auditoria),
  });
};
