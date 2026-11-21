// @ts-check
// /api/instalacion — public and CSRF-exempt, protected by the single-use install token (C3).
import { CompletarEntrada, EstadoSalida, InstalacionSalida } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosInstalacion} casos
 */
export const registrarRutasInstalacion = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/instalacion/estado', acceso: 'publico',
    entrada: {}, salida: EstadoSalida,
    handler: () => ({ pendiente: casos.pendiente() }),
  });

  ruta({
    metodo: 'POST', path: '/api/instalacion/completar', acceso: 'publico', csrf: false,
    entrada: { body: CompletarEntrada }, salida: InstalacionSalida,
    multipart: { archivos: ['db', 'uploads'], maxBytes: 10 * 1024 * 1024 },
    // Once installed the endpoint is closed: reject before reading up to 20 MB of anonymous upload.
    antesDelCuerpo: () => casos.verificarPendiente(),
    handler: ({ body, archivos }, ctx) =>
      casos.completar(
        {
          rootPassword: body.rootPassword,
          adminPassword: body.adminPassword,
          tokenInstalacion: body.tokenInstalacion ?? ctx.req.get('x-install-token') ?? null,
          db: archivos.db?.ruta ?? null,
          uploads: archivos.uploads?.ruta ?? null,
        },
        ctx.auditoria,
      ),
  });
};
