// @ts-check
// Port of Java OrdenCompraAplicacion. Every write is audited in the same transaction and
// published over SSE after commit. C4: DELETE voids the order (it never moved stock).
import { noEncontrado } from '#nucleo/errores.js';
import { validarOrden, completarOrden } from './dominio.js';

/** @typedef {import('./dominio.js').OrdenCompra} OrdenCompra */
/** @typedef {import('./dominio.js').DatosOrden} DatosOrden */
/** @typedef {import('./dominio.js').ComandoOrden} ComandoOrden */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * Reads never return voided orders.
 * @typedef {{
 *   todos: () => OrdenCompra[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<OrdenCompra>,
 *   porId: (id: number) => OrdenCompra | null,
 *   existeProveedor: (id: number) => boolean,
 *   insertar: (d: DatosOrden) => OrdenCompra,
 *   actualizar: (id: number, d: DatosOrden) => OrdenCompra,
 *   anular: (id: number, a: Anulacion) => void,
 * }} RepositorioOrdenesCompra
 */

/**
 * @typedef {{
 *   repo: RepositorioOrdenesCompra,
 *   decimal: import('./dominio.js').Aritmetica,
 *   reloj: { ahoraIso: () => string },
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const RECURSO = 'ordenes-compra';

/** @param {Puertos} p */
export const crearCasosOrdenesCompra = ({ repo, decimal, reloj, transaccion, auditor, notificador }) => {
  /** @param {number} id */
  const obtener = (id) => repo.porId(id) ?? (() => { throw noEncontrado('Orden de compra no encontrada'); })();

  /**
   * Java validar + completar; an unknown supplier id becomes no supplier (Java guardar).
   * @param {ComandoOrden} cmd
   * @returns {DatosOrden}
   */
  const datosOrden = (cmd) => {
    const { lineas, total } = completarOrden(validarOrden(cmd), decimal);
    const proveedorId = cmd.proveedorId != null && repo.existeProveedor(cmd.proveedorId) ? cmd.proveedorId : null;
    return { fecha: cmd.fecha ?? null, observacion: cmd.observacion ?? null, proveedorId, total, lineas };
  };

  return {
    listar: () => repo.todos(),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.paginar(c),

    obtener,

    /** @param {ComandoOrden} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const o = repo.insertar(datosOrden(cmd));
        auditor.registrar(ctx, { accion: 'ordenes-compra.crear', entidad: { tipo: RECURSO, id: o.id }, despues: o });
        return o;
      });
      notificador.publicar(RECURSO);
      return creada;
    },

    /** @param {number} id @param {ComandoOrden} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = obtener(id);
        const o = repo.actualizar(id, datosOrden(cmd));
        auditor.registrar(ctx, { accion: 'ordenes-compra.editar', entidad: { tipo: RECURSO, id }, antes, despues: o });
        return o;
      });
      notificador.publicar(RECURSO);
      return guardada;
    },

    /**
     * C4 replacement of Java eliminar.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      transaccion(() => {
        const antes = obtener(id);
        /** @type {Anulacion} */
        const a = {
          en: reloj.ahoraIso(),
          por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
          motivo: 'Anulado por el usuario',
        };
        repo.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'ordenes-compra.anular', entidad: { tipo: RECURSO, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      notificador.publicar(RECURSO);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosOrdenesCompra>} CasosOrdenesCompra */
