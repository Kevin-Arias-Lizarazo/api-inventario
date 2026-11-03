// @ts-check
// Port of Java AsignacionHerramientaAplicacion, AsignacionMaterialAplicacion,
// AsignacionConsumibleAplicacion, EscaneoAplicacion + EscaneoBloqueProcesador,
// EscaneoLoteAplicacion + LoteEscaneoProcesador and EscaneoExpressAplicacion.
// - Stock only changes through the inventory movement ports, inside the same transaction.
//   Consumable assignments therefore write a labelled EGRESO ("Asignación #id") instead of
//   touching consumibles.stock directly as the Java did.
// - C4: DELETE voids the assignment; material/consumable ones also void their EGRESO with a
//   compensating movement. Voided assignments never count as active.
// - Every scan block / lot runs in its own transaction (Java REQUIRES_NEW); a failure becomes a
//   per-block result and the others go on. SSE is published after each commit.
import { ErrorDominio, invalido, noEncontrado } from '#nucleo/errores.js';
import {
  derivarCantidad, disponibleHerramienta, validarDisponibleEdicion, validarCantidadPositiva,
  observacionAsignacion, observacionReverso, esCodigo, texto,
  validarBloque, cantidadItem, sumaAbiertas, planFifo,
  resultadoLote, loteRechazado, NPE_LOTE_SIN_TIPO, validarCreacionExpress,
  SIN_UNIDADES, STOCK_INSUFICIENTE_EGRESO, STOCK_INSUFICIENTE_ASIGNAR,
} from './dominio.js';

/** @typedef {import('./dominio.js').Empleado} Empleado */
/** @typedef {import('./dominio.js').Proyecto} Proyecto */
/** @typedef {import('./dominio.js').Herramienta} Herramienta */
/** @typedef {import('./dominio.js').Material} Material */
/** @typedef {import('./dominio.js').Consumible} Consumible */
/** @typedef {import('./dominio.js').AsignacionHerramienta} AsignacionHerramienta */
/** @typedef {import('./dominio.js').DatosAsignacionHerramienta} DatosAsignacionHerramienta */
/** @typedef {import('./dominio.js').AsignacionMaterial} AsignacionMaterial */
/** @typedef {import('./dominio.js').DatosAsignacionMaterial} DatosAsignacionMaterial */
/** @typedef {import('./dominio.js').AsignacionConsumible} AsignacionConsumible */
/** @typedef {import('./dominio.js').DatosAsignacionConsumible} DatosAsignacionConsumible */
/** @typedef {import('./dominio.js').ComandoAsignacionHerramienta} ComandoAsignacionHerramienta */
/** @typedef {import('./dominio.js').ComandoAsignacionProyecto} ComandoAsignacionProyecto */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').BloqueEscaneo} BloqueEscaneo */
/** @typedef {import('./dominio.js').ResultadoBloque} ResultadoBloque */
/** @typedef {import('./dominio.js').LoteEscaneo} LoteEscaneo */
/** @typedef {import('./dominio.js').ResultadoLote} ResultadoLote */
/** @typedef {import('./dominio.js').ItemErrorLote} ItemErrorLote */
/** @typedef {import('./dominio.js').DevolucionAsignacion} DevolucionAsignacion */
/** @typedef {import('./dominio.js').CreacionExpress} CreacionExpress */
/** @typedef {import('./dominio.js').ResultadoExpress} ResultadoExpress */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

// ---- Repository ports (reads never return voided assignments) ----

/**
 * @typedef {{
 *   todos: () => AsignacionHerramienta[],
 *   paginar: (c: ConsultaPaginada) => Pagina<AsignacionHerramienta>,
 *   porId: (id: number) => AsignacionHerramienta | null,
 *   insertar: (d: DatosAsignacionHerramienta) => AsignacionHerramienta,
 *   actualizar: (id: number, d: DatosAsignacionHerramienta) => AsignacionHerramienta,
 *   anular: (id: number, a: Anulacion) => void,
 *   activas: (herramientaId: number, excluirId: number | null) => number,
 *   activasMasAntiguas: (empleadoId: number, herramientaId: number) => AsignacionHerramienta[],
 * }} RepoAsignacionesHerramientas
 */

/**
 * @template A, D
 * @typedef {{
 *   todos: () => A[],
 *   paginar: (c: ConsultaPaginada) => Pagina<A>,
 *   porId: (id: number) => A | null,
 *   insertar: (d: D) => A,
 *   actualizar: (id: number, d: D) => A,
 *   anular: (id: number, a: Anulacion) => void,
 * }} RepoAsignacionesProyecto
 */

/**
 * Lookups over the catalogs the assignments reference (by id and by scan code).
 * @typedef {{
 *   empleado: (id: number) => Empleado | null,
 *   empleadoPorCodigo: (codigo: string) => Empleado | null,
 *   proyecto: (id: number) => Proyecto | null,
 *   proyectoPorCodigo: (codigo: string) => Proyecto | null,
 *   herramienta: (id: number) => Herramienta | null,
 *   herramientaPorCodigo: (codigo: string) => Herramienta | null,
 *   material: (id: number) => Material | null,
 *   consumible: (id: number) => Consumible | null,
 *   consumiblePorCodigo: (codigo: string) => Consumible | null,
 * }} RepoCatalogos
 */

/**
 * @typedef {{
 *   herramientas: RepoAsignacionesHerramientas,
 *   materiales: RepoAsignacionesProyecto<AsignacionMaterial, DatosAsignacionMaterial>,
 *   consumibles: RepoAsignacionesProyecto<AsignacionConsumible, DatosAsignacionConsumible>,
 *   catalogos: RepoCatalogos,
 * }} RepositorioAsignaciones
 */

// ---- Cross-module ports (wired in main.js) ----

/** @typedef {'HERRAMIENTA' | 'MATERIAL' | 'CONSUMIBLE' | 'EPP'} TipoProducto */

/**
 * @typedef {{ tipo: string | null, cantidad: number | null, fecha: string | null, observacion: string | null }} DatosMovimiento
 */

/**
 * Inventory stock operations; call them inside this module's transaction.
 * @typedef {{
 *   registrarMovimientoEnTx: (tipo: TipoProducto, productoId: number, d: DatosMovimiento, ctx: ContextoAuditoria) => { id: number },
 *   actualizarMovimientoEnTx: (tipo: TipoProducto, id: number, d: DatosMovimiento, ctx: ContextoAuditoria) => { id: number },
 *   anularMovimientoEnTx: (tipo: TipoProducto, id: number, motivo: string, ctx: ContextoAuditoria) => void,
 *   anularConEtiquetaEnTx: (tipo: TipoProducto, productoId: number, etiqueta: string, motivo: string, ctx: ContextoAuditoria) => number,
 * }} PuertoStock
 */

/**
 * Inventory use cases used by the express scan; each runs its own transaction and SSE.
 * @typedef {{
 *   registrarMovimiento: (tipo: 'HERRAMIENTA' | 'CONSUMIBLE', productoId: number, d: DatosMovimiento, ctx: ContextoAuditoria) => unknown,
 *   crearHerramientaConCodigo: (cmd: { codigo: string, nombre: string, marca: string, cantidadTotal: number | null }, ctx: ContextoAuditoria) => { id: number, codigo: string | null },
 *   crearConsumibleConCodigo: (cmd: { codigo: string, nombre: string, marca: string, unidad: string | null }, ctx: ContextoAuditoria) => { id: number, codigo: string | null },
 * }} PuertoInventario
 */

/**
 * Java ContratoPersistencia.empleadoContratado.
 * @typedef {{ empleadoContratado: (empleadoId: number) => boolean }} PuertoContratos
 */

/**
 * Current weighted average cost (cents, null when unknown) of a product: snapshot stored in the
 * material/consumable assignment when it is created or its product changes.
 * @typedef {{ costoPromedioCentavos: (tipo: 'MATERIAL' | 'CONSUMIBLE', productoId: number) => number | null }} PuertoCostos
 */

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   restar: (a: string | number, b: string | number) => string,
 *   redondear: (a: string | number, decimales: number) => string,
 *   comparar: (a: string | number, b: string | number) => number,
 *   aNumero: (a: string | number) => number,
 * }} Aritmetica
 */

/**
 * @typedef {{
 *   repo: RepositorioAsignaciones,
 *   contratos: PuertoContratos,
 *   stock: PuertoStock,
 *   inventario: PuertoInventario,
 *   costos: PuertoCostos,
 *   decimal: Aritmetica,
 *   reloj: { ahoraIso: () => string, hoyLocal: () => string },
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const R_ASIG_HERRAMIENTAS = 'asignaciones-herramientas';
const R_ASIG_MATERIALES = 'asignaciones-materiales';
const R_ASIG_CONSUMIBLES = 'asignaciones-consumibles';
const RECURSOS_HERRAMIENTAS = [R_ASIG_HERRAMIENTAS, 'herramientas'];
const RECURSOS_MATERIALES = [R_ASIG_MATERIALES, 'materiales', 'movimientos-materiales'];
const RECURSOS_CONSUMIBLES = [R_ASIG_CONSUMIBLES, 'consumibles', 'movimientos-consumibles'];

/** @param {unknown} e */
const esNoEncontrado = (e) => e instanceof ErrorDominio && e.tipo === 'no-encontrado';

/**
 * Message of a failed block/lot. Domain errors keep the Java text; anything else is hidden.
 * @param {unknown} e
 */
const mensajeDe = (e) => (e instanceof ErrorDominio ? e.mensaje : 'Error interno del servidor');

/** @param {Puertos} p */
export const crearCasosAsignaciones = (p) => {
  const { repo, contratos, stock, inventario, costos, decimal, reloj, firmador, transaccion, auditor, notificador } = p;
  const cat = repo.catalogos;

  /** @param {string[]} recursos */
  const publicar = (recursos) => {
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

  // ---- Serialized views (Java Mapeador; C1 signed URLs) ----

  /** @param {Empleado | null} e */
  const vistaEmpleado = (e) => (e ? { ...e, fotoUrl: firmador.firmar(e.fotoUrl), contratado: null } : null);
  /** @param {Herramienta | null} h */
  const vistaHerramienta = (h) => (h ? { ...h, fotoUrl: firmador.firmar(h.fotoUrl), cantidadAsignada: null, cantidadDisponible: null } : null);
  /** @template {{ fotoUrl: string | null }} P @param {P | null} x @returns {P | null} */
  const vistaProducto = (x) => (x ? { ...x, fotoUrl: firmador.firmar(x.fotoUrl) } : null);

  /** @param {AsignacionHerramienta} a */
  const vistaAsigHerramienta = (a) => ({
    id: a.id, lugar: a.lugar, fecha: a.fecha, devuelta: a.devuelta, fechaDevolucion: a.fechaDevolucion,
    empleado: vistaEmpleado(a.empleado), herramienta: vistaHerramienta(a.herramienta), cantidad: a.cantidad,
  });
  /** @param {AsignacionMaterial} a */
  const vistaAsigMaterial = (a) => ({
    id: a.id, cantidad: a.cantidad, fecha: a.fecha, observacion: a.observacion,
    material: vistaProducto(a.material), proyecto: a.proyecto, movimientoId: a.movimientoId,
  });
  /** @param {AsignacionConsumible} a */
  const vistaAsigConsumible = (a) => ({
    id: a.id, cantidad: a.cantidad, fecha: a.fecha, observacion: a.observacion,
    consumible: vistaProducto(a.consumible), proyecto: a.proyecto,
  });

  /**
   * @template T, V
   * @param {Pagina<T>} pagina
   * @param {(x: T) => V} f
   * @returns {Pagina<V>}
   */
  const mapPagina = (pagina, f) => ({ ...pagina, contenido: pagina.contenido.map(f) });

  // ---- Shared validations ----

  /**
   * Java validarProyecto (materials and consumables).
   * @param {number | null | undefined} id
   */
  const validarProyecto = (id) => {
    if (id == null) throw invalido('Debe seleccionar un proyecto');
    if (!cat.proyecto(id)) throw invalido('Proyecto no encontrado');
    return id;
  };

  /**
   * @param {number} cantidad
   * @param {string | null} fecha
   * @param {string} observacion
   * @returns {DatosMovimiento}
   */
  const egreso = (cantidad, fecha, observacion) => ({ tipo: 'EGRESO', cantidad, fecha, observacion });

  // ==== Tool assignments ====

  /** @param {number} id */
  const obtenerAsigHerramienta = (id) => repo.herramientas.porId(id) ?? (() => { throw noEncontrado('Asignación no encontrada'); })();

  /** @param {number | null | undefined} empleadoId */
  const validarEmpleado = (empleadoId) => {
    if (empleadoId != null && !cat.empleado(empleadoId)) throw invalido('Empleado no encontrado');
  };

  /** @param {number | null | undefined} empleadoId */
  const validarContratado = (empleadoId) => {
    if (empleadoId != null && !contratos.empleadoContratado(empleadoId)) throw invalido('El empleado no tiene un contrato activo');
  };

  /**
   * Java validarDisponible(herramientaId, excluirId, requerida).
   * @param {number | null | undefined} herramientaId
   * @param {number | null} excluirId
   * @param {number} requerida
   */
  const validarDisponible = (herramientaId, excluirId, requerida) => {
    if (herramientaId == null) throw invalido('Debe seleccionar una herramienta del inventario');
    const h = cat.herramienta(herramientaId);
    if (!h) throw invalido('Herramienta no encontrada en el inventario');
    if (disponibleHerramienta(h, repo.herramientas.activas(herramientaId, excluirId)) < requerida) throw invalido(SIN_UNIDADES);
  };

  /**
   * Java AsignacionHerramientaPersistenciaJpa.guardar: referenced rows must exist (404).
   * @param {DatosAsignacionHerramienta} d
   */
  const resolverReferencias = (d) => {
    if (d.empleadoId != null && !cat.empleado(d.empleadoId)) throw noEncontrado('Empleado no encontrado');
    if (d.herramientaId != null && !cat.herramienta(d.herramientaId)) throw noEncontrado('Herramienta no encontrada');
    return d;
  };

  /**
   * Java crear (inside the caller's transaction; also used by AH scan blocks).
   * @param {ComandoAsignacionHerramienta} cmd
   * @param {ContextoAuditoria} ctx
   */
  const crearAsigHerramientaEnTx = (cmd, ctx) => {
    const empleadoId = cmd.empleadoId ?? null;
    validarEmpleado(empleadoId);
    validarContratado(empleadoId);
    const cantidad = derivarCantidad(cmd.cantidad, cmd.devuelta);
    if (cantidad > 0) validarDisponible(cmd.herramientaId, null, Math.abs(cantidad));
    const a = repo.herramientas.insertar(resolverReferencias({
      lugar: cmd.lugar ?? null,
      fecha: cmd.fecha ?? null,
      devuelta: cmd.devuelta ?? null,
      fechaDevolucion: cmd.fechaDevolucion ?? null,
      cantidad,
      empleadoId,
      herramientaId: cmd.herramientaId ?? null,
    }));
    auditor.registrar(ctx, { accion: `${R_ASIG_HERRAMIENTAS}.crear`, entidad: { tipo: R_ASIG_HERRAMIENTAS, id: a.id }, despues: a });
    return a;
  };

  /** @param {AsignacionHerramienta} a @returns {DatosAsignacionHerramienta} */
  const datosHerramienta = (a) => ({
    lugar: a.lugar, fecha: a.fecha, devuelta: a.devuelta, fechaDevolucion: a.fechaDevolucion,
    cantidad: a.cantidad, empleadoId: a.empleadoId, herramientaId: a.herramientaId,
  });

  /**
   * One FIFO/remap step of a return scan: new quantity, closed when it reaches 0.
   * @param {number} id
   * @param {number} nuevaCantidad
   * @param {ContextoAuditoria} ctx
   */
  const devolverUnidades = (id, nuevaCantidad, ctx) => {
    const antes = obtenerAsigHerramienta(id);
    const cerrada = nuevaCantidad === 0;
    const a = repo.herramientas.actualizar(id, {
      ...datosHerramienta(antes),
      cantidad: nuevaCantidad,
      devuelta: cerrada ? true : antes.devuelta,
      fechaDevolucion: cerrada ? reloj.hoyLocal() : antes.fechaDevolucion,
    });
    auditor.registrar(ctx, { accion: `${R_ASIG_HERRAMIENTAS}.devolver`, entidad: { tipo: R_ASIG_HERRAMIENTAS, id }, antes, despues: a, motivo: 'Devolución por escaneo' });
  };

  const herramientas = {
    listar: () => repo.herramientas.todos().map(vistaAsigHerramienta),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => mapPagina(repo.herramientas.paginar(c), vistaAsigHerramienta),

    /** @param {number} id */
    obtener: (id) => vistaAsigHerramienta(obtenerAsigHerramienta(id)),

    /** @param {ComandoAsignacionHerramienta} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const a = transaccion(() => crearAsigHerramientaEnTx(cmd, ctx));
      publicar(RECURSOS_HERRAMIENTAS);
      return vistaAsigHerramienta(a);
    },

    /**
     * Java actualizar: a negative quantity is a return (no contract check); fechaDevolucion is
     * only set the first time; availability excludes this assignment's own units.
     * @param {number} id
     * @param {ComandoAsignacionHerramienta} cmd
     * @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const a = transaccion(() => {
        const antes = obtenerAsigHerramienta(id);
        const empleadoId = cmd.empleadoId ?? null;
        validarEmpleado(empleadoId);
        const nuevaCantidad = derivarCantidad(cmd.cantidad, cmd.devuelta);
        const devolucion = nuevaCantidad < 0;
        if (!devolucion) validarContratado(empleadoId);
        const herramientaId = cmd.herramientaId ?? null;
        if (herramientaId != null && nuevaCantidad > 0) {
          const h = cat.herramienta(herramientaId);
          if (!h) throw noEncontrado('Herramienta no encontrada');
          validarDisponibleEdicion(h, repo.herramientas.activas(herramientaId, null), antes.cantidad, nuevaCantidad);
        }
        const guardada = repo.herramientas.actualizar(id, resolverReferencias({
          lugar: cmd.lugar ?? null,
          fecha: cmd.fecha ?? null,
          devuelta: devolucion,
          fechaDevolucion: devolucion && antes.fechaDevolucion == null ? reloj.hoyLocal() : antes.fechaDevolucion,
          cantidad: nuevaCantidad,
          empleadoId,
          herramientaId,
        }));
        auditor.registrar(ctx, { accion: `${R_ASIG_HERRAMIENTAS}.editar`, entidad: { tipo: R_ASIG_HERRAMIENTAS, id }, antes, despues: guardada });
        return guardada;
      });
      publicar(RECURSOS_HERRAMIENTAS);
      return vistaAsigHerramienta(a);
    },

    /** C4: tool assignments do not move stock, voiding frees the units. @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = obtenerAsigHerramienta(id);
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.herramientas.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_ASIG_HERRAMIENTAS}.anular`, entidad: { tipo: R_ASIG_HERRAMIENTAS, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(RECURSOS_HERRAMIENTAS);
    },
  };

  // ==== Material assignments (Java D1-D6: one EGRESO per assignment, linked by movimientoId) ====

  /** @param {number} id */
  const obtenerAsigMaterial = (id) => repo.materiales.porId(id) ?? (() => { throw noEncontrado('Asignación no encontrada'); })();

  /** @param {number | null | undefined} id */
  const resolverMaterial = (id) => {
    if (id == null) throw invalido('Debe seleccionar un material');
    const m = cat.material(id);
    if (!m) throw invalido('Material no encontrado');
    return m;
  };

  const materiales = {
    listar: () => repo.materiales.todos().map(vistaAsigMaterial),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => mapPagina(repo.materiales.paginar(c), vistaAsigMaterial),

    /** @param {number} id */
    obtener: (id) => vistaAsigMaterial(obtenerAsigMaterial(id)),

    /** @param {ComandoAsignacionProyecto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const a = transaccion(() => {
        const proyectoId = validarProyecto(cmd.proyectoId);
        const material = resolverMaterial(cmd.productoId);
        const cantidad = validarCantidadPositiva(cmd.cantidad);
        // Friendly pre-check (D2); the movement re-checks inside the same transaction.
        if ((material.stock ?? 0) < cantidad) throw invalido(STOCK_INSUFICIENTE_EGRESO);
        /** @type {DatosAsignacionMaterial} */
        const datos = {
          cantidad, fecha: cmd.fecha ?? null, observacion: cmd.observacion ?? null, movimientoId: null, materialId: material.id, proyectoId,
          costoUnitarioCentavos: costos.costoPromedioCentavos('MATERIAL', material.id),
        };
        const insertada = repo.materiales.insertar(datos);
        const mov = stock.registrarMovimientoEnTx('MATERIAL', material.id, egreso(cantidad, datos.fecha, observacionAsignacion(insertada.id)), ctx);
        const creada = repo.materiales.actualizar(insertada.id, { ...datos, movimientoId: mov.id });
        auditor.registrar(ctx, { accion: `${R_ASIG_MATERIALES}.crear`, entidad: { tipo: R_ASIG_MATERIALES, id: creada.id }, despues: creada });
        return creada;
      });
      publicar(RECURSOS_MATERIALES);
      return vistaAsigMaterial(a);
    },

    /**
     * Java actualizar: same material -> the EGRESO is edited (or re-created if missing);
     * material swap -> new EGRESO first, then the old one is voided with compensation.
     * @param {number} id
     * @param {ComandoAsignacionProyecto} cmd
     * @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const a = transaccion(() => {
        const antes = obtenerAsigMaterial(id);
        const proyectoId = validarProyecto(cmd.proyectoId);
        const material = resolverMaterial(cmd.productoId);
        const cantidad = validarCantidadPositiva(cmd.cantidad);
        const fecha = cmd.fecha ?? null;
        const observacion = observacionAsignacion(antes.id);
        let movimientoId = antes.movimientoId;
        if (antes.materialId != null && antes.materialId === material.id) {
          if (movimientoId == null) {
            movimientoId = stock.registrarMovimientoEnTx('MATERIAL', material.id, egreso(cantidad, fecha, observacion), ctx).id;
          } else {
            try {
              stock.actualizarMovimientoEnTx('MATERIAL', movimientoId, egreso(cantidad, fecha, observacion), ctx);
            } catch (e) {
              if (!esNoEncontrado(e)) throw e;
              // Movement voided/removed by hand: self-repair with a full EGRESO.
              movimientoId = stock.registrarMovimientoEnTx('MATERIAL', material.id, egreso(cantidad, fecha, observacion), ctx).id;
            }
          }
        } else {
          const nuevo = stock.registrarMovimientoEnTx('MATERIAL', material.id, egreso(cantidad, fecha, observacion), ctx);
          if (movimientoId != null) {
            try {
              stock.anularMovimientoEnTx('MATERIAL', movimientoId, `Cambio de material en la asignación #${id}`, ctx);
            } catch (e) {
              if (!esNoEncontrado(e)) throw e;
              // Already gone: no double restore possible.
            }
          }
          movimientoId = nuevo.id;
        }
        // The cost snapshot is kept unless the material changes.
        const mismoMaterial = antes.materialId != null && antes.materialId === material.id;
        const guardada = repo.materiales.actualizar(id, {
          cantidad, fecha, observacion: cmd.observacion ?? null, movimientoId, materialId: material.id, proyectoId,
          ...(mismoMaterial ? {} : { costoUnitarioCentavos: costos.costoPromedioCentavos('MATERIAL', material.id) }),
        });
        auditor.registrar(ctx, { accion: `${R_ASIG_MATERIALES}.editar`, entidad: { tipo: R_ASIG_MATERIALES, id }, antes, despues: guardada });
        return guardada;
      });
      publicar(RECURSOS_MATERIALES);
      return vistaAsigMaterial(a);
    },

    /**
     * C4 replacement of Java eliminar: the EGRESO is voided with compensation (stock restored
     * once; a missing movement is tolerated, AM-3) and the assignment is voided.
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      transaccion(() => {
        const antes = obtenerAsigMaterial(id);
        if (antes.movimientoId != null) {
          try {
            stock.anularMovimientoEnTx('MATERIAL', antes.movimientoId, `Anulación de la asignación #${id}`, ctx);
          } catch (e) {
            if (!esNoEncontrado(e)) throw e;
          }
        }
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.materiales.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_ASIG_MATERIALES}.anular`, entidad: { tipo: R_ASIG_MATERIALES, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(RECURSOS_MATERIALES);
    },
  };

  // ==== Consumable assignments ====

  /** @param {number} id */
  const obtenerAsigConsumible = (id) => repo.consumibles.porId(id) ?? (() => { throw noEncontrado('Asignación no encontrada'); })();

  /** @param {number | null | undefined} id */
  const resolverConsumible = (id) => {
    if (id == null) throw invalido('Debe seleccionar un consumible');
    const c = cat.consumible(id);
    if (!c) throw invalido('Consumible no encontrado');
    return c;
  };

  /**
   * Java validarCantidad + ConsumibleAplicacion.validarPrecision.
   * @param {number | null | undefined} cantidad
   */
  const validarCantidadConsumible = (cantidad) => {
    const n = validarCantidadPositiva(cantidad);
    if (decimal.comparar(decimal.redondear(n, 1), n) !== 0) throw invalido('La cantidad admite máximo un decimal');
    return n;
  };

  /** @param {Consumible} c */
  const stockDe = (c) => c.stock ?? 0;

  /**
   * Gives back the units of a consumable assignment: voids its labelled EGRESO (with
   * compensation) or, for rows created by the Java backend (no movement), writes an INGRESO.
   * @param {AsignacionConsumible} a
   * @param {number} productoId
   * @param {string} motivo
   * @param {ContextoAuditoria} ctx
   */
  const revertirConsumible = (a, productoId, motivo, ctx) => {
    const anulados = stock.anularConEtiquetaEnTx('CONSUMIBLE', productoId, observacionAsignacion(a.id), motivo, ctx);
    if (anulados === 0 && a.cantidad != null && a.cantidad > 0) {
      stock.registrarMovimientoEnTx('CONSUMIBLE', productoId,
        { tipo: 'INGRESO', cantidad: a.cantidad, fecha: reloj.hoyLocal(), observacion: observacionReverso(a.id) }, ctx);
    }
  };

  /**
   * Java crear (inside the caller's transaction; also used by AC scan blocks).
   * @param {ComandoAsignacionProyecto} cmd
   * @param {ContextoAuditoria} ctx
   */
  const crearAsigConsumibleEnTx = (cmd, ctx) => {
    const proyectoId = validarProyecto(cmd.proyectoId);
    const consumible = resolverConsumible(cmd.productoId);
    const cantidad = validarCantidadConsumible(cmd.cantidad);
    if (decimal.comparar(stockDe(consumible), cantidad) < 0) throw invalido(STOCK_INSUFICIENTE_ASIGNAR);
    const creada = repo.consumibles.insertar({
      cantidad, fecha: cmd.fecha ?? null, observacion: cmd.observacion ?? null, consumibleId: consumible.id, proyectoId,
      costoUnitarioCentavos: costos.costoPromedioCentavos('CONSUMIBLE', consumible.id),
    });
    stock.registrarMovimientoEnTx('CONSUMIBLE', consumible.id, egreso(cantidad, creada.fecha, observacionAsignacion(creada.id)), ctx);
    const leida = obtenerAsigConsumible(creada.id);
    auditor.registrar(ctx, { accion: `${R_ASIG_CONSUMIBLES}.crear`, entidad: { tipo: R_ASIG_CONSUMIBLES, id: leida.id }, despues: leida });
    return leida;
  };

  const consumibles = {
    listar: () => repo.consumibles.todos().map(vistaAsigConsumible),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => mapPagina(repo.consumibles.paginar(c), vistaAsigConsumible),

    /** @param {number} id */
    obtener: (id) => vistaAsigConsumible(obtenerAsigConsumible(id)),

    /** @param {ComandoAsignacionProyecto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const a = transaccion(() => crearAsigConsumibleEnTx(cmd, ctx));
      publicar(RECURSOS_CONSUMIBLES);
      return vistaAsigConsumible(a);
    },

    /**
     * Java actualizar: same stock checks and message; the stock change is "give the old units
     * back + new EGRESO" through movements.
     * @param {number} id
     * @param {ComandoAsignacionProyecto} cmd
     * @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const a = transaccion(() => {
        const antes = obtenerAsigConsumible(id);
        const proyectoId = validarProyecto(cmd.proyectoId);
        const consumible = resolverConsumible(cmd.productoId);
        const cantidad = validarCantidadConsumible(cmd.cantidad);
        const anteriorId = antes.consumibleId;
        if (anteriorId != null && anteriorId !== consumible.id) {
          if (!cat.consumible(anteriorId)) throw noEncontrado('Consumible no encontrado');
          if (decimal.comparar(stockDe(consumible), cantidad) < 0) throw invalido(STOCK_INSUFICIENTE_ASIGNAR);
        } else {
          const ajuste = decimal.restar(cantidad, antes.cantidad ?? 0);
          if (decimal.comparar(decimal.restar(stockDe(consumible), ajuste), 0) < 0) throw invalido(STOCK_INSUFICIENTE_ASIGNAR);
        }
        revertirConsumible(antes, anteriorId ?? consumible.id, `Edición de la asignación #${id}`, ctx);
        const fecha = cmd.fecha ?? null;
        stock.registrarMovimientoEnTx('CONSUMIBLE', consumible.id, egreso(cantidad, fecha, observacionAsignacion(id)), ctx);
        // The cost snapshot is kept unless the consumable changes.
        const mismoConsumible = anteriorId != null && anteriorId === consumible.id;
        const guardada = repo.consumibles.actualizar(id, {
          cantidad, fecha, observacion: cmd.observacion ?? null, consumibleId: consumible.id, proyectoId,
          ...(mismoConsumible ? {} : { costoUnitarioCentavos: costos.costoPromedioCentavos('CONSUMIBLE', consumible.id) }),
        });
        auditor.registrar(ctx, { accion: `${R_ASIG_CONSUMIBLES}.editar`, entidad: { tipo: R_ASIG_CONSUMIBLES, id }, antes, despues: guardada });
        return guardada;
      });
      publicar(RECURSOS_CONSUMIBLES);
      return vistaAsigConsumible(a);
    },

    /** C4 replacement of Java eliminar (stock restored through movements). @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = obtenerAsigConsumible(id);
        if (antes.consumibleId != null) revertirConsumible(antes, antes.consumibleId, `Anulación de la asignación #${id}`, ctx);
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.consumibles.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_ASIG_CONSUMIBLES}.anular`, entidad: { tipo: R_ASIG_CONSUMIBLES, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(RECURSOS_CONSUMIBLES);
    },
  };

  // ==== Simple scan blocks (Java EscaneoBloqueProcesador) ====

  /**
   * @param {BloqueEscaneo} bloque
   * @param {ContextoAuditoria} ctx
   * @returns {{ resultado: ResultadoBloque, recursos: string[] }}
   */
  const procesarBloqueEnTx = (bloque, ctx) => {
    const op = validarBloque(bloque);
    const destino = /** @type {string} */ (bloque.destinoCodigo);
    const items = /** @type {import('./dominio.js').ItemEscaneo[]} */ (bloque.items);
    const hoy = reloj.hoyLocal();
    let registros = 0;
    /** @type {string[]} */
    let recursos = RECURSOS_HERRAMIENTAS;
    if (op === 'AH') {
      const empleado = cat.empleadoPorCodigo(destino) ?? (() => { throw noEncontrado('Empleado no encontrado'); })();
      for (const item of items) {
        const h = cat.herramientaPorCodigo(/** @type {string} */ (item.codigo)) ?? (() => { throw noEncontrado('Herramienta no encontrada'); })();
        for (let i = 0; i < cantidadItem(item); i++) {
          crearAsigHerramientaEnTx({ empleadoId: empleado.id, herramientaId: h.id, fecha: hoy, devuelta: false, lugar: '', cantidad: 1 }, ctx);
          registros++;
        }
      }
    } else if (op === 'DH') {
      const empleado = cat.empleadoPorCodigo(destino) ?? (() => { throw noEncontrado('Empleado no encontrado'); })();
      for (const item of items) {
        const h = cat.herramientaPorCodigo(/** @type {string} */ (item.codigo)) ?? (() => { throw noEncontrado('Herramienta no encontrada'); })();
        const cantidad = cantidadItem(item);
        const filas = repo.herramientas.activasMasAntiguas(empleado.id, h.id);
        if (sumaAbiertas(filas) < cantidad) {
          throw invalido(`El empleado no tiene suficientes asignaciones activas de "${texto(h.nombre)}"`);
        }
        for (const cambio of planFifo(filas, cantidad)) {
          devolverUnidades(cambio.id, cambio.cantidad, ctx);
          registros++;
        }
      }
    } else {
      const proyecto = cat.proyectoPorCodigo(destino) ?? (() => { throw noEncontrado('Proyecto no encontrado'); })();
      for (const item of items) {
        const c = cat.consumiblePorCodigo(/** @type {string} */ (item.codigo)) ?? (() => { throw noEncontrado('Consumible no encontrado'); })();
        crearAsigConsumibleEnTx({ productoId: c.id, proyectoId: proyecto.id, cantidad: cantidadItem(item), fecha: hoy, observacion: null }, ctx);
        registros++;
      }
      recursos = RECURSOS_CONSUMIBLES;
    }
    return {
      resultado: { operacion: op, destinoCodigo: destino, ok: true, mensaje: `Procesado correctamente (${registros} registro(s))`, registrosCreados: registros },
      recursos,
    };
  };

  // ==== Scan lots (Java LoteEscaneoProcesador) ====

  /**
   * @typedef {{
   *   codigo: string, cantidad: string, letra: 'H' | 'C',
   *   asignaciones: DevolucionAsignacion[] | null,
   * }} ItemAgregado
   */

  /** @param {string | number} n */
  const esEntero = (n) => decimal.comparar(decimal.redondear(n, 0), n) === 0;
  /** @param {string | number} n */
  const unDecimal = (n) => decimal.comparar(decimal.redondear(n, 1), n) === 0;
  /** Java BigDecimal.intValue (truncation). @param {string | number} n */
  const intValue = (n) => Math.trunc(decimal.aNumero(n));

  /**
   * @param {string} codigo
   * @param {string} motivo
   * @param {string} mensaje
   * @returns {ItemErrorLote}
   */
  const error = (codigo, motivo, mensaje) => ({ codigo, motivo, mensaje });

  /**
   * Java LoteEscaneoProcesador.procesar (same steps, order, codes and messages).
   * @param {LoteEscaneo} lote
   * @param {ContextoAuditoria} ctx
   * @returns {{ resultado: ResultadoLote, recursos: string[] }}
   */
  const procesarLoteEnTx = (lote, ctx) => {
    const { tipo, destinoCodigo } = lote;
    /** @type {ItemErrorLote[]} */
    const errores = [];
    /** @type {ItemErrorLote[]} */
    const pendientes = [];
    const sinCambios = (/** @type {ResultadoLote} */ resultado) => ({ resultado, recursos: [] });
    const rechazo = () => sinCambios(loteRechazado(tipo, destinoCodigo, errores, pendientes));

    // 1. Structure
    if (lote.items == null || lote.items.length === 0) return sinCambios(resultadoLote(tipo, destinoCodigo, false, 'El lote no tiene ítems', 0));
    // 2. Destination present
    if (destinoCodigo == null || destinoCodigo.trim() === '') return sinCambios(resultadoLote(tipo, destinoCodigo, false, 'Falta el código de destino', 0));

    // 3. Resolve destination
    /** @type {Empleado | null} */
    let empleado = null;
    /** @type {Proyecto | null} */
    let proyecto = null;
    if (tipo === 'ASIGNACION' || tipo === 'DEVOLUCION') {
      if (esCodigo(destinoCodigo, 'E')) {
        empleado = cat.empleadoPorCodigo(destinoCodigo);
        if (!empleado) {
          errores.push(error(destinoCodigo, 'DESTINO_NO_REGISTRADO', `Destino no encontrado: ${destinoCodigo}`));
          return rechazo();
        }
      } else if (esCodigo(destinoCodigo, 'P') && tipo === 'ASIGNACION') {
        proyecto = cat.proyectoPorCodigo(destinoCodigo);
        if (!proyecto) {
          errores.push(error(destinoCodigo, 'DESTINO_NO_REGISTRADO', `Destino no encontrado: ${destinoCodigo}`));
          return rechazo();
        }
      } else {
        errores.push(error(destinoCodigo, 'DESTINO_NO_REGISTRADO', `Formato de destino inválido: ${destinoCodigo}`));
        return rechazo();
      }
    }

    // 4. Destination rules
    if (tipo === 'ASIGNACION') {
      if (empleado && !contratos.empleadoContratado(empleado.id)) {
        errores.push(error(destinoCodigo, 'CONTRATO_INACTIVO', 'El empleado no tiene un contrato activo'));
        return rechazo();
      }
      if (proyecto && proyecto.estado !== 'ACTIVO') {
        errores.push(error(destinoCodigo, 'PROYECTO_INACTIVO', 'El proyecto no está activo'));
        return rechazo();
      }
    }

    // 5-6. Per-item validation, merge duplicates (insertion order kept)
    /** @type {Map<string, ItemAgregado>} */
    const agregados = new Map();
    const letraDestino = destinoCodigo.slice(0, 1) === 'E' ? 'E' : 'P';
    const letraEsperada = tipo === 'ASIGNACION' ? (letraDestino === 'E' ? 'H' : 'C') : 'H';
    for (const item of lote.items) {
      const codigo = item.codigo;
      if (codigo == null || !esCodigo(codigo, 'HC') || codigo.slice(0, 1) !== letraEsperada) {
        errores.push(/** @type {ItemErrorLote} */ ({ codigo, motivo: 'TIPO_CRUZADO', mensaje: 'Código inválido para el destino' }));
        continue;
      }
      const letra = /** @type {'H' | 'C'} */ (codigo.slice(0, 1));
      const cantidad = item.cantidad;
      if (cantidad == null || decimal.comparar(cantidad, 0) <= 0) {
        errores.push(error(codigo, 'CANTIDAD_INVALIDA', 'La cantidad debe ser mayor a cero'));
        continue;
      }
      if (letra === 'H' ? !esEntero(cantidad) : !unDecimal(cantidad)) {
        errores.push(error(codigo, 'CANTIDAD_INVALIDA', letra === 'H' ? 'La cantidad de herramientas debe ser un entero' : 'La cantidad admite máximo un decimal'));
        continue;
      }
      const existe = letra === 'H' ? cat.herramientaPorCodigo(codigo) != null : cat.consumiblePorCodigo(codigo) != null;
      if (!existe) {
        pendientes.push(error(codigo, 'ITEM_NO_REGISTRADO', `Ítem no registrado: ${codigo}`));
        continue;
      }
      const previo = agregados.get(codigo);
      if (!previo) {
        agregados.set(codigo, { codigo, cantidad: decimal.sumar(cantidad, 0), letra, asignaciones: item.asignaciones ?? null });
      } else {
        previo.cantidad = decimal.sumar(previo.cantidad, cantidad);
        if (item.asignaciones != null) previo.asignaciones = [...(previo.asignaciones ?? []), ...item.asignaciones];
      }
    }

    // Pending items block the whole lot (errors are not attached, as in Java)
    if (pendientes.length > 0) {
      return sinCambios({
        ...resultadoLote(tipo, destinoCodigo, false, `Lote pendiente de acomodar (${pendientes.length} ítem(s) no registrado(s))`, 0),
        pendientes,
      });
    }
    if (errores.length > 0) return rechazo();

    /** @param {string} codigo */
    const herramientaDe = (codigo) => cat.herramientaPorCodigo(codigo) ?? (() => { throw noEncontrado('Herramienta no encontrada'); })();
    /** @param {string} codigo */
    const consumibleDe = (codigo) => cat.consumiblePorCodigo(codigo) ?? (() => { throw noEncontrado('Consumible no encontrado'); })();

    // 7. Availability per aggregated item
    if (tipo === 'ASIGNACION') {
      for (const ag of agregados.values()) {
        if (ag.letra === 'H') {
          const h = herramientaDe(ag.codigo);
          if (disponibleHerramienta(h, repo.herramientas.activas(h.id, null)) < intValue(ag.cantidad)) {
            errores.push(error(ag.codigo, 'SIN_DISPONIBILIDAD', `No hay unidades disponibles de ${texto(h.nombre)}`));
          }
        } else {
          const c = consumibleDe(ag.codigo);
          if (decimal.comparar(stockDe(c), ag.cantidad) < 0) {
            errores.push(error(ag.codigo, 'STOCK_INSUFICIENTE', `Stock insuficiente de ${texto(c.nombre)}`));
          }
        }
      }
      if (errores.length > 0) return rechazo();
    }

    // 8. DEVOLUCION pre-flight coverage
    if (tipo === 'DEVOLUCION') {
      const emp = /** @type {Empleado} */ (empleado);
      for (const ag of agregados.values()) {
        const h = herramientaDe(ag.codigo);
        const filas = repo.herramientas.activasMasAntiguas(emp.id, h.id);
        if (ag.asignaciones != null && ag.asignaciones.length > 0) {
          let suma = '0';
          let valido = true;
          for (const da of ag.asignaciones) {
            const encontrada = filas.some((f) => f.id === da.id && f.cantidad != null && f.cantidad > 0);
            if (!encontrada || da.cantidad == null || !esEntero(da.cantidad)) {
              valido = false;
              break;
            }
            suma = decimal.sumar(suma, da.cantidad);
          }
          if (!valido || decimal.comparar(suma, ag.cantidad) !== 0) {
            errores.push(error(ag.codigo, 'ASIGNACION_REMAP_INVALIDA', 'La distribución de devolución no es válida'));
          }
        } else if (sumaAbiertas(filas) < intValue(ag.cantidad)) {
          errores.push(error(ag.codigo, 'EXCESO_DEVOLUCION', 'No hay suficientes asignaciones activas para devolver'));
        }
      }
      if (errores.length > 0) return rechazo();
    }

    // 9. Apply
    const hoy = reloj.hoyLocal();
    let registros = 0;
    /** @type {string[]} */
    let recursos = RECURSOS_HERRAMIENTAS;
    if (tipo === 'ASIGNACION') {
      for (const ag of agregados.values()) {
        if (ag.letra === 'H') {
          const h = herramientaDe(ag.codigo);
          const a = repo.herramientas.insertar({
            lugar: '', fecha: hoy, devuelta: false, fechaDevolucion: null, cantidad: intValue(ag.cantidad),
            empleadoId: /** @type {Empleado} */ (empleado).id, herramientaId: h.id,
          });
          auditor.registrar(ctx, { accion: `${R_ASIG_HERRAMIENTAS}.crear`, entidad: { tipo: R_ASIG_HERRAMIENTAS, id: a.id }, despues: a, motivo: 'Lote de escaneo' });
        } else {
          const c = consumibleDe(ag.codigo);
          const cantidad = decimal.aNumero(ag.cantidad);
          const a = repo.consumibles.insertar({
            cantidad, fecha: hoy, observacion: '', consumibleId: c.id, proyectoId: /** @type {Proyecto} */ (proyecto).id,
            costoUnitarioCentavos: costos.costoPromedioCentavos('CONSUMIBLE', c.id),
          });
          stock.registrarMovimientoEnTx('CONSUMIBLE', c.id, egreso(cantidad, hoy, observacionAsignacion(a.id)), ctx);
          auditor.registrar(ctx, { accion: `${R_ASIG_CONSUMIBLES}.crear`, entidad: { tipo: R_ASIG_CONSUMIBLES, id: a.id }, despues: a, motivo: 'Lote de escaneo' });
        }
        registros++;
      }
      if (!empleado) recursos = RECURSOS_CONSUMIBLES;
    } else {
      for (const ag of agregados.values()) {
        const h = herramientaDe(ag.codigo);
        // Java: a lot without tipo reaches this phase with a null destination (NPE).
        if (!empleado) throw invalido(NPE_LOTE_SIN_TIPO);
        if (ag.asignaciones != null && ag.asignaciones.length > 0) {
          for (const da of ag.asignaciones) {
            const fila = obtenerAsigHerramienta(/** @type {number} */ (da.id));
            devolverUnidades(fila.id, (fila.cantidad ?? 0) - intValue(/** @type {string | number} */ (da.cantidad)), ctx);
            registros++;
          }
        } else {
          for (const cambio of planFifo(repo.herramientas.activasMasAntiguas(empleado.id, h.id), intValue(ag.cantidad))) {
            devolverUnidades(cambio.id, cambio.cantidad, ctx);
            registros++;
          }
        }
      }
    }

    // 10. Single SSE per lot (published by the caller after commit)
    return { resultado: resultadoLote(tipo, destinoCodigo, true, `Lote procesado correctamente (${registros} registro(s))`, registros), recursos };
  };

  const escaneos = {
    /**
     * Java EscaneoAplicacion.procesar: each block in its own transaction.
     * @param {BloqueEscaneo[] | null} bloques
     * @param {ContextoAuditoria} ctx
     * @returns {ResultadoBloque[]}
     */
    procesarBloques(bloques, ctx) {
      if (bloques == null || bloques.length === 0) throw invalido('No hay bloques para procesar');
      /** @type {ResultadoBloque[]} */
      const resultados = [];
      for (const bloque of bloques) {
        try {
          const { resultado, recursos } = transaccion(() => procesarBloqueEnTx(bloque, ctx));
          publicar(recursos);
          resultados.push(resultado);
        } catch (e) {
          resultados.push({ operacion: bloque.operacion, destinoCodigo: bloque.destinoCodigo, ok: false, mensaje: mensajeDe(e), registrosCreados: 0 });
        }
      }
      return resultados;
    },

    /**
     * Java EscaneoLoteAplicacion.procesar: each lot in its own transaction.
     * @param {LoteEscaneo[] | null} lotes
     * @param {ContextoAuditoria} ctx
     * @returns {ResultadoLote[]}
     */
    procesarLotes(lotes, ctx) {
      if (lotes == null || lotes.length === 0) throw invalido('No hay lotes para procesar');
      /** @type {ResultadoLote[]} */
      const resultados = [];
      for (const lote of lotes) {
        try {
          const { resultado, recursos } = transaccion(() => procesarLoteEnTx(lote, ctx));
          publicar(recursos);
          resultados.push(resultado);
        } catch (e) {
          resultados.push(resultadoLote(lote.tipo, lote.destinoCodigo, false, mensajeDe(e), 0));
        }
      }
      return resultados;
    },

    /**
     * Java EscaneoExpressAplicacion.incrementarStock: INGRESO "Incremento por escaneo".
     * @param {{ codigo: string | null, cantidad: string | number | null }} req
     * @param {ContextoAuditoria} ctx
     * @returns {ResultadoExpress}
     */
    incrementarStock(req, ctx) {
      const { codigo, cantidad } = req;
      if (codigo == null || codigo.trim() === '') throw invalido('El código es obligatorio');
      if (!esCodigo(codigo, 'HC')) throw invalido(`Formato de código inválido: ${codigo}`);
      if (cantidad == null || decimal.comparar(cantidad, 0) <= 0) throw invalido('La cantidad debe ser mayor a cero');
      if (!unDecimal(cantidad)) throw invalido('La cantidad admite máximo un decimal');
      const datos = { tipo: 'INGRESO', fecha: reloj.hoyLocal(), observacion: 'Incremento por escaneo' };
      if (codigo.slice(0, 1) === 'H') {
        const h = cat.herramientaPorCodigo(codigo) ?? (() => { throw noEncontrado('Herramienta no encontrada'); })();
        inventario.registrarMovimiento('HERRAMIENTA', h.id, { ...datos, cantidad: intValue(cantidad) }, ctx);
        return { ok: true, mensaje: 'Stock incrementado', id: h.id, codigo: h.codigo };
      }
      const c = cat.consumiblePorCodigo(codigo) ?? (() => { throw noEncontrado('Consumible no encontrado'); })();
      inventario.registrarMovimiento('CONSUMIBLE', c.id, { ...datos, cantidad: decimal.aNumero(cantidad) }, ctx);
      return { ok: true, mensaje: 'Stock incrementado', id: c.id, codigo: c.codigo };
    },

    /**
     * Java EscaneoExpressAplicacion.crearItem: keeps the scanned code; a code/name conflict is a 400.
     * @param {CreacionExpress} req
     * @param {ContextoAuditoria} ctx
     * @returns {ResultadoExpress}
     */
    crearItem(req, ctx) {
      const v = validarCreacionExpress(req);
      try {
        const creado = v.tipo === 'HERRAMIENTA'
          ? inventario.crearHerramientaConCodigo({ codigo: v.codigo, nombre: v.nombre, marca: v.marca, cantidadTotal: req.cantidadTotal }, ctx)
          : inventario.crearConsumibleConCodigo({ codigo: v.codigo, nombre: v.nombre, marca: v.marca, unidad: req.unidad }, ctx);
        return { ok: true, mensaje: 'Ítem creado', id: creado.id, codigo: creado.codigo };
      } catch (e) {
        if (e instanceof ErrorDominio && e.tipo === 'conflicto') throw invalido(e.mensaje);
        throw e;
      }
    },
  };

  return { herramientas, materiales, consumibles, escaneos };
};

/** @typedef {ReturnType<typeof crearCasosAsignaciones>} CasosAsignaciones */
