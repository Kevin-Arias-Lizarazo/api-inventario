// @ts-check
// Access log (debugging): daily JSONL files with the same format as the Java backend
// (log_dd_MM_yyyy.jsonl for writes, log_get_dd_MM_yyyy.jsonl for GET) plus requestId.
// Never contains passwords or secrets (only method, path, status, user).
import { appendFile, mkdir, readdir, unlink, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * @typedef {{
 *   fecha: string, usuario: string, rol: string | null, ip: string | null,
 *   metodo: string, ruta: string, recurso: string | null, accion: string,
 *   resultado: string, duracionMs: number, detalle: string | null, requestId: string,
 * }} EntradaAcceso
 */

/** @param {string} hoyLocal YYYY-MM-DD */
const sufijo = (hoyLocal) => {
  const [a, m, d] = hoyLocal.split('-');
  return `${d}_${m}_${a}`;
};

/**
 * @param {{ dirLogs: string, reloj: import('#dependencias/contratos.js').Reloj, registro: import('#dependencias/contratos.js').Registro, retencionDias: number }} deps
 */
export const crearLogAccesos = ({ dirLogs, reloj, registro, retencionDias }) => {
  let listo = mkdir(dirLogs, { recursive: true });
  /** @type {Promise<void>} */
  let cola = Promise.resolve();

  /** @param {EntradaAcceso} e */
  const escribir = (e) => {
    const prefijo = e.metodo.toUpperCase() === 'GET' ? 'log_get_' : 'log_';
    const archivo = path.join(dirLogs, `${prefijo}${sufijo(reloj.hoyLocal())}.jsonl`);
    // Serialized appends so lines never interleave.
    cola = cola
      .then(() => listo)
      .then(() => appendFile(archivo, JSON.stringify(e) + '\n', 'utf8'))
      .catch((err) => {
        registro.error({ err }, 'access log write failed');
        listo = mkdir(dirLogs, { recursive: true });
      });
  };

  /** Deletes access-log files older than the retention window. */
  const purgar = async () => {
    const limite = Date.now() - retencionDias * 86_400_000;
    try {
      for (const n of await readdir(dirLogs)) {
        if (!/^log_(get_)?\d{2}_\d{2}_\d{4}\.jsonl$/.test(n)) continue;
        const ruta = path.join(dirLogs, n);
        if ((await stat(ruta)).mtimeMs < limite) await unlink(ruta);
      }
    } catch (err) {
      registro.warn({ err }, 'access log purge failed');
    }
  };

  return { escribir, purgar };
};

/** @typedef {ReturnType<typeof crearLogAccesos>} LogAccesos */
