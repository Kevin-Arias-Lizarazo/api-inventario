// @ts-check
// Server-Sent Events channel (C2): GET /api/cambios/suscripcion requires the HttpOnly
// `sse_token` cookie (path /api/cambios) issued at login/renewal. Only resource names are
// published, and only after the outermost transaction commits: modules publish through the
// transactional notifier of plataforma/db/transaccion.js (C16), which calls `publicar` here. An
// open stream is closed as soon as its session stops being valid (logout, block, password
// change, restore, expiry): checked before every event and on every heartbeat, so a revoked
// user receives nothing more.

export const COOKIE_SSE = 'sse_token';
export const PATH_COOKIE_SSE = '/api/cambios';
const LATIDO_MS = 25_000;

/**
 * @param {{
 *   registro: import('#dependencias/contratos.js').Registro,
 *   sesionVigente: (sesionId: number) => boolean,
 *   latidoMs?: number,
 * }} deps
 */
export const crearCambios = ({ registro, sesionVigente, latidoMs = LATIDO_MS }) => {
  /** @type {Map<import('express').Response, number>} session id of each open stream */
  const clientes = new Map();

  /** Ends streams whose session was revoked or expired. */
  const depurar = () => {
    for (const [c, sesionId] of clientes) {
      let vigente = false;
      try {
        vigente = sesionVigente(sesionId);
      } catch (err) {
        registro.error({ err }, 'sse session check failed');
      }
      if (!vigente) {
        clientes.delete(c);
        c.end();
      }
    }
  };

  /** @param {import('express').Response} res @param {string} datos */
  const enviar = (res, datos) => {
    try {
      res.write(`data:${datos}\n\n`);
    } catch {
      clientes.delete(res);
    }
  };

  const latido = setInterval(() => {
    depurar();
    for (const c of clientes.keys()) {
      try {
        c.write(': ping\n\n');
      } catch {
        clientes.delete(c);
      }
    }
  }, latidoMs);
  latido.unref();

  return {
    /** @param {import('express').Response} res @param {number} sesionId */
    suscribir(res, sesionId) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      clientes.set(res, sesionId);
      res.on('close', () => clientes.delete(res));
      enviar(res, JSON.stringify({ recurso: 'conexion' }));
    },

    /** @param {string} recurso */
    publicar(recurso) {
      const datos = JSON.stringify({ recurso });
      depurar();
      for (const c of clientes.keys()) enviar(c, datos);
      registro.debug({ recurso, clientes: clientes.size }, 'sse publish');
    },

    cerrar() {
      clearInterval(latido);
      for (const c of clientes.keys()) c.end();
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
      cambios.suscribir(ctx.res, sesion.id);
    },
  });
};
