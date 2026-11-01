// @ts-check
// Server-Sent Events channel (C2): GET /api/cambios/suscripcion requires the HttpOnly
// `sse_token` cookie (path /api/cambios) issued at login/renewal. Only resource names are
// published, and only after the transaction commits.

export const COOKIE_SSE = 'sse_token';
export const PATH_COOKIE_SSE = '/api/cambios';
const LATIDO_MS = 25_000;

/**
 * @param {{ registro: import('#dependencias/contratos.js').Registro }} deps
 */
export const crearCambios = ({ registro }) => {
  /** @type {Set<import('express').Response>} */
  const clientes = new Set();

  /** @param {import('express').Response} res @param {string} datos */
  const enviar = (res, datos) => {
    try {
      res.write(`data:${datos}\n\n`);
    } catch {
      clientes.delete(res);
    }
  };

  const latido = setInterval(() => {
    for (const c of clientes) {
      try {
        c.write(': ping\n\n');
      } catch {
        clientes.delete(c);
      }
    }
  }, LATIDO_MS);
  latido.unref();

  return {
    /** @param {import('express').Response} res */
    suscribir(res) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      clientes.add(res);
      res.on('close', () => clientes.delete(res));
      enviar(res, JSON.stringify({ recurso: 'conexion' }));
    },

    /** @param {string} recurso */
    publicar(recurso) {
      const datos = JSON.stringify({ recurso });
      for (const c of clientes) enviar(c, datos);
      registro.debug({ recurso, clientes: clientes.size }, 'sse publish');
    },

    cerrar() {
      clearInterval(latido);
      for (const c of clientes) c.end();
      clientes.clear();
    },
  };
};

/** @typedef {ReturnType<typeof crearCambios>} Cambios */

/**
 * @param {import('../http/ruta.js').Ruta} ruta
 * @param {Cambios} cambios
 * @param {import('../seguridad/sesiones.js').Sesiones} sesiones
 */
export const registrarRutasCambios = (ruta, cambios, sesiones) => {
  ruta({
    metodo: 'GET',
    path: '/api/cambios/suscripcion',
    // Authenticated by the sse_token cookie (EventSource cannot send Bearer headers).
    acceso: 'publico',
    entrada: {},
    salida: 'crudo',
    handler: (_datos, ctx) => {
      const token = ctx.req.cookies?.[COOKIE_SSE];
      const sesion = typeof token === 'string' && token ? sesiones.porSse(token) : null;
      if (!sesion) {
        ctx.res.status(401).json({ mensaje: 'No autorizado' });
        return;
      }
      cambios.suscribir(ctx.res);
    },
  });
};
