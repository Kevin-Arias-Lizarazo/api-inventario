// @ts-check
// Port of Java DevolucionAplicacion (purchase returns).
// - Stock leaves through EGRESO movements labelled "Devolución #id" (inventory ports, same
//   transaction, audited).
// - C4: DELETE voids the return and its movements (with compensation); voided returns no longer
//   count towards "already returned" quantities nor block catalog deletions.
// - SSE after commit with the Java names (+ the movement resources the stock ports touched).
import { noEncontrado, invalido } from '#nucleo/errores.js';
import {
  validarCabecera, validarLinea, cantidadesCompradas, clave, etiquetaDevolucion, esTipoProducto,
  NO_PERTENECE, SUPERA_COMPRADA, STOCK_INSUFICIENTE,
} from './dominio.js';

/** @typedef {import('./dominio.js').Devolucion} Devolucion */
/** @typedef {import('./dominio.js').DatosDevolucion} DatosDevolucion */
/** @typedef {import('./dominio.js').DatosLineaDevolucion} DatosLineaDevolucion */
/** @typedef {import('./dominio.js').ComandoDevolucion} ComandoDevolucion */
/** @typedef {import('./dominio.js').Compra} Compra */
/** @typedef {import('./dominio.js').TipoProducto} TipoProducto */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * Reads never return voided returns.
 * @typedef {{
 *   todos: () => Devolucion[],
 *   porCompra: (compraId: number) => Devolucion[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<Devolucion>,
 *   porId: (id: number) => Devolucion | null,
 *   insertar: (d: DatosDevolucion) => Devolucion,
 *   anular: (id: number, a: Anulacion) => void,
 *   cantidadDevuelta: (compraId: number, tipo: string, productoId: number) => number,
 * }} RepositorioDevoluciones
 */

/**
 * Purchases live in the compras module (wired in main.js; voided purchases are not found).
 * @typedef {{ obtener: (compraId: number) => Compra | null }} PuertoCompras
 */

/**
 * Inventory reads/writes. `disponible` throws the inventory "not found" error (404) like Java
 * herramientas/epps/consumibles/materiales.obtener, and returns the stock Java compares against.
 * @typedef {{
 *   disponible: (tipo: TipoProducto, productoId: number) => number,
 *   registrarMovimientoEnTx: (tipo: TipoProducto, productoId: number, d: { tipo: string, cantidad: number, fecha: string | null, observacion: string }, ctx: ContextoAuditoria) => unknown,
 *   anularConEtiquetaEnTx: (tipo: TipoProducto, productoId: number, etiqueta: string, motivo: string, ctx: ContextoAuditoria) => number,
 * }} PuertoInventario
 */

/**
 * @typedef {{
 *   repo: RepositorioDevoluciones,
 *   compras: PuertoCompras,
 *   inventario: PuertoInventario,
 *   reloj: { ahoraIso: () => string },
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

/** @type {Record<TipoProducto, string[]>} */
const RECURSOS_TIPO = {
  HERRAMIENTA: ['herramientas', 'movimientos-herramientas'],
  EPP: ['epp', 'movimientos-epp'],
  CONSUMIBLE: ['consumibles', 'movimientos-consumibles'],
  MATERIAL: ['materiales', 'movimientos-materiales'],
};

/** @param {Puertos} p */
export const crearCasosDevoluciones = (p) => {
  const { repo, compras, inventario, reloj, transaccion, auditor, notificador } = p;

  /** @param {number} id */
  const obtenerCompra = (id) => compras.obtener(id) ?? (() => { throw noEncontrado('Compra no encontrada'); })();

  /** @param {number} id */
  const obtenerDevolucion = (id) => repo.porId(id) ?? (() => { throw noEncontrado('Devolución no encontrada'); })();

  /**
   * Java notificar: devoluciones, compras and the product resources of the lines.
   * @param {Devolucion} d
   */
  const publicar = (d) => {
    const recursos = new Set(['devoluciones', 'compras']);
    for (const l of d.lineas) if (esTipoProducto(l.tipo)) for (const r of RECURSOS_TIPO[l.tipo]) recursos.add(r);
    for (const r of recursos) notificador.publicar(r);
  };

  /**
   * Java validarDevolucion (same order and messages).
   * @param {ComandoDevolucion} cmd
   * @param {Compra} compra
   * @returns {DatosLineaDevolucion[]}
   */
  const validar = (cmd, compra) => {
    const lineas = validarCabecera(cmd);
    const compradas = cantidadesCompradas(compra.lineas);
    /** @type {Map<string, number>} */
    const nuevas = new Map();
    for (const l of lineas) {
      const v = validarLinea(l);
      if (v.ropa) continue;
      inventario.disponible(v.tipo, v.productoId); // product must exist (404)
      const k = clave(v.tipo, v.productoId);
      const comprada = compradas.get(k);
      if (comprada == null) throw invalido(NO_PERTENECE);
      nuevas.set(k, (nuevas.get(k) ?? 0) + v.cantidad);
      const yaDevuelto = repo.cantidadDevuelta(compra.id, v.tipo, v.productoId);
      if (yaDevuelto + /** @type {number} */ (nuevas.get(k)) > comprada) throw invalido(SUPERA_COMPRADA);
      if (inventario.disponible(v.tipo, v.productoId) < v.cantidad) throw invalido(STOCK_INSUFICIENTE);
    }
    return lineas.map((l) => ({
      tipo: l.tipo ?? null, productoId: l.productoId ?? null, descripcion: l.descripcion ?? null, cantidad: l.cantidad ?? null,
    }));
  };

  return {
    listar: () => repo.todos(),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.paginar(c),

    /** @param {number} compraId */
    listarPorCompra(compraId) {
      obtenerCompra(compraId);
      return repo.porCompra(compraId);
    },

    /**
     * @param {number} compraId
     * @param {ComandoDevolucion} cmd
     * @param {ContextoAuditoria} ctx
     */
    crear(compraId, cmd, ctx) {
      const creada = transaccion(() => {
        const compra = obtenerCompra(compraId);
        const lineas = validar(cmd, compra);
        const d = repo.insertar({ fecha: cmd.fecha ?? null, observacion: cmd.observacion ?? null, compraId, lineas });
        const etiqueta = etiquetaDevolucion(d.id);
        for (const l of d.lineas) {
          if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
          inventario.registrarMovimientoEnTx(l.tipo, l.productoId,
            { tipo: 'EGRESO', cantidad: /** @type {number} */ (l.cantidad), fecha: d.fecha, observacion: etiqueta }, ctx);
        }
        auditor.registrar(ctx, { accion: 'devoluciones.crear', entidad: { tipo: 'devoluciones', id: d.id }, despues: d });
        return d;
      });
      publicar(creada);
      return creada;
    },

    /**
     * C4 replacement of Java eliminar: movements voided with compensation, return voided.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      const antes = transaccion(() => {
        const d = obtenerDevolucion(id);
        const etiqueta = etiquetaDevolucion(id);
        for (const l of d.lineas) {
          if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
          inventario.anularConEtiquetaEnTx(l.tipo, l.productoId, etiqueta, `Anulación de la devolución #${id}`, ctx);
        }
        /** @type {Anulacion} */
        const a = {
          en: reloj.ahoraIso(),
          por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
          motivo: 'Anulado por el usuario',
        };
        repo.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'devoluciones.anular', entidad: { tipo: 'devoluciones', id }, antes: d,
          despues: { ...d, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
        return d;
      });
      publicar(antes);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosDevoluciones>} CasosDevoluciones */
