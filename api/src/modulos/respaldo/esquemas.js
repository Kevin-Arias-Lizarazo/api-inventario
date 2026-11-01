// @ts-check
// HTTP schemas for /api/backup. Downloads are raw ('crudo'); restores answer {"mensaje": "..."}.
import { z } from 'zod';

export const MensajeSalida = z.object({ mensaje: z.string() });

export const MENSAJE_RESTAURACION = 'Backup validado. La restauración se aplicará al reiniciar el servicio';
export const MENSAJE_UPLOADS = 'Uploads restaurados correctamente';

/** application/octet-stream as Spring MediaType.APPLICATION_OCTET_STREAM. */
export const TIPO_BINARIO = 'application/octet-stream';
