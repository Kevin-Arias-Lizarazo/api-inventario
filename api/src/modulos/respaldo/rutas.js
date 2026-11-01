// @ts-check
// /api/backup/** — ADMIN or ROOT (Java SecurityConfig). Same paths, headers and messages as
// BackupControlador; restore errors are wrapped as "No se pudo leer el archivo: <mensaje>".
import { enviarArchivo } from '#plataforma/http/ruta.js';
import { invalido } from '#nucleo/errores.js';
import { MensajeSalida, TIPO_BINARIO, MENSAJE_RESTAURACION, MENSAJE_UPLOADS } from './esquemas.js';

/** @type {import('#plataforma/http/ruta.js').Acceso} */
const ACCESO = { roles: ['ADMIN', 'ROOT'] };

/**
 * Java controller: catch (Exception e) -> DatosInvalidosExcepcion("No se pudo leer el archivo: " + msg).
 * @param {() => Promise<void>} fn
 */
const envolverLectura = async (fn) => {
  try {
    await fn();
  } catch (e) {
    throw invalido(`No se pudo leer el archivo: ${e instanceof Error ? e.message : String(e)}`);
  }
};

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

  ruta({
    metodo: 'POST', path: '/api/backup/restaurar', acceso: ACCESO,
    entrada: {}, salida: MensajeSalida,
    multipart: { archivos: ['archivo'] },
    handler: async ({ archivos }, ctx) => {
      await envolverLectura(() => casos.restaurar(archivos.archivo?.ruta ?? null, ctx.auditoria));
      return { mensaje: MENSAJE_RESTAURACION };
    },
  });

  ruta({
    metodo: 'POST', path: '/api/backup/restaurar-uploads', acceso: ACCESO,
    entrada: {}, salida: MensajeSalida,
    multipart: { archivos: ['archivo'] },
    handler: async ({ archivos }, ctx) => {
      await envolverLectura(() => casos.restaurarUploads(archivos.archivo?.ruta ?? null, ctx.auditoria));
      return { mensaje: MENSAJE_UPLOADS };
    },
  });
};
