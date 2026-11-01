// Imperative API for in-app dialogs. DialogosProveedor registers the real implementation;
// until it mounts (or in tests) it falls back to the native browser dialogs.
let impl = null;

export function registrarDialogos(nueva) {
  impl = nueva;
  return () => {
    if (impl === nueva) impl = null;
  };
}

/**
 * Asks the user to confirm an action.
 * @param {string} mensaje
 * @param {{ titulo?: string, aceptar?: string, peligro?: boolean }} [opciones]
 * @returns {Promise<boolean>}
 */
export function confirmar(mensaje, opciones) {
  return impl ? impl.confirmar(mensaje, opciones) : Promise.resolve(window.confirm(mensaje));
}

/**
 * Shows a non-blocking notice.
 * @param {string} mensaje
 * @param {'error' | 'exito' | 'info'} [tipo]
 */
export function avisar(mensaje, tipo = 'error') {
  if (impl) impl.avisar(mensaje, tipo);
  else window.alert(mensaje);
}
