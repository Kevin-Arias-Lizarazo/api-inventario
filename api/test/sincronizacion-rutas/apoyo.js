// @ts-check
// Shared HTTP helpers for the sync route tests: stub sessions by Bearer token and CSRF-aware fetch.
/** @typedef {Awaited<ReturnType<typeof import('../apoyo/app-prueba.js').iniciarAppPrueba>>} AppPrueba */

/** @type {Record<string, { id: number, usuarioId: number, username: string, nivel: 'ADMIN' | 'SUPERVISOR' | 'USUARIO' | 'LECTOR' | 'ROOT' }>} */
export const SESIONES = {
  admin: { id: 1, usuarioId: 1, username: 'admin', nivel: 'ADMIN' },
  supervisor: { id: 2, usuarioId: 2, username: 'supervisor', nivel: 'SUPERVISOR' },
  usuario: { id: 3, usuarioId: 3, username: 'usuario', nivel: 'USUARIO' },
  lector: { id: 4, usuarioId: 4, username: 'lector', nivel: 'LECTOR' },
  root: { id: 5, usuarioId: 5, username: 'root', nivel: 'ROOT' },
};

/**
 * @param {string | undefined} token
 * @returns {import('../../src/plataforma/seguridad/sesiones.js').Sesion | null}
 */
export const porAccess = (token) => (token && token in SESIONES
  ? /** @type {any} */ (SESIONES[token])
  : null);

/**
 * @param {AppPrueba} app
 * @param {{ metodo?: string, ruta: string, token?: string, cuerpo?: unknown, csrf?: boolean }} opciones
 */
export const pedir = async (app, { metodo = 'GET', ruta, token, cuerpo, csrf = false }) => {
  /** @type {Record<string, string>} */
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (cuerpo !== undefined) headers['content-type'] = 'application/json';
  if (csrf) {
    const t = app.csrf.emitir();
    headers.cookie = `XSRF-TOKEN=${t}`;
    headers['x-xsrf-token'] = t;
  }
  const respuesta = await fetch(`${app.url}${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  let json = null;
  try {
    json = texto === '' ? null : JSON.parse(texto);
  } catch {
    json = null;
  }
  return { status: respuesta.status, texto, json };
};
