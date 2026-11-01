// @ts-check
// Port of Java CompraAplicacion, FacturaAplicacion and PagoFacturaAplicacion. One module because
// purchases and invoices link to each other inside the same transaction (an invoice may create
// its purchase; voiding either one unlinks the other).
// - Stock only moves through the inventory movement ports, in the same transaction, audited.
// - C4: DELETE voids purchases, invoices and payments. Voiding a purchase (or editing it) voids
//   its "Compra #id" movements with compensation; voiding an invoice also voids its payments.
//   Voided documents leave listings, totals, payment state and last-cost calculations.
// - Last cost of products goes through an inventory port (Java ProductoCostoPersistencia).
// - Money calculations are exact (Decimal port) with the Java 0.001 tolerances.
// - SSE after commit with the Java CambiosNotificador names.
import { conflicto, noEncontrado } from '#nucleo/errores.js';
import {
  validarCompra, validarFactura, completarSubtotales, sumaPagos, resumenPagos, validarPago, validarTotalContraPagado,
  esTipoProducto, etiquetaCompra, productosDistintos,
} from './dominio.js';

/** @typedef {import('./dominio.js').Compra} Compra */
/** @typedef {import('./dominio.js').DatosCompra} DatosCompra */
/** @typedef {import('./dominio.js').Factura} Factura */
/** @typedef {import('./dominio.js').DatosFactura} DatosFactura */
/** @typedef {import('./dominio.js').FacturaVista} FacturaVista */
/** @typedef {import('./dominio.js').PagoFactura} PagoFactura */
/** @typedef {import('./dominio.js').DatosPago} DatosPago */
/** @typedef {import('./dominio.js').TipoProducto} TipoProducto */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').ComandoCompra} ComandoCompra */
/** @typedef {import('./dominio.js').ComandoFactura} ComandoFactura */
/** @typedef {import('./dominio.js').ComandoPago} ComandoPago */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

/**
 * Reads never return voided documents.
 * @typedef {{
 *   existeProveedor: (id: number) => boolean,
 *   compras: {
 *     todos: () => Compra[],
 *     paginar: (c: ConsultaPaginada) => Pagina<Compra>,
 *     porId: (id: number) => Compra | null,
 *     insertar: (d: DatosCompra) => Compra,
 *     actualizar: (id: number, d: DatosCompra) => Compra,
 *     vincularFactura: (compraId: number, facturaId: number | null) => void,
 *     anular: (id: number, a: Anulacion) => void,
 *   },
 *   facturas: {
 *     todos: () => Factura[],
 *     paginar: (c: ConsultaPaginada) => Pagina<Factura>,
 *     porId: (id: number) => Factura | null,
 *     idPorCompra: (compraId: number) => number | null,
 *     insertar: (d: DatosFactura) => Factura,
 *     actualizar: (id: number, d: DatosFactura) => Factura,
 *     vincularCompra: (facturaId: number, compraId: number | null) => void,
 *     anular: (id: number, a: Anulacion) => void,
 *     ultimoCosto: (tipo: string, productoId: number) => number | null,
 *   },
 *   pagos: {
 *     porFactura: (facturaId: number) => PagoFactura[],
 *     porFacturas: (ids: number[]) => Map<number, PagoFactura[]>,
 *     porId: (id: number) => PagoFactura | null,
 *     insertar: (d: DatosPago) => PagoFactura,
 *     anular: (id: number, a: Anulacion) => void,
 *   },
 * }} RepositorioCompras
 */

/**
 * Inventory operations, all inside the caller's transaction. `verificarProducto` and
 * `actualizarUltimoCostoEnTx` throw the inventory 404 messages (Java herramientas/epps/
 * consumibles/materiales.obtener and ProductoCostoPersistenciaJpa).
 * @typedef {{
 *   verificarProducto: (tipo: TipoProducto, productoId: number) => void,
 *   registrarMovimientoEnTx: (tipo: TipoProducto, productoId: number, d: { tipo: string, cantidad: number, fecha: string | null, observacion: string }, ctx: ContextoAuditoria) => unknown,
 *   anularConEtiquetaEnTx: (tipo: TipoProducto, productoId: number, etiqueta: string, motivo: string, ctx: ContextoAuditoria) => number,
 *   actualizarUltimoCostoEnTx: (tipo: TipoProducto, productoId: number, costo: number | null, ctx: ContextoAuditoria) => void,
 * }} PuertoInventario
 */

/**
 * Java DevolucionPersistencia.tienePorCompra (voided returns do not count).
 * @typedef {{ tienePorCompra: (compraId: number) => boolean }} PuertoDevoluciones
 */

/**
 * @typedef {{
 *   repo: RepositorioCompras,
 *   devoluciones: PuertoDevoluciones,
 *   inventario: PuertoInventario,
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
  const { repo, devoluciones, inventario, decimal, reloj, transaccion, auditor, notificador } = p;

  /** @param {Iterable<string>} recursos */
  const publicar = (recursos) => {
    for (const r of new Set(recursos)) notificador.publicar(r);
  };

  /**
   * Java notificarCompra: compras + the product resources of the lines (and their movements,
   * published by the nested Java movement use cases).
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

  /** @param {number} id */
  const obtenerCompra = (id) => repo.compras.porId(id) ?? (() => { throw noEncontrado('Compra no encontrada'); })();
  /** @param {number} id */
  const obtenerFactura = (id) => repo.facturas.porId(id) ?? (() => { throw noEncontrado('Factura no encontrada'); })();

  /**
   * Java resolverProveedor (inside guardar).
   * @param {number | null} id
   */
  const resolverProveedor = (id) => {
    if (id != null && !repo.existeProveedor(id)) throw noEncontrado('Proveedor no encontrado');
  };

  // ---- Purchases: stock movements ----

  /**
   * Java validarProductos: every non-clothing product must exist (inventory 404).
   * @param {DatosCompra} d
   */
  const validarProductos = (d) => {
    for (const l of d.lineas) {
      if (esTipoProducto(l.tipo) && l.productoId != null) inventario.verificarProducto(l.tipo, l.productoId);
    }
  };

  /**
   * Java aplicarMovimientos: one INGRESO per non-clothing line, labelled "Compra #id".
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
   * C4 replacement of Java revertirMovimientos: the labelled movements are voided with compensation.
   * @param {Compra} c
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   */
  const revertirMovimientos = (c, motivo, ctx) => {
    const etiqueta = etiquetaCompra(c.id);
    for (const l of c.lineas) {
      if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
      inventario.anularConEtiquetaEnTx(l.tipo, l.productoId, etiqueta, motivo, ctx);
    }
  };

  /**
   * Java CompraAplicacion.crear without the SSE (also used by invoices with crearCompra).
   * @param {ComandoCompra} cmd
   * @param {ContextoAuditoria} ctx
   */
  const crearCompraEnTx = (cmd, ctx) => {
    const datos = validarCompra(cmd);
    validarProductos(datos);
    resolverProveedor(datos.proveedorId);
    const c = repo.compras.insertar(datos);
    aplicarMovimientos(c, ctx);
    auditor.registrar(ctx, { accion: 'compras.crear', entidad: { tipo: 'compras', id: c.id }, despues: c });
    return c;
  };

  /**
   * Links a purchase to an invoice (or unlinks it with null), audited as an edit of the purchase.
   * @param {Compra} c
   * @param {number | null} facturaId
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   */
  const vincularCompra = (c, facturaId, motivo, ctx) => {
    repo.compras.vincularFactura(c.id, facturaId);
    auditor.registrar(ctx, { accion: 'compras.editar', entidad: { tipo: 'compras', id: c.id }, antes: c, despues: { ...c, facturaId }, motivo });
  };

  // ---- Invoices: payment summary and last cost ----

  /**
   * Java enriquecerPagos for a batch of invoices (one query for all the payments).
   * @param {Factura[]} lista
   * @returns {FacturaVista[]}
   */
  const vistas = (lista) => {
    const pagos = repo.pagos.porFacturas(lista.map((f) => f.id));
    return lista.map((f) => {
      const propios = pagos.get(f.id) ?? [];
      return { ...f, crearCompra: false, ...resumenPagos(f.total, propios, decimal), pagos: propios };
    });
  };

  /** @param {Factura} f */
  const vista = (f) => vistas([f])[0];

  /**
   * Java actualizarCostos: the unit cost of every non-clothing line becomes the product's last cost.
   * @param {Factura} f
   * @param {ContextoAuditoria} ctx
   */
  const actualizarCostos = (f, ctx) => {
    for (const l of f.lineas) {
      if (!esTipoProducto(l.tipo) || l.productoId == null) continue;
      inventario.actualizarUltimoCostoEnTx(l.tipo, l.productoId, l.costoUnitario, ctx);
    }
  };

  /**
   * Java recalcularCostos: last cost = most recent unit cost among non-voided invoices (or null).
   * @param {{ tipo: string | null, productoId: number | null }[]} lineas
   * @param {ContextoAuditoria} ctx
   */
  const recalcularCostos = (lineas, ctx) => {
    for (const { tipo, productoId } of productosDistintos(lineas)) {
      inventario.actualizarUltimoCostoEnTx(tipo, productoId, repo.facturas.ultimoCosto(tipo, productoId), ctx);
    }
  };

  /**
   * Validated invoice data (Java validarFactura + completarSubtotales).
   * @param {ComandoFactura} cmd
   * @returns {DatosFactura}
   */
  const datosFactura = (cmd) => {
    const { lineas, total } = completarSubtotales(validarFactura(cmd), decimal);
    return {
      numero: cmd.numero ?? null,
      fecha: cmd.fecha ?? null,
      observacion: cmd.observacion ?? null,
      proveedorId: cmd.proveedorId ?? null,
      compraId: cmd.compraId ?? null,
      total,
      lineas,
    };
  };

  // ---- Use cases ----

  const comprasCasos = {
    listar: () => repo.compras.todos(),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.compras.paginar(c),

    obtener: obtenerCompra,

    /** @param {ComandoCompra} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => crearCompraEnTx(cmd, ctx));
      publicar(recursosCompra(creada.lineas));
      return creada;
    },

    /** @param {number} id @param {ComandoCompra} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const { antes, despues } = transaccion(() => {
        const actual = obtenerCompra(id);
        if (actual.facturaId != null) throw conflicto('No se puede modificar una compra ya facturada');
        if (devoluciones.tienePorCompra(id)) throw conflicto('No se puede modificar una compra con devoluciones');
        const datos = validarCompra(cmd);
        validarProductos(datos);
        revertirMovimientos(actual, `Edición de la compra #${id}`, ctx);
        resolverProveedor(datos.proveedorId);
        const c = repo.compras.actualizar(id, datos);
        aplicarMovimientos(c, ctx);
        auditor.registrar(ctx, { accion: 'compras.editar', entidad: { tipo: 'compras', id }, antes: actual, despues: c });
        return { antes: actual, despues: c };
      });
      publicar(recursosCompra(antes.lineas, despues.lineas));
      return despues;
    },

    /**
     * C4 replacement of Java eliminar: unlinks its invoice, voids its movements with
     * compensation and voids the purchase.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      const antes = transaccion(() => {
        const actual = obtenerCompra(id);
        if (devoluciones.tienePorCompra(id)) throw conflicto('No se puede eliminar una compra con devoluciones');
        if (actual.facturaId != null) {
          // Java facturaPersistencia.desvincularCompra(id)
          const facturaId = repo.facturas.idPorCompra(id);
          const factura = facturaId == null ? null : repo.facturas.porId(facturaId);
          if (factura) {
            repo.facturas.vincularCompra(factura.id, null);
            auditor.registrar(ctx, {
              accion: 'facturas.editar', entidad: { tipo: 'facturas', id: factura.id },
              antes: factura, despues: { ...factura, compraId: null }, motivo: `Anulación de la compra #${id}`,
            });
          }
        }
        revertirMovimientos(actual, `Anulación de la compra #${id}`, ctx);
        const a = anulacion(ctx, MOTIVO_USUARIO);
        repo.compras.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'compras.anular', entidad: { tipo: 'compras', id }, antes: actual,
          despues: { ...actual, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
        return actual;
      });
      publicar(recursosCompra(antes.lineas));
    },
  };

  const facturasCasos = {
    listar: () => vistas(repo.facturas.todos()),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.facturas.paginar(c);
      return { ...pagina, contenido: vistas(pagina.contenido) };
    },

    /** @param {number} id */
    obtener: (id) => vista(obtenerFactura(id)),

    /** @param {ComandoFactura} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const { factura, compra } = transaccion(() => {
        const datos = datosFactura(cmd);
        /** @type {Compra | null} */
        let compraCreada = null;
        /** @type {Factura} */
        let f;
        if (cmd.crearCompra === true) {
          // Java compraDesdeFactura + compras.crear
          compraCreada = crearCompraEnTx({
            fecha: datos.fecha,
            observacion: datos.observacion,
            proveedorId: datos.proveedorId,
            facturaId: null,
            lineas: datos.lineas.map((l) => ({ tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad })),
          }, ctx);
          resolverProveedor(datos.proveedorId);
          f = repo.facturas.insertar({ ...datos, compraId: compraCreada.id });
          vincularCompra(compraCreada, f.id, `Vinculada a la factura #${f.id}`, ctx);
        } else if (datos.compraId != null) {
          const compra = obtenerCompra(datos.compraId);
          if (compra.facturaId != null) throw conflicto('La compra ya está asociada a otra factura');
          resolverProveedor(datos.proveedorId);
          f = repo.facturas.insertar(datos);
          vincularCompra(compra, f.id, `Vinculada a la factura #${f.id}`, ctx);
        } else {
          resolverProveedor(datos.proveedorId);
          f = repo.facturas.insertar(datos);
        }
        actualizarCostos(f, ctx);
        auditor.registrar(ctx, { accion: 'facturas.crear', entidad: { tipo: 'facturas', id: f.id }, despues: f });
        return { factura: f, compra: compraCreada };
      });
      // Java notificar (+ the nested compras.crear notification when a purchase was created).
      publicar(['facturas', ...(compra ? recursosCompra(compra.lineas) : ['compras'])]);
      return vista(obtenerFactura(factura.id));
    },

    /** @param {number} id @param {ComandoFactura} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const actual = obtenerFactura(id);
        if (actual.compraId != null) throw conflicto('No se puede modificar una factura vinculada a una compra');
        const datos = { ...datosFactura(cmd), compraId: null };
        validarTotalContraPagado(datos.total, sumaPagos(repo.pagos.porFactura(id), decimal), decimal);
        resolverProveedor(datos.proveedorId);
        const f = repo.facturas.actualizar(id, datos);
        recalcularCostos([...actual.lineas, ...f.lineas], ctx);
        auditor.registrar(ctx, { accion: 'facturas.editar', entidad: { tipo: 'facturas', id }, antes: actual, despues: f });
        return f;
      });
      publicar(['facturas']);
      return vista(guardada);
    },

    /**
     * C4 replacement of Java eliminar: unlinks its purchase, voids its payments and the
     * invoice, then recalculates the last cost of its products without it.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      transaccion(() => {
        const actual = obtenerFactura(id);
        const motivoCascada = `Anulación de la factura #${id}`;
        if (actual.compraId != null) {
          const compra = repo.compras.porId(actual.compraId);
          if (compra) vincularCompra(compra, null, motivoCascada, ctx);
        }
        for (const pago of repo.pagos.porFactura(id)) {
          const ap = anulacion(ctx, motivoCascada);
          repo.pagos.anular(pago.id, ap);
          auditor.registrar(ctx, {
            accion: 'pagos-factura.anular', entidad: { tipo: 'pagos-factura', id: pago.id }, antes: pago,
            despues: { ...pago, anuladoEn: ap.en, anuladoPor: ap.por, motivoAnulacion: ap.motivo }, motivo: ap.motivo,
          });
        }
        const a = anulacion(ctx, MOTIVO_USUARIO);
        repo.facturas.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'facturas.anular', entidad: { tipo: 'facturas', id }, antes: actual,
          despues: { ...actual, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
        recalcularCostos(actual.lineas, ctx);
      });
      publicar(['facturas']);
    },
  };

  const pagosCasos = {
    /** @param {number} facturaId */
    listarPorFactura(facturaId) {
      obtenerFactura(facturaId);
      return repo.pagos.porFactura(facturaId);
    },

    /** @param {number} facturaId @param {ComandoPago} cmd @param {ContextoAuditoria} ctx */
    crear(facturaId, cmd, ctx) {
      const creado = transaccion(() => {
        const f = obtenerFactura(facturaId);
        const datos = validarPago(cmd, f.total, sumaPagos(repo.pagos.porFactura(facturaId), decimal), decimal);
        const pago = repo.pagos.insertar({ facturaId, ...datos });
        auditor.registrar(ctx, { accion: 'pagos-factura.crear', entidad: { tipo: 'pagos-factura', id: pago.id }, despues: pago });
        return pago;
      });
      publicar(['pagos-factura', 'facturas']);
      return creado;
    },

    /**
     * C4 replacement of Java eliminar.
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
          accion: 'pagos-factura.anular', entidad: { tipo: 'pagos-factura', id }, antes: pago,
          despues: { ...pago, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(['pagos-factura', 'facturas']);
    },
  };

  return { compras: comprasCasos, facturas: facturasCasos, pagos: pagosCasos };
};

/** @typedef {ReturnType<typeof crearCasosCompras>} CasosCompras */
