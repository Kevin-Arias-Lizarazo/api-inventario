// @ts-check
// World for the A.7 verification test (ROADMAP Fase A.7). Reuses the /paginado coverage world
// (in-memory SQLite migrated with drizzle/principal and seeded, real repositories, real use
// cases, real Express app) and adds what a write needs: a signed CSRF pair and one session per
// role, so the ADMIN-only catalog writes and the LECTOR read-only rule are exercised over HTTP.
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import {
  TOKEN_PRUEBA, SESION_ADMIN, crearMundoPaginado, registrarModulos,
} from '../paginado-cobertura/apoyo.js';

/** Bearer token per role; ADMIN is the token the /paginado world already resolves. */
export const TOKEN_A7 = {
  ADMIN: TOKEN_PRUEBA,
  SUPERVISOR: 'token-a7-supervisor',
  USUARIO: 'token-a7-usuario',
  LECTOR: 'token-a7-lector',
};

/**
 * @param {number} id @param {number} usuarioId @param {string} username
 * @param {'ADMIN' | 'SUPERVISOR' | 'USUARIO' | 'LECTOR'} nivel
 * @returns {import('../../src/plataforma/seguridad/sesiones.js').Sesion}
 */
const sesionDe = (id, usuarioId, username, nivel) => ({
  id,
  usuarioId,
  username,
  nivel,
  accessVence: '2099-01-01T00:00:00.000Z',
  fechaCreacion: '2026-01-01T00:00:00.000Z',
  fechaFin: '2099-01-01T00:00:00.000Z',
  bloqueada: false,
});

const SESIONES = new Map([
  [TOKEN_A7.ADMIN, SESION_ADMIN],
  [TOKEN_A7.SUPERVISOR, sesionDe(2, 3, 'supervisor', 'SUPERVISOR')],
  [TOKEN_A7.USUARIO, sesionDe(3, 4, 'usuario', 'USUARIO')],
  [TOKEN_A7.LECTOR, sesionDe(4, 2, 'lector', 'LECTOR')],
]);

/**
 * Starts the real Express app with the world's modules registered. `pedir` reads; `escribir`
 * sends a JSON write with the CSRF cookie+header pair the route policy demands.
 */
export const iniciarApiA7 = async () => {
  const mundo = crearMundoPaginado();
  const app = await iniciarAppPrueba({
    sesiones: { porAccess: (/** @type {string} */ token) => SESIONES.get(token) ?? null },
    registrar: (ruta) => registrarModulos(ruta, mundo.casos),
  });
  const csrf = app.csrf.emitir();

  /**
   * @param {string} ruta
   * @param {string} [token]
   */
  const leer = async (ruta, token = TOKEN_A7.ADMIN) => {
    const res = await fetch(`${app.url}${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
    const texto = await res.text();
    return { status: res.status, cuerpo: /** @type {any} */ (texto === '' ? null : JSON.parse(texto)) };
  };

  /**
   * @param {'POST' | 'PUT' | 'DELETE'} metodo
   * @param {string} ruta
   * @param {unknown} cuerpo
   * @param {string} [token]
   */
  const escribir = async (metodo, ruta, cuerpo, token = TOKEN_A7.ADMIN) => {
    const res = await fetch(`${app.url}${ruta}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Cookie: `XSRF-TOKEN=${csrf}`,
        'x-xsrf-token': csrf,
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const texto = await res.text();
    return { status: res.status, cuerpo: /** @type {any} */ (texto === '' ? null : JSON.parse(texto)) };
  };

  return {
    url: app.url,
    leer,
    escribir,
    cerrar: async () => {
      await app.cerrar();
      mundo.cerrar();
    },
  };
};
