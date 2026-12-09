// @ts-check
// Purchases (C6): one document = the supplier invoice, with its payments.
// - Stock only moves through the inventory movement ports, in the same transaction, audited.
// - C4: DELETE voids purchases and payments. Voiding (or editing) a purchase voids its
//   "Compra #id" movements with compensation. Voided documents leave listings, balances and
//   last-cost calculations.
// - Last cost of products goes through an inventory port: set from the line price on create,
//   recomputed from the latest non-voided purchase line on edit and void. The weighted average
//   cost is recalculated (costos port) once per product touched, in the same transaction and
//   BEFORE the last cost changes: a product without a cost row takes its current last cost as
//   the value of its opening stock (C07).
// - Money is integer cents everywhere (C5), including the product last cost.
// - SSE after commit.
import { conflicto, noEncontrado, invalido } from '#nucleo/errores.js';
import {
  validarCompra, validarPago, resumenPagos, sumaPagos, mismasCantidades, esTipoProducto, etiquetaCompra,
  productosDistintos, COSTO_OBLIGATORIO, TOTAL_MENOR_QUE_PAGADO, ANULE_PAGOS, COMPRA_MIGRADA,
} from './dominio.js';

/** @typedef {import('./dominio.js').Compra} Compra */
/** @typedef {import('./dominio.js').CompraVista} CompraVista */
/** @typedef {import('./dominio.js').DatosCompra} DatosCompra */
/** @typedef {import('./dominio.js').PagoCompra} PagoCompra */
/** @typedef {import('./dominio.js').DatosPago} DatosPago */
/** @typedef {import('./dominio.js').TipoProducto} TipoProducto */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').ComandoCompra} ComandoCompra */
/** @typedef {import('./dominio.js').ComandoPago} ComandoPago */
/** @typedef {import('../../nucleo/tipos.js').Centavos} Centavos */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

/**
 * Reads never return voided documents nor voided payments.
 * @typedef {{
 *   existeProveedor: (id: number) => boolean,
 *   compras: {
 *     todos: () => Compra[],
 *     paginar: (c: ConsultaPaginada) => Pagina<Compra>,
 *     porId: (id: number) => Compra | null,
 *     insertar: (d: DatosCompra) => Compra,
 *     actualizar: (id: number, d: DatosCompra) => Compra,
 *     anular: (id: number, a: Anulacion) => void,
 *     ultimoCostoCentavos: (tipo: string, productoId: number) => Centavos | null,
 *   },
 *   pagos: {
 *     porId: (id: number) => PagoCompra | null,
 *     insertar: (d: DatosPago) => PagoCompra,
 *     anular: (id: number, a: Anulacion) => void,
 *   },
 * }} RepositorioCompras
 */

/**
 * Inventory operations, all inside the caller's transaction. `verificarProducto` and
 * `actualizarUltimoCostoEnTx` throw the inventory 404 messages. The last cost is in cents.
 * @typedef {{
 *   verificarProducto: (tipo: TipoProducto, productoId: number) => void,
 *   registrarMovimientoEnTx: (tipo: TipoProducto, productoId: number, d: { tipo: string, cantidad: number, fecha: string | null, observacion: string }, ctx: ContextoAuditoria) => unknown,
 *   anularConEtiquetaEnTx: (tipo: TipoProducto, productoId: number, etiqueta: string, motivo: string, ctx: ContextoAuditoria) => number,
 *   actualizarUltimoCostoEnTx: (tipo: TipoProducto, productoId: number, costoCentavos: Centavos | null, ctx: ContextoAuditoria) => void,
 * }} PuertoInventario
 */

/**
 * Weighted average cost of the inventory, recalculated (replay of the product's movements)
 * inside the caller's transaction after the purchase movements are written or voided.
 * @typedef {{ recalcularPromedioEnTx: (tipo: TipoProducto, productoId: number, ctx: ContextoAuditoria) => unknown }} PuertoCostos
 */

/**
 * Voided returns do not count.
 * @typedef {{ tienePorCompra: (compraId: number) => boolean }} PuertoDevoluciones
 */

/**
 * @typedef {{
 *   repo: RepositorioCompras,
 *   devoluciones: PuertoDevoluciones,
 *   inventario: PuertoInventario,
 *   costos: PuertoCostos,
 *   decimal: import('./dominio.js').Aritmetica,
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

const MOTIVO_USUARIO = 'Anulado por el usuario';

/** @param {Puertos} p */
export const crearCasosCompras = (p) => {
  const { repo, devoluciones, inventario, costos, decimal, reloj, transaccion, auditor, notificador } = p;

  /** @param {Iterable<string>} recursos */
  const publicar = (recursos) => {
    for (const r of new Set(recursos)) notificador.publicar(r);
  };

  /**
   * compras + the product resources (and their movements) of the lines.
   * @param {...{ tipo: string | null }[]} listas
   */
  const recursosCompra = (...listas) => {
    const recursos = ['compras'];
    for (const lineas of listas) for (const l of lineas) if (esTipoProducto(l.tipo)) recursos.push(...RECURSOS_TIPO[l.tipo]);
    return recursos;
  };

  /**
   * @param {ContextoAuditoria} ctx
   * @param {string} motivo
   * @returns {Anulacion}
   */
  const anulacion = (ctx, motivo) => ({
    en: reloj.ahoraIso(),
    por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
    motivo,
  });

  /** @param {Compra} c @returns {CompraVista} */
  const vista = (c) => ({ ...c, ...resumenPagos(c) });

  /** @param {number} id */
  const obtenerCompra = (id) => repo.compras.porId(id) ?? (() => { throw noEncontrado('Compra no encontrada'); })();

  /** @param {number | null} id */
  const resolverProveedor = (id) => {
    if (id != null && !repo.existeProveedor(id)) throw noEncontrado('Proveedor no encontrado');
  };

  /**
   * Every non-clothing product must exist (inventory 404).
   * @param {DatosCompra} d
   */
  const validarProductos = (d) => {
    for (const l of d.lineas) {
      if (esTipoProducto(l.tipo) && l.productoId != null) inventario.verificarProducto(l.tipo, l.productoId);
    }
  };

  /**
   * One INGRESO per non-clothing line, labelled "Compra #id".
   * @param {Compra} c
   * @param {ContextoAuditoria} ctx
   */
  const aplicarMovimientos = (c, ctx) => {
    const etiqueta = etiquetaCompra(c.id);
    for (const l of c.lineas) {
      if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
      inventario.registrarMovimientoEnTx(l.tipo, l.productoId,
        { tipo: 'INGRESO', cantidad: /** @type {number} */ (l.cantidad), fecha: c.fecha, observacion: etiqueta }, ctx);
    }
  };

  /**
   * C4: the labelled movements are voided with compensation.
   * @param {Compra} c
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   */
  const revertirMovimientos = (c, motivo, ctx) => {
    const etiqueta = etiquetaCompra(c.id);
    for (const { tipo, productoId } of productosDistintos(c.lineas)) {
      inventario.anularConEtiquetaEnTx(tipo, productoId, etiqueta, motivo, ctx);
    }
  };

  /**
   * On create: the unit price of every priced non-clothing line becomes the product's last cost.
   * @param {Compra} c
   * @param {ContextoAuditoria} ctx
   */
  const actualizarCostos = (c, ctx) => {
    for (const l of c.lineas) {
      if (!esTipoProducto(l.tipo) || l.productoId == null || l.costoUnitarioCentavos == null) continue;
      inventario.actualizarUltimoCostoEnTx(l.tipo, l.productoId, l.costoUnitarioCentavos, ctx);
    }
  };

  /**
   * On edit/void: last cost = most recent unit cost among non-voided purchases (or null).
   * @param {{ tipo: string | null, productoId: number | null }[]} lineas
   * @param {ContextoAuditoria} ctx
   */
  const recalcularCostos = (lineas, ctx) => {
    for (const { tipo, productoId } of productosDistintos(lineas)) {
      inventario.actualizarUltimoCostoEnTx(tipo, productoId, repo.compras.ultimoCostoCentavos(tipo, productoId), ctx);
    }
  };

  /**
   * Weighted average of every product touched, one replay per product. Call after the purchase
   * rows and movements are written and before the last cost is updated (C07).
   * @param {{ tipo: string | null, productoId: number | null }[]} lineas
   * @param {ContextoAuditoria} ctx
   */
  const recalcularPromedios = (lineas, ctx) => {
    for (const { tipo, productoId } of productosDistintos(lineas)) costos.recalcularPromedioEnTx(tipo, productoId, ctx);
  };

  const comprasCasos = {
    listar: () => repo.compras.todos().map(vista),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.compras.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map(vista) };
    },

    /** @param {number} id */
    obtener: (id) => vista(obtenerCompra(id)),

    /** @param {ComandoCompra} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const datos = validarCompra(cmd, decimal);
        validarProductos(datos);
        resolverProveedor(datos.proveedorId);
        const c = repo.compras.insertar(datos);
        aplicarMovimientos(c, ctx);
        recalcularPromedios(c.lineas, ctx);
        actualizarCostos(c, ctx);
        auditor.registrar(ctx, { accion: 'compras.crear', entidad: { tipo: 'compras', id: c.id }, despues: c });
        return c;
      });
      publicar(recursosCompra(creada.lineas));
      return vista(creada);
    },

    /**
     * Re-applies the whole purchase: old movements voided with compensation, new ones written,
     * last costs recomputed. With returns registered only prices and header data may change.
     * C05: a purchase migrated from an invoice never moved stock, so its movements are neither
     * voided nor written, and its products and quantities cannot change (409).
     * @param {number} id @param {ComandoCompra} cmd @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const { antes, despues } = transaccion(() => {
        const actual = obtenerCompra(id);
        const datos = validarCompra(cmd, decimal);
        if (datos.sinPrecio && !actual.sinPrecio) throw invalido(COSTO_OBLIGATORIO);
        const conDevoluciones = devoluciones.tienePorCompra(id);
        if (conDevoluciones && !mismasCantidades(actual.lineas, datos.lineas)) {
          throw conflicto('No se puede modificar una compra con devoluciones');
        }
        const migrada = actual.migradaDeFacturaId != null;
        if (migrada && !mismasCantidades(actual.lineas, datos.lineas)) throw conflicto(COMPRA_MIGRADA);
        if ((datos.totalCentavos ?? 0) < sumaPagos(actual.pagos)) throw conflicto(TOTAL_MENOR_QUE_PAGADO);
        validarProductos(datos);
        resolverProveedor(datos.proveedorId);
        // Same products, quantities and date: the stock movements stay as they are. Voiding them
        // would fail once part of the stock has been consumed, just to fix a price.
        const mismoStock = mismasCantidades(actual.lineas, datos.lineas) && actual.fecha === datos.fecha;
        const mueveStock = !conDevoluciones && !migrada && !mismoStock;
        if (mueveStock) revertirMovimientos(actual, `Edición de la compra #${id}`, ctx);
        const c = repo.compras.actualizar(id, datos);
        if (mueveStock) aplicarMovimientos(c, ctx);
        recalcularPromedios([...actual.lineas, ...c.lineas], ctx);
        recalcularCostos([...actual.lineas, ...c.lineas], ctx);
        auditor.registrar(ctx, { accion: 'compras.editar', entidad: { tipo: 'compras', id }, antes: actual, despues: c });
        return { antes: actual, despues: c };
      });
      publicar(recursosCompra(antes.lineas, despues.lineas));
      return vista(despues);
    },

    /**
     * C4: voids its movements with compensation, then the purchase; recomputes last costs.
     * C05: a migrated purchase has no "Compra #id" movements (0007 wrote none and editing writes
     * none), so nothing is voided nor compensated for it.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      const antes = transaccion(() => {
        const actual = obtenerCompra(id);
        if (devoluciones.tienePorCompra(id)) throw conflicto('No se puede eliminar una compra con devoluciones');
        if (actual.pagos.length > 0) throw conflicto(ANULE_PAGOS);
        revertirMovimientos(actual, `Anulación de la compra #${id}`, ctx);
        const a = anulacion(ctx, MOTIVO_USUARIO);
        repo.compras.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'compras.anular', entidad: { tipo: 'compras', id }, antes: actual,
          despues: { ...actual, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
        recalcularPromedios(actual.lineas, ctx);
        recalcularCostos(actual.lineas, ctx);
        return actual;
      });
      publicar(recursosCompra(antes.lineas));
    },
  };

  const pagosCasos = {
    /** @param {number} compraId @param {ComandoPago} cmd @param {ContextoAuditoria} ctx */
    crear(compraId, cmd, ctx) {
      const creado = transaccion(() => {
        const c = obtenerCompra(compraId);
        const datos = validarPago(cmd, c);
        const pago = repo.pagos.insertar({ compraId, ...datos });
        auditor.registrar(ctx, { accion: 'pagos-compra.crear', entidad: { tipo: 'pagos-compra', id: pago.id }, despues: pago });
        return pago;
      });
      publicar(['pagos-compra', 'compras']);
      return creado;
    },

    /**
     * C4: voids the payment.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      transaccion(() => {
        const pago = repo.pagos.porId(id);
        if (!pago) throw noEncontrado('Pago no encontrado');
        const a = anulacion(ctx, MOTIVO_USUARIO);
        repo.pagos.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'pagos-compra.anular', entidad: { tipo: 'pagos-compra', id }, antes: pago,
          despues: { ...pago, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(['pagos-compra', 'compras']);
    },
  };

  return { compras: comprasCasos, pagos: pagosCasos };
};

/** @typedef {ReturnType<typeof crearCasosCompras>} CasosCompras */
