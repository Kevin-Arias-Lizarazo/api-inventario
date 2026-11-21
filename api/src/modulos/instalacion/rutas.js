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
    // Reject before reading up to 20 MB of anonymous upload: once installed the endpoint is closed,
    // and while pending a wrong X-Install-Token is refused without touching the body.
    antesDelCuerpo: (req) => casos.verificarAntesDelCuerpo(req.get('x-install-token') ?? null),
    handler: ({ body, archivos }, ctx) =>
      casos.completar(
        {
          rootPassword: body.rootPassword,
          adminPassword: body.adminPassword,
          // The header, when present, was already checked before the body and wins over the field.
          tokenInstalacion: ctx.req.get('x-install-token') ?? body.tokenInstalacion ?? null,
          db: archivos.db?.ruta ?? null,
          uploads: archivos.uploads?.ruta ?? null,
        },
        ctx.auditoria,
      ),
  });
};
