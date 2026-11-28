// @ts-check
// Port of Java ImportacionAplicacion (@Transactional). Rows are created through the same use
// cases as the regular endpoints (validation, audit `<recurso>.crear`, SSE), all inside one outer
// transaction: each row runs in its own savepoint, so a failing row rolls back only its own
// changes and notifications and is reported as "Fila N: ...". The notifications of the rows that
// succeed are published once per resource after the outer commit (C16).
// The import itself is audited as `importar.<recurso>` with the SHA-256 of the CSV text.
import { invalido } from '#nucleo/errores.js';
import {
  esImportable, validarTextoCsv, indiceEncabezados, celda, filaVacia, errorDeFila, recursoNoSoportado,
} from './dominio.js';

/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/** @typedef {import('./dominio.js').FilaCsv} FilaCsv */
/** @typedef {import('./dominio.js').ResultadoImportacion} ResultadoImportacion */

/**
 * @typedef {{
 *   nombre: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 * }} ComandoProveedor
 */

/**
 * @typedef {{
 *   nombre: string | null, marca: string | null, unidad: string | null, descripcion: string | null, stock: number,
 * }} ComandoProducto
 */

/**
 * Creation use cases of the owning modules (wired in main.js). Each runs its own
 * (nested) transaction, audits and publishes SSE.
 * @typedef {{
 *   proveedor: (cmd: ComandoProveedor, ctx: ContextoAuditoria) => unknown,
 *   material: (cmd: ComandoProducto, ctx: ContextoAuditoria) => unknown,
 *   consumible: (cmd: ComandoProducto, ctx: ContextoAuditoria) => unknown,
 *   epp: (cmd: ComandoProducto, ctx: ContextoAuditoria) => unknown,
 * }} Creadores
 */

/**
 * @typedef {{
 *   leerCsv: (texto: string) => Promise<FilaCsv[]>,
 *   creadores: Creadores,
 *   sha256: (texto: string) => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosImportacion = ({ leerCsv, creadores, sha256, transaccion, auditor }) => {
  /**
   * @param {string} rec lowercased resource
   * @param {string} recurso resource as received
   * @param {string[]} cols
   * @param {Map<string, number>} idx
   * @param {ContextoAuditoria} ctx
   */
  const crearFila = (rec, recurso, cols, idx, ctx) => {
    const c = (/** @type {string} */ k) => celda(cols, idx, k);
    switch (rec) {
      case 'proveedores':
        return creadores.proveedor({ nombre: c('nombre'), telefono: c('telefono'), correo: c('correo'), direccion: c('direccion') }, ctx);
      case 'materiales':
        return creadores.material({ nombre: c('nombre'), marca: c('marca'), unidad: c('unidad'), descripcion: c('descripcion'), stock: 0 }, ctx);
      case 'consumibles':
        return creadores.consumible({ nombre: c('nombre'), marca: c('marca'), unidad: c('unidad'), descripcion: c('descripcion'), stock: 0 }, ctx);
      case 'epp':
        return creadores.epp({ nombre: c('nombre'), marca: c('marca'), unidad: null, descripcion: c('descripcion'), stock: 0 }, ctx);
      default:
        throw recursoNoSoportado(recurso);
    }
  };

  return {
    /**
     * POST /api/importar/{recurso}
     * @param {string} recurso
     * @param {string} csv
     * @param {ContextoAuditoria} ctx
     * @returns {Promise<ResultadoImportacion>}
     */
    async importar(recurso, csv, ctx) {
      validarTextoCsv(csv);
      /** @type {FilaCsv[]} */
      let filas;
      try {
        filas = await leerCsv(csv);
      } catch (e) {
        throw invalido(`No se pudo leer el CSV: ${e instanceof Error ? e.message : String(e)}`);
      }
      // Only blank rows after the header: Java skips them and reports 0 created.
      const idx = indiceEncabezados(filas[0]?.celdas ?? []);
      const rec = recurso.toLowerCase();
      const huella = sha256(csv);

      return transaccion(() => {
        let creados = 0;
        /** @type {string[]} */
        const errores = [];
        for (const fila of filas.slice(1)) {
          if (filaVacia(fila.celdas)) continue;
          try {
            transaccion(() => crearFila(rec, recurso, fila.celdas, idx, ctx));
            creados++;
          } catch (e) {
            errores.push(errorDeFila(fila.linea, e));
          }
        }
        auditor.registrar(ctx, {
          accion: `importar.${esImportable(rec) ? rec : 'no-soportado'}`,
          entidad: { tipo: 'importar', id: esImportable(rec) ? rec : null },
          despues: { recurso, sha256: huella, caracteres: csv.length, creados, errores: errores.length },
          resultado: esImportable(rec) ? 'OK' : 'RECHAZADO',
        });
        return { creados, errores };
      });
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosImportacion>} CasosImportacion */
