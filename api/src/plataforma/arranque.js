// @ts-check
// Turns a startup failure into one actionable line for the operator (Spanish, like the install
// guide). The raw error is still printed after it for support. Never includes secret values.

/**
 * @param {unknown} err
 * @returns {string} what happened and what to do
 */
export const explicarErrorArranque = (err) => {
  const e = /** @type {{ code?: string, path?: string, message?: string }} */ (err ?? {});
  const ruta = typeof e.path === 'string' ? e.path : '';
  const mensaje = typeof e.message === 'string' ? e.message : String(err);
  if (e.code === 'SECRETO_FIRMA_CORRUPTO') {
    return `El servidor no arrancó: la clave de firma guardada en ${ruta} está dañada. Borre ese archivo y vuelva a iniciar: se genera otra (las sesiones siguen; los enlaces de fotos se renuevan al recargar la página).`;
  }
  if (mensaje.startsWith('Invalid configuration') || mensaje.startsWith('Configuración inválida')) {
    return 'El servidor no arrancó: la configuración es inválida (detalle abajo).';
  }
  if (e.code === 'ENOENT' && /drizzle/.test(ruta)) {
    return `El servidor no arrancó: faltan los archivos de migración (${ruta}). La copia del programa está incompleta: vuelva a copiar la carpeta api completa y reconstruya la imagen.`;
  }
  if (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS' || /ERR_ACCESS_DENIED/.test(String(e.code))) {
    return `El servidor no arrancó: no tiene permiso para usar ${ruta || 'la carpeta de datos'}. Verifique que DATA_DIR apunte al volumen /data y que pertenezca al usuario del contenedor.`;
  }
  if (e.code === 'ENOSPC') {
    return 'El servidor no arrancó: el disco está lleno. Libere espacio (por ejemplo, mueva backups antiguos fuera del equipo) y vuelva a iniciar.';
  }
  if (e.code === 'EADDRINUSE') {
    return 'El servidor no arrancó: el puerto ya está en uso por otro programa. Cierre ese programa o cambie PORT.';
  }
  return 'El servidor no arrancó por un error inesperado (detalle abajo). Copie este registro para soporte.';
};
