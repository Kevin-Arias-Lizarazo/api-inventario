// @ts-check
// Port of Java HerramientaAplicacion, MaterialAplicacion, ConsumibleAplicacion, EppAplicacion,
// AjusteAplicacion and AlertaAplicacion.
// - The movement is the only writer of stock: stock change + movement + audit share one transaction.
// - C4: deleting a movement or an adjustment voids it and writes a compensating movement (also
//   marked voided, so listings behave like the Java physical delete while stock stays traceable).
// - Catalog deletions stay physical (Java) and are audited.
// - SSE is published after commit with the Java CambiosNotificador names.
// - File URLs are stored normalized and returned signed (C1).
// - Weighted average cost (C07): the replay starts from the opening balance (stock minus the
//   non-voided movements) valued at costo_base. It is recomputed by purchases, adjustments,
//   manual movements (created, edited or voided, pruned only for an EGRESO that is and stays
//   last), a tool total edit and the creation of a product with a cost; always inside the
//   transaction of the change and audited (`costos.recalcular`) when the stored value changes.
//   The cost snapshots of the assignments are never touched.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import {
  validarNombre, validarMovimiento, esTipoProducto, signo, tipoOpuesto, STOCK_INSUFICIENTE,
  nuevoStockEntero, ordenarPorFechaDesc,
  disponible, conDisponibilidad, validarCantidadTotal, nuevoTotalHerramienta, ocupadas, danada, perdida,
  datosNuevaHerramienta, datosHerramientaEditada, codigoHerramienta, codigoConsumible,
  datosNuevoMaterial, datosMaterialEditado, datosNuevoConsumible, datosConsumibleEditado,
  datosNuevoEpp, datosEppEditado,
  validarAjuste, normalizarLinea, etiquetaAjuste,
  bajoMinimo, ordenarAlertasReposicion, ordenarAlertasVencimiento, diasRestantes, ventanaVencimiento,
  preciosPorCompra, costoPromedioReplay, existenciasParaCosto, saldoInicial, cambiaCostoPromedio,
} from './dominio.js';

/** @typedef {import('./dominio.js').TipoProducto} TipoProducto */
/** @typedef {import('./dominio.js').Herramienta} Herramienta */
/** @typedef {import('./dominio.js').HerramientaVista} HerramientaVista */
/** @typedef {import('./dominio.js').Material} Material */
/** @typedef {import('./dominio.js').Consumible} Consumible */
/** @typedef {import('./dominio.js').Epp} Epp */
/** @typedef {import('./dominio.js').DatosMovimiento} DatosMovimiento */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').Ajuste} Ajuste */
/** @typedef {import('./dominio.js').ComandoHerramienta} ComandoHerramienta */
/** @typedef {import('./dominio.js').ComandoProducto} ComandoProducto */
/** @typedef {import('./dominio.js').ComandoAjuste} ComandoAjuste */
/** @typedef {import('./dominio.js').AlertaReposicion} AlertaReposicion */
/** @typedef {import('./dominio.js').AlertaVencimientoEpp} AlertaVencimientoEpp */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */
/**
 * @template P
 * @typedef {import('./dominio.js').Movimiento<P>} Movimiento
 */

// ---- Repository ports ----

/**
 * @template P, D
 * @typedef {{
 *   todos: () => P[],
 *   paginar: (c: ConsultaPaginada) => Pagina<P>,
 *   porId: (id: number) => P | null,
 *   existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *   existeCodigo: (codigo: string) => boolean,
 *   insertar: (d: D) => P,
 *   actualizar: (id: number, d: D) => P,
 *   eliminar: (id: number) => void,
 * }} RepoCatalogo
 */

/**
 * Reads never return voided rows.
 * @template P
 * @typedef {{
 *   porProducto: (productoId: number) => Movimiento<P>[],
 *   todos: () => Movimiento<P>[],
 *   paginar: (c: ConsultaPaginada) => Pagina<Movimiento<P>>,
 *   porId: (id: number) => Movimiento<P> | null,
 *   conEtiqueta: (productoId: number, etiqueta: string) => Movimiento<P>[],
 *   existeVigente: (productoId: number) => boolean,
 *   insertar: (productoId: number, d: DatosMovimiento, anulacion: Anulacion | null) => Movimiento<P>,
 *   actualizar: (id: number, d: DatosMovimiento) => Movimiento<P>,
 *   anular: (id: number, a: Anulacion) => void,
 *   anularPorProducto: (productoId: number, a: Anulacion) => number,
 *   paraCosto: (productoId: number) => import('./dominio.js').MovimientoCosto[],
 *   ultimoParaCosto: (productoId: number) => number | null,
 * }} RepoMovimientos
 */

/**
 * Weighted average cost rows (cents). A product without a row has no average.
 * `baseNueva` is the costo base written only when the row is created (never rewritten).
 * @typedef {{
 *   leer: (tipo: TipoProducto, productoId: number) => { promedioCentavos: number | null, baseCentavos: number | null } | null,
 *   promedios: (tipo: TipoProducto) => Map<number, number | null>,
 *   guardar: (tipo: TipoProducto, productoId: number, promedioCentavos: number | null, actualizadoEn: string, baseNueva?: number | null) => void,
 * }} RepoCostos
 */

/**
 * @typedef {{
 *   todos: () => Ajuste[],
 *   porId: (id: number) => Ajuste | null,
 *   insertar: (d: import('./dominio.js').DatosAjuste) => Ajuste,
 *   anular: (id: number, a: Anulacion) => void,
 *   tieneProducto: (tipo: TipoProducto, productoId: number) => boolean,
 * }} RepoAjustes
 */

/**
 * @typedef {{
 *   herramientas: RepoCatalogo<Herramienta, import('./dominio.js').DatosHerramienta>,
 *   materiales: RepoCatalogo<Material, import('./dominio.js').DatosMaterial>,
 *   consumibles: RepoCatalogo<Consumible, import('./dominio.js').DatosConsumible>,
 *   epp: RepoCatalogo<Epp, import('./dominio.js').DatosEpp>,
 *   movimientos: {
 *     HERRAMIENTA: RepoMovimientos<Herramienta>,
 *     MATERIAL: RepoMovimientos<Material>,
 *     CONSUMIBLE: RepoMovimientos<Consumible>,
 *     EPP: RepoMovimientos<Epp>,
 *   },
 *   ajustes: RepoAjustes,
 *   costos: RepoCostos,
 * }} RepositorioInventario
 */

// ---- Cross-module ports (tables of modules not ported yet; wired in main.js) ----

/**
 * Employee as Java's Mapeador serializes it inside an assignment.
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, documento: string | null,
 *   cargo: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 *   fechaIngreso: string | null, hojaVida: string | null, fotoUrl: string | null,
 * }} EmpleadoFila
 */

/**
 * @typedef {{
 *   id: number, lugar: string | null, fecha: string | null, devuelta: boolean | null,
 *   fechaDevolucion: string | null, cantidad: number | null,
 *   empleado: EmpleadoFila | null, herramienta: Herramienta | null,
 * }} AsignacionHerramientaFila
 */

/**
 * Java AsignacionHerramientaPersistencia. "Active" = devuelta false (and not voided).
 * @typedef {{
 *   activasPorHerramienta: () => Map<number, number>,
 *   activas: (herramientaId: number) => number,
 *   tieneActiva: (herramientaId: number) => boolean,
 *   desvincular: (herramientaId: number) => void,
 *   paginar: (c: ConsultaPaginada) => Pagina<AsignacionHerramientaFila>,
 * }} PuertoAsignacionesHerramientas
 */

/**
 * Java DevolucionPersistencia.tieneProducto (lineas_devoluciones.tipo/producto_id).
 * @typedef {{ tieneProducto: (tipo: TipoProducto, productoId: number) => boolean }} PuertoDevoluciones
 */

/**
 * @typedef {{
 *   id: number, fechaVencimiento: string | null,
 *   epp: { nombre: string | null } | null, empleado: { nombre: string | null } | null,
 * }} EntregaEppVencimiento
 */

/**
 * Java EntregaEppPersistencia.tieneEntregasConEpp / listar (only what the alerts need).
 * @typedef {{
 *   tieneEpp: (eppId: number) => boolean,
 *   conVencimiento: () => EntregaEppVencimiento[],
 * }} PuertoEntregasEpp
 */

/**
 * Purchase lines of one product in non-voided purchases (compras module), for the weighted
 * average replay: the unit price of a "Compra #id" ingreso comes from them.
 * @typedef {{
 *   lineasDeProducto: (tipo: TipoProducto, productoId: number) => import('./dominio.js').LineaCompraCosto[],
 * }} PuertoPreciosCompra
 */

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   restar: (a: string | number, b: string | number) => string,
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   redondear: (a: string | number, decimales: number) => string,
 *   comparar: (a: string | number, b: string | number) => number,
 *   aNumero: (a: string | number) => number,
 * } & import('./dominio.js').AritmeticaCosto} Aritmetica
 */

/**
 * @typedef {{
 *   repo: RepositorioInventario,
 *   asignaciones: PuertoAsignacionesHerramientas,
 *   devoluciones: PuertoDevoluciones,
 *   entregasEpp: PuertoEntregasEpp,
 *   preciosCompra: PuertoPreciosCompra,
 *   decimal: Aritmetica,
 *   reloj: { ahoraIso: () => string, hoyLocal: () => string },
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

/**
 * Per product kind: SSE/audit resource names, JSON key of the product inside a movement and
 * the Java "not found" message.
 * @param {TipoProducto} tipo
 */
const infoTipo = (tipo) => {
  switch (tipo) {
    case 'HERRAMIENTA':
      return { recurso: 'herramientas', recursoMov: 'movimientos-herramientas', clave: 'herramienta', noEncontrado: 'Herramienta no encontrada' };
    case 'MATERIAL':
      return { recurso: 'materiales', recursoMov: 'movimientos-materiales', clave: 'material', noEncontrado: 'Material no encontrado' };
    case 'CONSUMIBLE':
      return { recurso: 'consumibles', recursoMov: 'movimientos-consumibles', clave: 'consumible', noEncontrado: 'Consumible no encontrado' };
    default:
      return { recurso: 'epp', recursoMov: 'movimientos-epp', clave: 'epp', noEncontrado: 'EPP no encontrado' };
  }
};

/** @param {Puertos} p */
export const crearCasosInventario = (p) => {
  const { repo, asignaciones, devoluciones, entregasEpp, preciosCompra, decimal, reloj, firmador, transaccion, auditor, notificador } = p;

  /** @param {...string} recursos */
  const publicar = (...recursos) => {
    for (const r of new Set(recursos)) notificador.publicar(r);
  };

  /**
   * @param {ContextoAuditoria} ctx
   * @param {string | null} motivo
   * @returns {Anulacion}
   */
  const anulacion = (ctx, motivo) => ({
    en: reloj.ahoraIso(),
    por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
    motivo,
  });

  // ---- Serialized views (C1: signed URLs) ----

  /**
   * @param {Herramienta} h
   * @param {number | null} asignada null when Java does not compute availability
   * @returns {HerramientaVista}
   */
  const vistaHerramienta = (h, asignada) => {
    const base = asignada == null ? { ...h, cantidadAsignada: null, cantidadDisponible: null } : conDisponibilidad(h, asignada);
    return { ...base, fotoUrl: firmador.firmar(h.fotoUrl) };
  };

  /**
   * @template {{ fotoUrl: string | null }} P
   * @param {P} x
   * @returns {P}
   */
  const vistaProducto = (x) => ({ ...x, fotoUrl: firmador.firmar(x.fotoUrl) });

  /**
   * @param {TipoProducto} tipo
   * @param {Movimiento<any>} m
   */
  const vistaMovimiento = (tipo, m) => {
    const producto = m.producto == null ? null : tipo === 'HERRAMIENTA' ? vistaHerramienta(m.producto, null) : vistaProducto(m.producto);
    return { id: m.id, tipo: m.tipo, cantidad: m.cantidad, fecha: m.fecha, observacion: m.observacion, [infoTipo(tipo).clave]: producto };
  };

  // ---- Product lookups (Java persistencia.obtener) ----

  /** @param {number} id */
  const obtenerHerramienta = (id) => repo.herramientas.porId(id) ?? (() => { throw noEncontrado('Herramienta no encontrada'); })();
  /** @param {number} id */
  const obtenerMaterial = (id) => repo.materiales.porId(id) ?? (() => { throw noEncontrado('Material no encontrado'); })();
  /** @param {number} id */
  const obtenerConsumible = (id) => repo.consumibles.porId(id) ?? (() => { throw noEncontrado('Consumible no encontrado'); })();
  /** @param {number} id */
  const obtenerEpp = (id) => repo.epp.porId(id) ?? (() => { throw noEncontrado('EPP no encontrado'); })();

  /**
   * @param {TipoProducto} tipo
   * @returns {RepoCatalogo<any, any>}
   */
  const catalogoDe = (tipo) =>
    (tipo === 'HERRAMIENTA' ? repo.herramientas : tipo === 'MATERIAL' ? repo.materiales : tipo === 'CONSUMIBLE' ? repo.consumibles : repo.epp);

  /**
   * @param {TipoProducto} tipo
   * @param {number} id
   */
  const obtenerProducto = (tipo, id) => {
    switch (tipo) {
      case 'HERRAMIENTA': return obtenerHerramienta(id);
      case 'MATERIAL': return obtenerMaterial(id);
      case 'CONSUMIBLE': return obtenerConsumible(id);
      default: return obtenerEpp(id);
    }
  };

  // ---- Stock (only called from movement operations) ----

  /**
   * Applies a signed quantity to the product's stock (tools: cantidadTotal), with the Java checks.
   * @param {TipoProducto} tipo
   * @param {number} productoId
   * @param {string} delta exact signed quantity
   */
  const aplicarDelta = (tipo, productoId, delta) => {
    switch (tipo) {
      case 'HERRAMIENTA': {
        const { id, ...h } = obtenerHerramienta(productoId);
        const cantidadTotal = nuevoTotalHerramienta({ id, ...h }, asignaciones.activas(id), decimal.aNumero(delta));
        repo.herramientas.actualizar(id, { ...h, cantidadTotal });
        return;
      }
      case 'MATERIAL': {
        const { id, ...m } = obtenerMaterial(productoId);
        repo.materiales.actualizar(id, { ...m, stock: nuevoStockEntero(m.stock, decimal.aNumero(delta)) });
        return;
      }
      case 'EPP': {
        const { id, ...e } = obtenerEpp(productoId);
        repo.epp.actualizar(id, { ...e, stock: nuevoStockEntero(e.stock, decimal.aNumero(delta)) });
        return;
      }
      default: {
        const { id, ...c } = obtenerConsumible(productoId);
        const nuevo = decimal.sumar(c.stock ?? 0, delta);
        if (decimal.comparar(nuevo, 0) < 0) throw invalido(STOCK_INSUFICIENTE);
        repo.consumibles.actualizar(id, { ...c, stock: decimal.aNumero(nuevo) });
      }
    }
  };

  /**
   * @param {string | null} tipoMov
   * @param {number | null} cantidad
   */
  const conSigno = (tipoMov, cantidad) => decimal.multiplicar(cantidad ?? 0, signo(tipoMov));

  /**
   * @param {TipoProducto} tipo
   * @param {DatosMovimiento} d
   */
  const validarDatos = (tipo, d) =>
    validarMovimiento(d, tipo === 'CONSUMIBLE' ? (n) => decimal.comparar(decimal.redondear(n, 1), n) === 0 : null);

  // ---- Movement operations inside the caller's transaction (also used by adjustments) ----

  /**
   * Java registrarMovimiento: validate -> product exists -> stock check -> stock + movement.
   * @param {TipoProducto} tipo
   * @param {number} productoId
   * @param {DatosMovimiento} d
   * @param {ContextoAuditoria} ctx
   */
  const registrarMovimientoEnTx = (tipo, productoId, d, ctx) => {
    validarDatos(tipo, d);
    aplicarDelta(tipo, productoId, conSigno(d.tipo, d.cantidad));
    const m = repo.movimientos[tipo].insertar(productoId, d, null);
    const { recursoMov } = infoTipo(tipo);
    auditor.registrar(ctx, { accion: `${recursoMov}.crear`, entidad: { tipo: recursoMov, id: m.id }, despues: m });
    return m;
  };

  /**
   * Java actualizarMovimiento: the stock moves by the difference between the new and old signed quantity.
   * @param {TipoProducto} tipo
   * @param {number} id
   * @param {DatosMovimiento} d
   * @param {ContextoAuditoria} ctx
   */
  const actualizarMovimientoEnTx = (tipo, id, d, ctx) => {
    validarDatos(tipo, d);
    const antes = repo.movimientos[tipo].porId(id);
    if (!antes) throw noEncontrado('Movimiento no encontrado');
    const { recursoMov, noEncontrado: mensaje } = infoTipo(tipo);
    if (antes.productoId == null) throw noEncontrado(mensaje);
    aplicarDelta(tipo, antes.productoId, decimal.restar(conSigno(d.tipo, d.cantidad), conSigno(antes.tipo, antes.cantidad)));
    const m = repo.movimientos[tipo].actualizar(id, d);
    auditor.registrar(ctx, { accion: `${recursoMov}.editar`, entidad: { tipo: recursoMov, id }, antes, despues: m });
    return m;
  };

  /**
   * C4 replacement of Java eliminarMovimiento: same stock check, then a compensating movement
   * (opposite type, same quantity) writes the stock and both rows end up voided.
   * @param {TipoProducto} tipo
   * @param {number} id
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   */
  const anularMovimientoEnTx = (tipo, id, motivo, ctx) => {
    const repoMov = repo.movimientos[tipo];
    const antes = repoMov.porId(id);
    if (!antes) throw noEncontrado('Movimiento no encontrado');
    const a = anulacion(ctx, motivo);
    /** @type {number | null} */
    let compensatorio = null;
    if (antes.productoId != null && antes.producto != null) {
      aplicarDelta(tipo, antes.productoId, decimal.multiplicar(conSigno(antes.tipo, antes.cantidad), -1));
      compensatorio = repoMov.insertar(
        antes.productoId,
        { tipo: tipoOpuesto(antes.tipo), cantidad: antes.cantidad, fecha: reloj.hoyLocal(), observacion: `Anulación del movimiento #${id}` },
        { ...a, motivo: `Compensa el movimiento #${id}` },
      ).id;
    }
    repoMov.anular(id, a);
    const { recursoMov } = infoTipo(tipo);
    auditor.registrar(ctx, {
      accion: `${recursoMov}.anular`,
      entidad: { tipo: recursoMov, id },
      antes,
      despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo, movimientoCompensatorioId: compensatorio },
      motivo,
    });
  };

  /**
   * Voids every non-voided movement carrying `etiqueta` (adjustments today; purchases,
   * returns and assignments once ported).
   * @param {TipoProducto} tipo
   * @param {number} productoId
   * @param {string} etiqueta
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   * @returns {number} movements voided (0 when none carried the label, e.g. legacy rows)
   */
  const anularConEtiquetaEnTx = (tipo, productoId, etiqueta, motivo, ctx) => {
    const lista = repo.movimientos[tipo].conEtiqueta(productoId, etiqueta);
    for (const m of lista) anularMovimientoEnTx(tipo, m.id, motivo, ctx);
    return lista.length;
  };

  /**
   * Java ProductoCostoPersistenciaJpa.actualizarUltimoCosto (used by purchases): sets the
   * product's last cost (null clears it); throws the Java 404 when the product does not exist.
   * Audited as an edit of the product; a no-op when the cost does not change.
   * @param {TipoProducto} tipo
   * @param {number} productoId
   * @param {number | null} costo last cost in integer cents
   * @param {ContextoAuditoria} ctx
   */
  const actualizarUltimoCostoEnTx = (tipo, productoId, costo, ctx) => {
    const antes = obtenerProducto(tipo, productoId);
    if (antes.ultimoCosto === costo) return;
    const { id, ...datos } = antes;
    const despues = catalogoDe(tipo).actualizar(id, { ...datos, ultimoCosto: costo });
    const { recurso } = infoTipo(tipo);
    auditor.registrar(ctx, {
      accion: `${recurso}.editar`, entidad: { tipo: recurso, id }, antes, despues, motivo: 'Último costo actualizado por compras',
    });
  };

  // ---- Weighted average cost ----

  /**
   * Current weighted average in cents (null when the product has no cost row yet).
   * @param {TipoProducto} tipo
   * @param {number} productoId
   */
  const costoPromedioCentavos = (tipo, productoId) => repo.costos.leer(tipo, productoId)?.promedioCentavos ?? null;

  /**
   * Recomputes the weighted average by replaying the product's non-voided movements from its
   * opening balance (see saldoInicial and costoPromedioReplay) and stores it, inside the caller's
   * transaction. Audited as `costos.recalcular` only when the stored value changes. A product
   * that no longer exists is skipped. Assignment cost snapshots are never touched.
   *
   * Opening balance value (costo base): the row's costo_base. A product without a cost row
   * (created before costo_base was filled on creation and never recalculated since) still holds
   * its creation cost in ultimoCosto, because purchases recompute the average BEFORE they
   * overwrite the last cost: that value becomes the base and is frozen when the row is created.
   * Rows that exist with a null base (0008 seed of a product without cost, or rows created
   * lazily before this rule) keep no base: their opening units adopt the first purchase price.
   * @param {TipoProducto} tipo
   * @param {number} productoId
   * @param {ContextoAuditoria} ctx
   * @returns {number | null} the stored average in cents
   */
  const recalcularCostoPromedioEnTx = (tipo, productoId, ctx) => {
    const producto = catalogoDe(tipo).porId(productoId);
    if (producto == null) return null;
    const actual = repo.costos.leer(tipo, productoId);
    const base = actual == null ? producto.ultimoCosto ?? null : actual.baseCentavos;
    const movimientos = repo.movimientos[tipo].paraCosto(productoId);
    const precios = preciosPorCompra(preciosCompra.lineasDeProducto(tipo, productoId), decimal);
    const nuevo = costoPromedioReplay(
      base,
      movimientos,
      (compraId) => precios.get(compraId) ?? null,
      decimal,
      saldoInicial(existenciasParaCosto(tipo, producto), movimientos, decimal),
    );
    // A missing row reads as null: nothing to write when the value stays the same. A base taken
    // from ultimoCosto always yields a non-null average, so it is never lost by this shortcut.
    const antes = actual?.promedioCentavos ?? null;
    if (antes === nuevo) return nuevo;
    const fijaBase = actual == null && base != null;
    repo.costos.guardar(tipo, productoId, nuevo, reloj.ahoraIso(), actual == null ? base : null);
    const { recurso } = infoTipo(tipo);
    auditor.registrar(ctx, {
      accion: 'costos.recalcular',
      entidad: { tipo: recurso, id: productoId },
      antes: fijaBase ? { costoPromedioCentavos: antes, costoBaseCentavos: null } : { costoPromedioCentavos: antes },
      despues: fijaBase ? { costoPromedioCentavos: nuevo, costoBaseCentavos: base } : { costoPromedioCentavos: nuevo },
    });
    return nuevo;
  };

  /**
   * A product created with a cost gets its cost row right away: costo base = ultimoCosto (the
   * value of its initial stock) and the average starts there. Without a cost there is nothing
   * to store yet.
   * @param {TipoProducto} tipo
   * @param {{ id: number, ultimoCosto: number | null }} producto
   * @param {ContextoAuditoria} ctx
   */
  const iniciarCostoEnTx = (tipo, producto, ctx) => {
    if (producto.ultimoCosto != null) recalcularCostoPromedioEnTx(tipo, producto.id, ctx);
  };

  /**
   * Position of a movement in the replay order (fecha, id), for the pruning rule.
   * @param {TipoProducto} tipo
   * @param {Movimiento<any>} m
   * @returns {import('./dominio.js').PosicionCosto}
   */
  const posicionCosto = (tipo, m) => ({
    tipo: m.tipo,
    ultimo: m.productoId != null && repo.movimientos[tipo].ultimoParaCosto(m.productoId) === m.id,
  });

  /**
   * Average of each product of a kind, for the listings (cents; missing row = null).
   * @param {TipoProducto} tipo
   */
  const promediosDe = (tipo) => repo.costos.promedios(tipo);

  /**
   * @template {{ id: number }} P
   * @param {P} x
   * @param {number | null} costo
   */
  const conCosto = (x, costo) => ({ ...x, costoPromedioCentavos: costo });

  /**
   * Signed view + average of each product of a listing (one query for the averages).
   * @template {{ id: number, fotoUrl: string | null }} P
   * @param {TipoProducto} tipo
   * @param {P[]} lista
   */
  const listarConCosto = (tipo, lista) => {
    const costos = promediosDe(tipo);
    return lista.map((x) => conCosto(vistaProducto(x), costos.get(x.id) ?? null));
  };

  // ---- Movement use cases per product kind ----

  /** @param {TipoProducto} tipo */
  const casosMovimientos = (tipo) => {
    const { recurso, recursoMov } = infoTipo(tipo);
    const repoMov = repo.movimientos[tipo];
    /** @param {Movimiento<any>} m */
    const vista = (m) => vistaMovimiento(tipo, m);
    return {
      /** @param {number} productoId */
      listarDeProducto(productoId) {
        obtenerProducto(tipo, productoId);
        return repoMov.porProducto(productoId).map(vista);
      },

      /** @param {number} productoId @param {ConsultaPaginada} c */
      paginarDeProducto(productoId, c) {
        obtenerProducto(tipo, productoId);
        const pagina = repoMov.paginar({ ...c, filtros: { ...c.filtros, recursoId: String(productoId) } });
        return { ...pagina, contenido: pagina.contenido.map(vista) };
      },

      listarTodos: () => ordenarPorFechaDesc(/** @type {Movimiento<any>[]} */ (repoMov.todos())).map(vista),

      /** @param {ConsultaPaginada} c */
      paginarTodos(c) {
        const pagina = repoMov.paginar(c);
        return { ...pagina, contenido: pagina.contenido.map(vista) };
      },

      /**
       * Manual movement: stock + movement + weighted average (C07) in one transaction.
       * @param {number} productoId @param {DatosMovimiento} d @param {ContextoAuditoria} ctx
       */
      registrar(productoId, d, ctx) {
        const m = transaccion(() => {
          const creado = registrarMovimientoEnTx(tipo, productoId, d, ctx);
          if (cambiaCostoPromedio(null, posicionCosto(tipo, creado))) recalcularCostoPromedioEnTx(tipo, productoId, ctx);
          return creado;
        });
        publicar(recurso, recursoMov);
        return vista(m);
      },

      /**
       * The position before the edit is read first: editing a movement that was not the last
       * one (or moving it back in time) changes the replay.
       * @param {number} id @param {DatosMovimiento} d @param {ContextoAuditoria} ctx
       */
      actualizar(id, d, ctx) {
        const m = transaccion(() => {
          const previo = repoMov.porId(id);
          const antes = previo == null ? null : posicionCosto(tipo, previo);
          const editado = actualizarMovimientoEnTx(tipo, id, d, ctx);
          if (editado.productoId != null && cambiaCostoPromedio(antes, posicionCosto(tipo, editado))) {
            recalcularCostoPromedioEnTx(tipo, editado.productoId, ctx);
          }
          return editado;
        });
        publicar(recurso, recursoMov);
        return vista(m);
      },

      /** @param {number} id @param {ContextoAuditoria} ctx */
      anular(id, ctx) {
        transaccion(() => {
          const previo = repoMov.porId(id);
          const antes = previo == null ? null : posicionCosto(tipo, previo);
          anularMovimientoEnTx(tipo, id, 'Anulado por el usuario', ctx);
          if (previo?.productoId != null && cambiaCostoPromedio(antes, null)) recalcularCostoPromedioEnTx(tipo, previo.productoId, ctx);
        });
        publicar(recurso, recursoMov);
      },
    };
  };

  // ---- Catalog guards shared by materials, consumables and PPE ----

  /**
   * @param {TipoProducto} tipo
   * @param {number} id
   * @param {{ entregas?: string, movimientos: string, ajustes: string, devoluciones: string }} mensajes
   */
  const verificarEliminable = (tipo, id, mensajes) => {
    if (mensajes.entregas && entregasEpp.tieneEpp(id)) throw conflicto(mensajes.entregas);
    if (repo.movimientos[tipo].existeVigente(id)) throw conflicto(mensajes.movimientos);
    if (repo.ajustes.tieneProducto(tipo, id)) throw conflicto(mensajes.ajustes);
    if (devoluciones.tieneProducto(tipo, id)) throw conflicto(mensajes.devoluciones);
  };

  /**
   * Java: validarNombre, then unique (case-insensitive) name.
   * @param {RepoCatalogo<any, any>} r
   * @param {string | null | undefined} nombre
   * @param {number | null} excluirId
   * @param {string} mensaje
   */
  const validarNombreUnico = (r, nombre, excluirId, mensaje) => {
    const n = validarNombre(nombre);
    if (r.existeNombre(n, excluirId)) throw invalido(mensaje);
  };

  // ---- Tools ----

  const herramientas = {
    listar() {
      const asignadas = asignaciones.activasPorHerramienta();
      const costos = promediosDe('HERRAMIENTA');
      return repo.herramientas.todos().map((h) => conCosto(vistaHerramienta(h, asignadas.get(h.id) ?? 0), costos.get(h.id) ?? null));
    },

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.herramientas.paginar(c);
      const asignadas = asignaciones.activasPorHerramienta();
      const costos = promediosDe('HERRAMIENTA');
      return {
        ...pagina,
        contenido: pagina.contenido.map((h) => conCosto(vistaHerramienta(h, asignadas.get(h.id) ?? 0), costos.get(h.id) ?? null)),
      };
    },

    /** @param {number} id */
    obtener(id) {
      const h = obtenerHerramienta(id);
      return conCosto(vistaHerramienta(h, asignaciones.activas(id)), costoPromedioCentavos('HERRAMIENTA', id));
    },

    /** @param {ComandoHerramienta} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        validarNombreUnico(repo.herramientas, cmd.nombre, null, 'Ya existe una herramienta con ese nombre');
        validarCantidadTotal(cmd.cantidadTotal);
        const datos = datosNuevaHerramienta(cmd, firmador.normalizar(cmd.fotoUrl));
        const insertada = repo.herramientas.insertar(datos);
        const h = repo.herramientas.actualizar(insertada.id, { ...datos, codigo: codigoHerramienta(insertada.id) });
        auditor.registrar(ctx, { accion: 'herramientas.crear', entidad: { tipo: 'herramientas', id: h.id }, despues: h });
        iniciarCostoEnTx('HERRAMIENTA', h, ctx);
        return h;
      });
      publicar('herramientas');
      return vistaHerramienta(creada, null);
    },

    /**
     * Java crearConCodigo (express scan creation): keeps the scanned code. For the escaneos module.
     * @param {ComandoHerramienta} cmd
     * @param {ContextoAuditoria} ctx
     */
    crearConCodigo(cmd, ctx) {
      const creada = transaccion(() => {
        validarNombreUnico(repo.herramientas, cmd.nombre, null, 'Ya existe una herramienta con ese nombre');
        if (cmd.codigo == null || cmd.codigo.trim() === '') throw invalido('El código es obligatorio para creación express');
        if (repo.herramientas.existeCodigo(cmd.codigo)) throw conflicto(`Ya existe un ítem con el código ${cmd.codigo}`);
        validarCantidadTotal(cmd.cantidadTotal);
        const h = repo.herramientas.insertar(datosNuevaHerramienta(cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'herramientas.crear', entidad: { tipo: 'herramientas', id: h.id }, despues: h });
        iniciarCostoEnTx('HERRAMIENTA', h, ctx);
        return h;
      });
      publicar('herramientas');
      return vistaHerramienta(creada, null);
    },

    /** @param {number} id @param {ComandoHerramienta} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = obtenerHerramienta(id);
        validarNombreUnico(repo.herramientas, cmd.nombre, id, 'Ya existe una herramienta con ese nombre');
        const cantidadTotal = validarCantidadTotal(cmd.cantidadTotal);
        const enUso = ocupadas(antes, asignaciones.activas(id));
        if (cantidadTotal < enUso) throw invalido(`La cantidad total no puede ser menor a las unidades en uso (${enUso})`);
        const h = repo.herramientas.actualizar(id, datosHerramientaEditada(antes, cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'herramientas.editar', entidad: { tipo: 'herramientas', id }, antes, despues: h });
        // The total is edited without a movement: it changes the opening balance of the replay.
        if (h.cantidadTotal !== antes.cantidadTotal) recalcularCostoPromedioEnTx('HERRAMIENTA', id, ctx);
        return h;
      });
      publicar('herramientas');
      return vistaHerramienta(guardada, null);
    },

    /**
     * Damaged/repaired/discarded/lost counters (Java registrarDanada, reparar, desecharDanada, registrarPerdida).
     * @param {number} id
     * @param {'danada' | 'reparar' | 'desechar-danada' | 'perdida'} operacion
     * @param {ContextoAuditoria} ctx
     */
    cambiarEstado(id, operacion, ctx) {
      const guardada = transaccion(() => {
        const antes = obtenerHerramienta(id);
        const { id: _id, ...d } = antes;
        let datos;
        switch (operacion) {
          case 'danada':
            if (disponible(antes, asignaciones.activas(id)) <= 0) throw invalido('No hay unidades disponibles para marcar como dañada');
            datos = { ...d, cantidadDanada: danada(antes) + 1 };
            break;
          case 'reparar':
            if (danada(antes) <= 0) throw invalido('No hay unidades dañadas para reparar');
            datos = { ...d, cantidadDanada: danada(antes) - 1 };
            break;
          case 'desechar-danada':
            if (danada(antes) <= 0) throw invalido('No hay unidades dañadas para desechar');
            datos = { ...d, cantidadDanada: danada(antes) - 1, cantidadPerdida: perdida(antes) + 1 };
            break;
          default:
            if (disponible(antes, asignaciones.activas(id)) <= 0) throw invalido('No hay unidades disponibles para marcar como pérdida');
            datos = { ...d, cantidadPerdida: perdida(antes) + 1 };
        }
        const h = repo.herramientas.actualizar(id, datos);
        auditor.registrar(ctx, { accion: `herramientas.${operacion}`, entidad: { tipo: 'herramientas', id }, antes, despues: h });
        return h;
      });
      publicar('herramientas');
      return vistaHerramienta(guardada, null);
    },

    /**
     * Java eliminar: unlinks assignments and drops the tool's movements. C4: the movements are
     * voided (no compensation: the tool itself disappears).
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = obtenerHerramienta(id);
        if (asignaciones.tieneActiva(id)) throw conflicto('No se puede eliminar: la herramienta está asignada y no ha sido devuelta');
        if (repo.ajustes.tieneProducto('HERRAMIENTA', id)) throw conflicto('No se puede eliminar: la herramienta tiene ajustes asociados');
        if (devoluciones.tieneProducto('HERRAMIENTA', id)) throw conflicto('No se puede eliminar: la herramienta tiene devoluciones asociadas');
        asignaciones.desvincular(id);
        const anulados = repo.movimientos.HERRAMIENTA.anularPorProducto(id, anulacion(ctx, `Herramienta #${id} eliminada`));
        repo.herramientas.eliminar(id);
        auditor.registrar(ctx, {
          accion: 'herramientas.eliminar',
          entidad: { tipo: 'herramientas', id },
          antes,
          motivo: anulados > 0 ? `Movimientos anulados: ${anulados}` : null,
        });
      });
      publicar('herramientas', 'asignaciones-herramientas', 'movimientos-herramientas');
    },

    /**
     * Java listarAsignacionesPagina: tool must exist; herramientaId filter forced.
     * @param {number} id
     * @param {ConsultaPaginada} c
     */
    asignaciones(id, c) {
      obtenerHerramienta(id);
      const pagina = asignaciones.paginar({ ...c, filtros: { ...c.filtros, herramientaId: String(id) } });
      return {
        ...pagina,
        contenido: pagina.contenido.map((a) => ({
          ...a,
          empleado: a.empleado ? { ...a.empleado, fotoUrl: firmador.firmar(a.empleado.fotoUrl), contratado: null } : null,
          herramienta: a.herramienta ? vistaHerramienta(a.herramienta, null) : null,
        })),
      };
    },
  };

  // ---- Materials ----

  const materiales = {
    listar: () => listarConCosto('MATERIAL', repo.materiales.todos()),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.materiales.paginar(c);
      return { ...pagina, contenido: listarConCosto('MATERIAL', pagina.contenido) };
    },

    /** @param {number} id */
    obtener: (id) => conCosto(vistaProducto(obtenerMaterial(id)), costoPromedioCentavos('MATERIAL', id)),

    /** @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        validarNombreUnico(repo.materiales, cmd.nombre, null, 'Ya existe un material con ese nombre');
        const m = repo.materiales.insertar(datosNuevoMaterial(cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'materiales.crear', entidad: { tipo: 'materiales', id: m.id }, despues: m });
        iniciarCostoEnTx('MATERIAL', m, ctx);
        return m;
      });
      publicar('materiales');
      return vistaProducto(creado);
    },

    /** @param {number} id @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = obtenerMaterial(id);
        validarNombreUnico(repo.materiales, cmd.nombre, id, 'Ya existe un material con ese nombre');
        const m = repo.materiales.actualizar(id, datosMaterialEditado(antes, cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'materiales.editar', entidad: { tipo: 'materiales', id }, antes, despues: m });
        return m;
      });
      publicar('materiales');
      return vistaProducto(guardado);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = obtenerMaterial(id);
        verificarEliminable('MATERIAL', id, {
          movimientos: 'No se puede eliminar: el material tiene movimientos asociados',
          ajustes: 'No se puede eliminar: el material tiene ajustes asociados',
          devoluciones: 'No se puede eliminar: el material tiene devoluciones asociadas',
        });
        repo.materiales.eliminar(id);
        auditor.registrar(ctx, { accion: 'materiales.eliminar', entidad: { tipo: 'materiales', id }, antes });
      });
      publicar('materiales');
    },
  };

  // ---- Consumables ----

  const consumibles = {
    listar: () => listarConCosto('CONSUMIBLE', repo.consumibles.todos()),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.consumibles.paginar(c);
      return { ...pagina, contenido: listarConCosto('CONSUMIBLE', pagina.contenido) };
    },

    /** @param {number} id */
    obtener: (id) => conCosto(vistaProducto(obtenerConsumible(id)), costoPromedioCentavos('CONSUMIBLE', id)),

    /** @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        validarNombreUnico(repo.consumibles, cmd.nombre, null, 'Ya existe un consumible con ese nombre');
        const datos = datosNuevoConsumible(cmd, firmador.normalizar(cmd.fotoUrl));
        const insertado = repo.consumibles.insertar(datos);
        const c = repo.consumibles.actualizar(insertado.id, { ...datos, codigo: codigoConsumible(insertado.id) });
        auditor.registrar(ctx, { accion: 'consumibles.crear', entidad: { tipo: 'consumibles', id: c.id }, despues: c });
        iniciarCostoEnTx('CONSUMIBLE', c, ctx);
        return c;
      });
      publicar('consumibles');
      return vistaProducto(creado);
    },

    /**
     * Java crearConCodigo (express scan creation). For the escaneos module.
     * @param {ComandoProducto} cmd
     * @param {ContextoAuditoria} ctx
     */
    crearConCodigo(cmd, ctx) {
      const creado = transaccion(() => {
        validarNombreUnico(repo.consumibles, cmd.nombre, null, 'Ya existe un consumible con ese nombre');
        if (cmd.codigo == null || cmd.codigo.trim() === '') throw invalido('El código es obligatorio para creación express');
        if (repo.consumibles.existeCodigo(cmd.codigo)) throw conflicto(`Ya existe un ítem con el código ${cmd.codigo}`);
        const c = repo.consumibles.insertar(datosNuevoConsumible(cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'consumibles.crear', entidad: { tipo: 'consumibles', id: c.id }, despues: c });
        iniciarCostoEnTx('CONSUMIBLE', c, ctx);
        return c;
      });
      publicar('consumibles');
      return vistaProducto(creado);
    },

    /** @param {number} id @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = obtenerConsumible(id);
        validarNombreUnico(repo.consumibles, cmd.nombre, id, 'Ya existe un consumible con ese nombre');
        const c = repo.consumibles.actualizar(id, datosConsumibleEditado(antes, cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'consumibles.editar', entidad: { tipo: 'consumibles', id }, antes, despues: c });
        return c;
      });
      publicar('consumibles');
      return vistaProducto(guardado);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = obtenerConsumible(id);
        verificarEliminable('CONSUMIBLE', id, {
          movimientos: 'No se puede eliminar: el consumible tiene movimientos asociados',
          ajustes: 'No se puede eliminar: el consumible tiene ajustes asociados',
          devoluciones: 'No se puede eliminar: el consumible tiene devoluciones asociadas',
        });
        repo.consumibles.eliminar(id);
        auditor.registrar(ctx, { accion: 'consumibles.eliminar', entidad: { tipo: 'consumibles', id }, antes });
      });
      publicar('consumibles');
    },
  };

  // ---- PPE ----

  const epp = {
    listar: () => listarConCosto('EPP', repo.epp.todos()),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.epp.paginar(c);
      return { ...pagina, contenido: listarConCosto('EPP', pagina.contenido) };
    },

    /** @param {number} id */
    obtener: (id) => conCosto(vistaProducto(obtenerEpp(id)), costoPromedioCentavos('EPP', id)),

    /** @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        validarNombreUnico(repo.epp, cmd.nombre, null, 'Ya existe un EPP con ese nombre');
        const e = repo.epp.insertar(datosNuevoEpp(cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'epp.crear', entidad: { tipo: 'epp', id: e.id }, despues: e });
        iniciarCostoEnTx('EPP', e, ctx);
        return e;
      });
      publicar('epp');
      return vistaProducto(creado);
    },

    /** @param {number} id @param {ComandoProducto} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = obtenerEpp(id);
        validarNombreUnico(repo.epp, cmd.nombre, id, 'Ya existe un EPP con ese nombre');
        const e = repo.epp.actualizar(id, datosEppEditado(antes, cmd, firmador.normalizar(cmd.fotoUrl)));
        auditor.registrar(ctx, { accion: 'epp.editar', entidad: { tipo: 'epp', id }, antes, despues: e });
        return e;
      });
      publicar('epp');
      return vistaProducto(guardado);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = obtenerEpp(id);
        verificarEliminable('EPP', id, {
          entregas: 'No se puede eliminar: el EPP tiene entregas asociadas',
          movimientos: 'No se puede eliminar: el EPP tiene movimientos asociados',
          ajustes: 'No se puede eliminar: el EPP tiene ajustes asociados',
          devoluciones: 'No se puede eliminar: el EPP tiene devoluciones asociadas',
        });
        repo.epp.eliminar(id);
        auditor.registrar(ctx, { accion: 'epp.eliminar', entidad: { tipo: 'epp', id }, antes });
      });
      publicar('epp');
    },
  };

  // ---- Adjustments ----

  /**
   * Java AjusteAplicacion.disponible: tools use available units; consumables truncate (intValue).
   * @param {TipoProducto} tipo
   * @param {number} id
   */
  const disponibleActual = (tipo, id) => {
    switch (tipo) {
      case 'HERRAMIENTA': return disponible(obtenerHerramienta(id), asignaciones.activas(id));
      case 'MATERIAL': return obtenerMaterial(id).stock ?? 0;
      case 'CONSUMIBLE': return Math.trunc(obtenerConsumible(id).stock ?? 0);
      default: return obtenerEpp(id).stock ?? 0;
    }
  };

  /**
   * SSE resources touched by an adjustment (Java notificar + the nested registrarMovimiento calls).
   * @param {Ajuste} a
   */
  const recursosAjuste = (a) => {
    const recursos = ['ajustes'];
    for (const l of a.lineas) {
      if (!esTipoProducto(l.tipoProducto)) continue;
      const { recurso, recursoMov } = infoTipo(l.tipoProducto);
      recursos.push(recurso, recursoMov);
    }
    return recursos;
  };

  /**
   * A (possibly backdated) adjustment changes the stock the later purchases average against.
   * @param {Ajuste} a
   * @param {ContextoAuditoria} ctx
   */
  const recalcularCostosAjuste = (a, ctx) => {
    const vistos = new Set();
    for (const l of a.lineas) {
      if (!esTipoProducto(l.tipoProducto) || l.productoId == null) continue;
      const k = `${l.tipoProducto}:${l.productoId}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      recalcularCostoPromedioEnTx(l.tipoProducto, l.productoId, ctx);
    }
  };

  const ajustesCasos = {
    listar: () => repo.ajustes.todos(),

    /** @param {ComandoAjuste} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const datos = validarAjuste(cmd);
      const creado = transaccion(() => {
        // Java validarProductos: every product must exist before anything else.
        for (const l of datos.lineas) obtenerProducto(/** @type {TipoProducto} */ (l.tipoProducto), /** @type {number} */ (l.productoId));
        // Java normalizarCantidadesDisponibles: computed on the stock before any movement.
        const lineas = datos.lineas.map((l) =>
          normalizarLinea(l, disponibleActual(/** @type {TipoProducto} */ (l.tipoProducto), /** @type {number} */ (l.productoId))));
        const ajuste = repo.ajustes.insertar({ ...datos, lineas });
        const etiqueta = etiquetaAjuste(ajuste.id);
        for (const l of ajuste.lineas) {
          registrarMovimientoEnTx(/** @type {TipoProducto} */ (l.tipoProducto), /** @type {number} */ (l.productoId), {
            tipo: l.tipoMovimiento, cantidad: l.cantidad, fecha: ajuste.fecha, observacion: etiqueta,
          }, ctx);
        }
        recalcularCostosAjuste(ajuste, ctx);
        auditor.registrar(ctx, { accion: 'ajustes.crear', entidad: { tipo: 'ajustes', id: ajuste.id }, despues: ajuste });
        return ajuste;
      });
      publicar(...recursosAjuste(creado));
      return creado;
    },

    /**
     * C4 replacement of Java eliminar: the adjustment's movements are voided with compensation
     * (same stock checks as the Java revert) and the adjustment is voided.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      const anulado = transaccion(() => {
        const antes = repo.ajustes.porId(id);
        if (!antes) throw noEncontrado('Ajuste no encontrado');
        const etiqueta = etiquetaAjuste(id);
        const motivo = `Anulación del ajuste #${id}`;
        for (const l of antes.lineas) {
          if (!esTipoProducto(l.tipoProducto) || l.productoId == null) continue;
          anularConEtiquetaEnTx(l.tipoProducto, l.productoId, etiqueta, motivo, ctx);
        }
        recalcularCostosAjuste(antes, ctx);
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.ajustes.anular(id, a);
        auditor.registrar(ctx, {
          accion: 'ajustes.anular',
          entidad: { tipo: 'ajustes', id },
          antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo },
          motivo: a.motivo,
        });
        return antes;
      });
      publicar(...recursosAjuste(anulado));
    },
  };

  // ---- Alerts ----

  const alertas = {
    /** Java AlertaAplicacion.listarReposicion */
    reposicion() {
      /** @type {AlertaReposicion[]} */
      const lista = [];
      for (const m of repo.materiales.todos()) {
        const stock = m.stock ?? 0;
        if (bajoMinimo(stock, m.stockMinimo)) {
          lista.push({ tipo: 'MATERIAL', productoId: m.id, nombre: m.nombre, marca: m.marca, stock, stockMinimo: m.stockMinimo });
        }
      }
      for (const c of repo.consumibles.todos()) {
        const stock = c.stock ?? 0;
        if (bajoMinimo(stock, c.stockMinimo)) {
          lista.push({ tipo: 'CONSUMIBLE', productoId: c.id, nombre: c.nombre, marca: c.marca, stock, stockMinimo: c.stockMinimo });
        }
      }
      for (const e of repo.epp.todos()) {
        const stock = e.stock ?? 0;
        if (bajoMinimo(stock, e.stockMinimo)) {
          lista.push({ tipo: 'EPP', productoId: e.id, nombre: e.nombre, marca: e.marca, stock, stockMinimo: e.stockMinimo });
        }
      }
      const asignadas = asignaciones.activasPorHerramienta();
      for (const h of repo.herramientas.todos()) {
        const libres = disponible(h, asignadas.get(h.id) ?? 0);
        if (bajoMinimo(libres, h.stockMinimo)) {
          lista.push({ tipo: 'HERRAMIENTA', productoId: h.id, nombre: h.nombre, marca: h.marca, stock: libres, stockMinimo: h.stockMinimo });
        }
      }
      return ordenarAlertasReposicion(lista);
    },

    /**
     * Java AlertaAplicacion.listarVencimientoEpp: PPE in stock and deliveries expiring within the window.
     * @param {number} dias
     */
    vencimientoEpp(dias) {
      const ventana = ventanaVencimiento(dias);
      const hoy = reloj.hoyLocal();
      /** @type {AlertaVencimientoEpp[]} */
      const lista = [];
      for (const e of repo.epp.todos()) {
        if ((e.stock ?? 0) <= 0) continue;
        const restantes = diasRestantes(e.fechaVencimiento, hoy, ventana);
        if (restantes == null) continue;
        lista.push({ tipo: 'EPP', id: e.id, nombre: e.nombre, descripcion: null, fechaVencimiento: e.fechaVencimiento, diasRestantes: restantes, empleadoNombre: null });
      }
      for (const ent of entregasEpp.conVencimiento()) {
        const restantes = diasRestantes(ent.fechaVencimiento, hoy, ventana);
        if (restantes == null) continue;
        lista.push({
          tipo: 'ENTREGA',
          id: ent.id,
          nombre: ent.epp ? ent.epp.nombre : 'Entrega EPP',
          descripcion: null,
          fechaVencimiento: ent.fechaVencimiento,
          diasRestantes: restantes,
          empleadoNombre: ent.empleado ? ent.empleado.nombre : null,
        });
      }
      return ordenarAlertasVencimiento(lista);
    },
  };

  return {
    herramientas,
    materiales,
    consumibles,
    epp,
    movimientos: {
      HERRAMIENTA: casosMovimientos('HERRAMIENTA'),
      MATERIAL: casosMovimientos('MATERIAL'),
      CONSUMIBLE: casosMovimientos('CONSUMIBLE'),
      EPP: casosMovimientos('EPP'),
    },
    ajustes: ajustesCasos,
    alertas,
    /**
     * Stock operations for modules ported later (compras, devoluciones, asignaciones, entregas):
     * call them inside the caller's own transaction and publish SSE after commit.
     */
    stock: {
      registrarMovimientoEnTx,
      actualizarMovimientoEnTx,
      anularMovimientoEnTx,
      anularConEtiquetaEnTx,
    },
    /**
     * Last cost and weighted average for other modules (compras, asignaciones, detalle de
     * proyecto); the *EnTx operations run inside the caller's transaction. Callers that change
     * the last cost recompute the average first (see recalcularCostoPromedioEnTx).
     */
    costos: {
      actualizarUltimoCostoEnTx,
      recalcularCostoPromedioEnTx,
      costoPromedioCentavos,
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosInventario>} CasosInventario */
