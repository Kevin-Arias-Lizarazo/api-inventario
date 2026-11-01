// @ts-check
// /api/reportes/*.pdf — any authenticated user (Java anyRequest().authenticated()).
// Headers as ReportePdfControlador: Content-Type application/pdf, attachment; filename="<nombre>".
import { enviarBuffer } from '#plataforma/http/ruta.js';
import { RangoQuery, TIPO_PDF } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosReportes} casos
 */
export const registrarRutasReportes = (ruta, casos) => {
  /**
   * @param {string} nombre
   * @param {(query: { desde?: string, hasta?: string }) => Promise<Buffer>} generar
   */
  const pdf = (nombre, generar) =>
    ruta({
      metodo: 'GET', path: `/api/reportes/${nombre}`, acceso: 'autenticado',
      entrada: { query: RangoQuery }, salida: 'crudo',
      handler: async ({ query }, ctx) => {
        enviarBuffer(ctx.res, { datos: await generar(query), nombre, tipo: TIPO_PDF });
      },
    });

  pdf('inventario.pdf', () => casos.inventario());
  pdf('facturas.pdf', (q) => casos.facturas(q.desde, q.hasta));
  pdf('valor-inventario.pdf', () => casos.valorInventario());
  pdf('alertas-reposicion.pdf', () => casos.alertasReposicion());
};
