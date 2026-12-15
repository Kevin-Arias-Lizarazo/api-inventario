// @ts-check
// Local sync routes: S7 ADMIN activation, S8 pending summary (ADMIN and SUPERVISOR) and
// ADMIN-only actions to resume or retry. SUPERVISOR only reads; it has no action route.
import {
  ActivacionEntrada,
  ActivacionSalida,
  ConfiguracionNubeEntrada,
  ConfiguracionNubeSalida,
  MensajeConfiguracionSalida,
  PendientesSalida,
} from './esquemas.js';

/** @type {import('#plataforma/http/ruta.js').Acceso} */
const SOLO_ADMIN = { roles: ['ADMIN'] };

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosSincronizacion} casos
 */
export const registrarRutasSincronizacion = (ruta, casos) => {
  ruta({
    metodo: 'POST', path: '/api/activacion/instalacion', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: ActivacionEntrada }, salida: ActivacionSalida,
    handler: ({ body }) => casos.activar({ token: body.token, etiqueta: body.etiqueta }),
  });

  ruta({
    metodo: 'GET', path: '/api/sincronizacion/pendientes', acceso: { roles: ['ADMIN', 'SUPERVISOR'] },
    entrada: {}, salida: PendientesSalida,
    handler: () => casos.pendientes(),
  });

  ruta({
    metodo: 'POST', path: '/api/sincronizacion/reanudar', acceso: SOLO_ADMIN,
    entrada: {}, salida: PendientesSalida,
    handler: () => casos.reanudar(),
  });

  ruta({
    metodo: 'POST', path: '/api/sincronizacion/reintentar', acceso: SOLO_ADMIN,
    entrada: {}, salida: PendientesSalida,
    handler: () => casos.reintentar(),
  });
};

/**
 * T1 cloud URL configuration: ADMIN-only read and write. Registered independently of NUBE_URL so
 * the operator can set the URL before the server has any effective cloud transport.
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-configuracion.js').CasosConfiguracion} casosConfiguracion
 */
export const registrarRutasConfiguracionNube = (ruta, casosConfiguracion) => {
  ruta({
    metodo: 'GET', path: '/api/sincronizacion/configuracion', acceso: SOLO_ADMIN,
    entrada: {}, salida: ConfiguracionNubeSalida,
    handler: () => casosConfiguracion.configuracion(),
  });

  ruta({
    metodo: 'PUT', path: '/api/sincronizacion/configuracion', acceso: SOLO_ADMIN,
    entrada: { body: ConfiguracionNubeEntrada }, salida: MensajeConfiguracionSalida,
    handler: ({ body }) => casosConfiguracion.guardar({ nubeUrl: body.nubeUrl }),
  });
};
