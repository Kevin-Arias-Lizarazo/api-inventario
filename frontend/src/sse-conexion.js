// Live-update channel (C2) that survives session changes. The API closes a stream as soon as its
// session ends (logout, block, password change, restore, 12 h expiry) and answers 401 to a stream
// without a valid sse_token cookie. EventSource retries by itself after a dropped connection, but
// gives up for good on any non-200 answer (401, 429, 5xx). This keeps the stream tied to the
// logged-in user:
// - open only while there is a user; close on logout or expiry (no stream for an anonymous page);
// - after EventSource gives up, retry with a growing wait (never a tight loop, never a logout:
//   only the API client decides that a session is over);
// - when the session is renewed (fresh sse_token cookie), reconnect at once;
// - after a reconnection, tell the page so it reloads what may have changed meanwhile.

export const URL_SUSCRIPCION = '/api/cambios/suscripcion';
export const ESPERAS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
const CERRADA = 2; // EventSource.CLOSED

/**
 * @param {{
 *   crearFuente: (url: string) => { readyState: number, onopen: any, onmessage: any, onerror: any, close: () => void },
 *   programar: (fn: () => void, ms: number) => unknown,
 *   cancelar: (id: unknown) => void,
 *   alMensaje: (ev: { data: string }) => void,
 *   alReconectar?: () => void,
 * }} deps
 */
export function crearConexionSse({ crearFuente, programar, cancelar, alMensaje, alReconectar = () => {} }) {
  let fuente = null;
  let temporizador = null;
  let intento = 0;
  let activa = false;
  let yaConecto = false;

  function abrir() {
    temporizador = null;
    if (!activa || fuente) return;
    const f = crearFuente(URL_SUSCRIPCION);
    fuente = f;
    f.onopen = () => {
      intento = 0;
      if (yaConecto) alReconectar();
      yaConecto = true;
    };
    f.onmessage = (ev) => alMensaje(ev);
    f.onerror = () => {
      // While CONNECTING the browser is retrying a dropped stream on its own; CLOSED means it
      // gave up (the API refused the stream), so the retry is ours.
      if (f.readyState !== CERRADA || fuente !== f) return;
      f.close();
      fuente = null;
      reintentarLuego();
    };
  }

  function reintentarLuego() {
    if (!activa || temporizador) return;
    const espera = ESPERAS_MS[Math.min(intento, ESPERAS_MS.length - 1)];
    intento++;
    temporizador = programar(abrir, espera);
  }

  return {
    /** Starts the stream for the logged-in user (idempotent). */
    iniciar() {
      if (activa) return;
      activa = true;
      intento = 0;
      yaConecto = false;
      abrir();
    },
    /** Closes everything: logout, expired session or page unmount. */
    detener() {
      activa = false;
      if (temporizador) cancelar(temporizador);
      temporizador = null;
      if (fuente) fuente.close();
      fuente = null;
    },
    /** The session was renewed: if the stream is down, reconnect now instead of waiting. */
    reanudar() {
      if (!activa || fuente) return;
      if (temporizador) cancelar(temporizador);
      temporizador = null;
      intento = 0;
      abrir();
    },
    /** For tests and diagnostics. */
    estado() {
      return { activa, abierta: !!fuente, esperando: !!temporizador, intento };
    },
  };
}
