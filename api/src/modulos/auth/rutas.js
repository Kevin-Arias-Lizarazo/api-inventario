// @ts-check
// /api/auth — same contract as AuthControlador, plus the sse_token cookie (C2) and refresh rotation.
import { COOKIE_CSRF } from '#plataforma/seguridad/csrf.js';
import { COOKIE_SSE, PATH_COOKIE_SSE } from '#plataforma/cambios/sse.js';
import {
  LoginEntrada, CambiarContrasenaEntrada, CambiarContrasenaTerceroEntrada, LoginSalida, UsuarioRespuesta, CsrfSalida, aSolicitante,
} from './esquemas.js';

const COOKIE_REFRESH = 'refresh_token';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * @param {import('express').Response} res
 * @param {boolean} seguro
 * @param {{ refresh: string, sse: string } | null} tokens null clears the cookies
 */
const fijarCookies = (res, seguro, tokens) => {
  const base = { httpOnly: true, sameSite: /** @type {const} */ ('strict'), secure: seguro };
  if (tokens) {
    res.cookie(COOKIE_REFRESH, tokens.refresh, { ...base, path: '/api/auth', maxAge: MAX_AGE_MS });
    res.cookie(COOKIE_SSE, tokens.sse, { ...base, path: PATH_COOKIE_SSE, maxAge: MAX_AGE_MS });
  } else {
    res.cookie(COOKIE_REFRESH, '', { ...base, path: '/api/auth', maxAge: 0 });
    res.cookie(COOKIE_SSE, '', { ...base, path: PATH_COOKIE_SSE, maxAge: 0 });
  }
};

/** @param {import('#plataforma/http/ruta.js').Ctx} ctx */
const refreshDe = (ctx) => {
  const v = ctx.req.cookies?.[COOKIE_REFRESH];
  return typeof v === 'string' ? v : null;
};

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosAuth} casos
 * @param {import('#plataforma/seguridad/csrf.js').Csrf} csrf
 */
export const registrarRutasAuth = (ruta, casos, csrf) => {
  ruta({
    metodo: 'POST', path: '/api/auth/login', acceso: 'publico', csrf: false,
    entrada: { body: LoginEntrada }, salida: LoginSalida,
    handler: async ({ body }, ctx) => {
      const r = await casos.login(body, aSolicitante(ctx));
      fijarCookies(ctx.res, ctx.req.secure, r);
      return { accessToken: r.accessToken, usuario: r.usuario };
    },
  });

  ruta({
    metodo: 'POST', path: '/api/auth/renovar', acceso: 'publico',
    entrada: {}, salida: LoginSalida,
    handler: (_d, ctx) => {
      const r = casos.renovar(refreshDe(ctx), aSolicitante(ctx));
      fijarCookies(ctx.res, ctx.req.secure, r);
      return { accessToken: r.accessToken, usuario: r.usuario };
    },
  });

  ruta({
    metodo: 'POST', path: '/api/auth/logout', acceso: 'autenticado', permiteLector: true,
    entrada: {}, salida: null,
    handler: (_d, ctx) => {
      casos.logout(refreshDe(ctx), aSolicitante(ctx));
      fijarCookies(ctx.res, ctx.req.secure, null);
    },
  });

  ruta({
    metodo: 'POST', path: '/api/auth/cambiar-contrasena', acceso: 'autenticado', permiteLector: true,
    entrada: { body: CambiarContrasenaEntrada }, salida: null,
    handler: ({ body }, ctx) => casos.cambiarContrasena(body, aSolicitante(ctx)),
  });

  ruta({
    // Public and CSRF-exempt like in Java: authorized either by the root secret or by an ADMIN Bearer.
    metodo: 'POST', path: '/api/auth/cambiar-contrasena-usuario', acceso: 'publico', csrf: false,
    entrada: { body: CambiarContrasenaTerceroEntrada }, salida: null,
    handler: ({ body }, ctx) => casos.cambiarContrasenaTercero(body, aSolicitante(ctx)),
  });

  ruta({
    metodo: 'GET', path: '/api/auth/me', acceso: 'autenticado',
    entrada: {}, salida: UsuarioRespuesta,
    handler: (_d, ctx) => casos.me(aSolicitante(ctx)),
  });

  ruta({
    metodo: 'GET', path: '/api/auth/csrf', acceso: 'publico',
    entrada: {}, salida: CsrfSalida,
    handler: (_d, ctx) => {
      // SEG-2: a validly signed cookie token is returned as is (cookie untouched), so another tab
      // fetching the token does not break the open ones; a missing or invalid one is replaced.
      const vigente = csrf.vigente(ctx.req.cookies?.[COOKIE_CSRF]);
      if (vigente) return { token: vigente };
      const token = csrf.emitir();
      ctx.res.cookie(COOKIE_CSRF, token, { httpOnly: true, sameSite: 'strict', secure: ctx.req.secure, path: '/' });
      return { token };
    },
  });
};
