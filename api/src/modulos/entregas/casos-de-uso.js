// @ts-check
// Port of Java EntregaEppAplicacion and EntregaRopaAplicacion.
// - C4: DELETE voids the delivery (204 as in Java); voided deliveries leave every listing.
// - PPE stock moves only through the inventory movement ports (labelled EGRESO on delivery;
//   voiding/switching the PPE voids that movement with its compensation, or writes an INGRESO for
//   deliveries created by the Java backend, which changed the stock directly).
// - File URLs are stored normalized and returned signed (C1).
// - Every write is audited in its transaction and published over SSE after commit.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { paginarLista } from '#nucleo/paginacion.js';
import {
  SIN_UNIDADES, SIN_CONTRATO, exigirEmpleado, exigirEpp, hayUnidades, etiquetaEntregaEpp, observacionReverso,
  filtrarEntregasEpp,
} from './dominio.js';

/** @typedef {import('./dominio.js').EntregaEpp} EntregaEpp */
/** @typedef {import('./dominio.js').EntregaRopa} EntregaRopa */
/** @typedef {import('./dominio.js').Empleado} Empleado */
/** @typedef {import('./dominio.js').Epp} Epp */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').ComandoEntregaEpp} ComandoEntregaEpp */
/** @typedef {import('./dominio.js').ComandoEntregaRopa} ComandoEntregaRopa */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

/**
 * Reads never return voided rows (reference checks included: a voided row never blocks a delete).
 * @typedef {{
 *   epp: {
 *     todos: () => EntregaEpp[],
 *     paginar: (c: ConsultaPaginada) => Pagina<EntregaEpp>,
 *     porId: (id: number) => EntregaEpp | null,
 *     insertar: (d: import('./dominio.js').DatosEntregaEpp) => EntregaEpp,
 *     actualizar: (id: number, d: import('./dominio.js').DatosEntregaEpp) => EntregaEpp,
 *     anular: (id: number, a: Anulacion) => void,
 *     eppPorId: (id: number) => Epp | null,
 *     tieneEpp: (eppId: number) => boolean,
 *     tieneEmpleado: (empleadoId: number) => boolean,
 *     porEmpleado: (empleadoId: number) => EntregaEpp[],
 *     conVencimiento: () => EntregaEpp[],
 *   },
 *   ropa: {
 *     todos: () => EntregaRopa[],
 *     paginar: (c: ConsultaPaginada) => Pagina<EntregaRopa>,
 *     porId: (id: number) => EntregaRopa | null,
 *     insertar: (d: import('./dominio.js').DatosEntregaRopa) => EntregaRopa,
 *     actualizar: (id: number, d: import('./dominio.js').DatosEntregaRopa) => EntregaRopa,
 *     anular: (id: number, a: Anulacion) => void,
 *     tieneEmpleado: (empleadoId: number) => boolean,
 *     porEmpleado: (empleadoId: number) => EntregaRopa[],
 *   },
 * }} RepositorioEntregas
 */

/**
 * @typedef {{ tipo: string | null, cantidad: number | null, fecha: string | null, observacion: string | null }} DatosMovimiento
 */

/**
 * Inventory movement ports (inventario casos.stock), called inside this module's transaction.
 * @typedef {{
 *   registrarMovimientoEnTx: (tipo: 'EPP', productoId: number, d: DatosMovimiento, ctx: ContextoAuditoria) => unknown,
 *   anularConEtiquetaEnTx: (tipo: 'EPP', productoId: number, etiqueta: string, motivo: string, ctx: ContextoAuditoria) => number,
 * }} PuertoStock
 */

/**
 * @typedef {{
 *   repo: RepositorioEntregas,
 *   empleados: { existe: (id: number) => boolean },
 *   contratos: { empleadoContratado: (empleadoId: number) => boolean },
 *   stock: PuertoStock,
 *   reloj: { ahoraIso: () => string, hoyLocal: () => string },
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const R_EPP = 'entregas-epp';
const R_ROPA = 'entregas-ropa';
// Java notificar() publishes entregas-epp and epp; the stock movements add movimientos-epp.
const RECURSOS_EPP = [R_EPP, 'epp', 'movimientos-epp'];

/** @param {Puertos} p */
export const crearCasosEntregas = ({ repo, empleados, contratos, stock, reloj, firmador, transaccion, auditor, notificador }) => {
  /** @param {ContextoAuditoria} ctx @returns {Anulacion} */
  const anulacion = (ctx) => ({
    en: reloj.ahoraIso(),
    por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
    motivo: 'Anulado por el usuario',
  });

  /** @param {Empleado | null} e */
  const vistaEmpleado = (e) => (e ? { ...e, fotoUrl: firmador.firmar(e.fotoUrl), contratado: null } : null);

  /** @param {EntregaEpp} x */
  const vistaEpp = (x) => ({
    id: x.id,
    fecha: x.fecha,
    observacion: x.observacion,
    fotoUrl: firmador.firmar(x.fotoUrl),
    firmaUrl: firmador.firmar(x.firmaUrl),
    fechaVencimiento: x.fechaVencimiento,
    empleado: vistaEmpleado(x.empleado),
    epp: x.epp ? { ...x.epp, fotoUrl: firmador.firmar(x.epp.fotoUrl) } : null,
  });

  /** @param {EntregaRopa} x */
  const vistaRopa = (x) => ({
    id: x.id,
    fecha: x.fecha,
    fotoUrl: firmador.firmar(x.fotoUrl),
    firmaUrl: firmador.firmar(x.firmaUrl),
    observacion: x.observacion,
    empleado: vistaEmpleado(x.empleado),
  });

  /** @param {number} id */
  const cargarEpp = (id) => repo.epp.porId(id) ?? (() => { throw noEncontrado('Entrega no encontrada'); })();
  /** @param {number} id */
  const cargarRopa = (id) => repo.ropa.porId(id) ?? (() => { throw noEncontrado('Entrega no encontrada'); })();

  /** Java validarEmpleado + validarContratado (PPE: employee required). @param {number | null | undefined} id */
  const validarEmpleadoEpp = (id) => {
    const empleadoId = exigirEmpleado(id);
    if (!empleados.existe(empleadoId)) throw invalido('Empleado no encontrado');
    if (!contratos.empleadoContratado(empleadoId)) throw invalido(SIN_CONTRATO);
    return empleadoId;
  };

  /** Java resolverEpp (400 messages). @param {number | null | undefined} id @returns {Epp} */
  const resolverEpp = (id) => repo.epp.eppPorId(exigirEpp(id)) ?? (() => { throw invalido('EPP no encontrado en el inventario'); })();

  /**
   * Takes one unit out: labelled EGRESO movement (stock check with the Java message first).
   * @param {number} entregaId @param {Epp} e @param {string | null} fecha @param {ContextoAuditoria} ctx
   */
  const entregarUnidad = (entregaId, e, fecha, ctx) => {
    if (!hayUnidades(e)) throw invalido(SIN_UNIDADES);
    stock.registrarMovimientoEnTx('EPP', e.id, {
      tipo: 'EGRESO', cantidad: 1, fecha: fecha ?? reloj.hoyLocal(), observacion: etiquetaEntregaEpp(entregaId),
    }, ctx);
  };

  /**
   * Gives the unit back: voids the labelled EGRESO (with compensation) or, for deliveries the
   * Java backend created, writes an INGRESO.
   * @param {number} entregaId @param {number} eppId @param {string} motivo @param {ContextoAuditoria} ctx
   */
  const devolverUnidad = (entregaId, eppId, motivo, ctx) => {
    const anulados = stock.anularConEtiquetaEnTx('EPP', eppId, etiquetaEntregaEpp(entregaId), motivo, ctx);
    if (anulados === 0) {
      stock.registrarMovimientoEnTx('EPP', eppId, {
        tipo: 'INGRESO', cantidad: 1, fecha: reloj.hoyLocal(), observacion: observacionReverso(entregaId),
      }, ctx);
    }
  };

  /** @param {...string} recursos */
  const publicar = (...recursos) => {
    for (const r of recursos) notificador.publicar(r);
  };

  const epp = {
    listar: () => repo.epp.todos().map(vistaEpp),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.epp.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map(vistaEpp) };
    },

    /**
     * @param {{ fecha: string | null, empleadoId: number | null, eppId: number | null, orden: string }} filtros
     * @param {number | null} pagina
     * @param {number | null} tamano
     */
    filtradas(filtros, pagina, tamano) {
      const r = paginarLista(filtrarEntregasEpp(repo.epp.todos(), filtros), pagina, tamano);
      return { ...r, contenido: r.contenido.map(vistaEpp) };
    },

    /** @param {number} id */
    obtener: (id) => vistaEpp(cargarEpp(id)),

    /** @param {ComandoEntregaEpp} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const empleadoId = validarEmpleadoEpp(cmd.empleadoId);
        const e = resolverEpp(cmd.eppId);
        if (!hayUnidades(e)) throw invalido(SIN_UNIDADES);
        const insertada = repo.epp.insertar({
          fecha: cmd.fecha ?? null,
          observacion: cmd.observacion ?? null,
          fotoUrl: firmador.normalizar(cmd.fotoUrl),
          firmaUrl: firmador.normalizar(cmd.firmaUrl),
          fechaVencimiento: cmd.fechaVencimiento ?? null,
          empleadoId,
          eppId: e.id,
        });
        entregarUnidad(insertada.id, e, insertada.fecha, ctx);
        const x = cargarEpp(insertada.id);
        auditor.registrar(ctx, { accion: `${R_EPP}.crear`, entidad: { tipo: R_EPP, id: x.id }, despues: x });
        return x;
      });
      publicar(...RECURSOS_EPP);
      return vistaEpp(creada);
    },

    /**
     * Java actualizar: switching the PPE gives the old unit back and takes a new one (same
     * order and message as Java; the whole change rolls back on failure).
     * @param {number} id @param {ComandoEntregaEpp} cmd @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = cargarEpp(id);
        const empleadoId = validarEmpleadoEpp(cmd.empleadoId);
        const nuevo = resolverEpp(cmd.eppId);
        const anterior = resolverEpp(antes.eppId);
        if (anterior.id !== nuevo.id) {
          devolverUnidad(id, anterior.id, `Cambio de EPP en la entrega #${id}`, ctx);
          entregarUnidad(id, /** @type {Epp} */ (repo.epp.eppPorId(nuevo.id)), cmd.fecha ?? null, ctx);
        }
        const despues = repo.epp.actualizar(id, {
          fecha: cmd.fecha ?? null,
          observacion: cmd.observacion ?? null,
          fotoUrl: firmador.normalizar(cmd.fotoUrl),
          firmaUrl: firmador.normalizar(cmd.firmaUrl),
          fechaVencimiento: cmd.fechaVencimiento ?? null,
          empleadoId,
          eppId: nuevo.id,
        });
        auditor.registrar(ctx, { accion: `${R_EPP}.editar`, entidad: { tipo: R_EPP, id }, antes, despues });
        return despues;
      });
      publicar(...RECURSOS_EPP);
      return vistaEpp(guardada);
    },

    /** C4 replacement of Java eliminar: void + give the unit back. @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = cargarEpp(id);
        const e = resolverEpp(antes.eppId);
        const a = anulacion(ctx);
        devolverUnidad(id, e.id, `Anulación de la entrega #${id}`, ctx);
        repo.epp.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_EPP}.anular`, entidad: { tipo: R_EPP, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(...RECURSOS_EPP);
    },
  };

  /**
   * Java EntregaRopaAplicacion: the employee is optional; when present it must exist and hold
   * an ACTIVO contract.
   * @param {number | null | undefined} empleadoId
   */
  const validarEmpleadoRopa = (empleadoId) => {
    if (empleadoId == null) return null;
    if (!empleados.existe(empleadoId)) throw invalido('Empleado no encontrado');
    if (!contratos.empleadoContratado(empleadoId)) throw invalido(SIN_CONTRATO);
    return empleadoId;
  };

  /** @param {ComandoEntregaRopa} cmd */
  const datosRopa = (cmd) => ({
    fecha: cmd.fecha ?? null,
    fotoUrl: firmador.normalizar(cmd.fotoUrl),
    firmaUrl: firmador.normalizar(cmd.firmaUrl),
    observacion: cmd.observacion ?? null,
    empleadoId: validarEmpleadoRopa(cmd.empleadoId),
  });

  const ropa = {
    listar: () => repo.ropa.todos().map(vistaRopa),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.ropa.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map(vistaRopa) };
    },

    /** @param {number} id */
    obtener: (id) => vistaRopa(cargarRopa(id)),

    /** @param {ComandoEntregaRopa} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const x = repo.ropa.insertar(datosRopa(cmd));
        auditor.registrar(ctx, { accion: `${R_ROPA}.crear`, entidad: { tipo: R_ROPA, id: x.id }, despues: x });
        return x;
      });
      publicar(R_ROPA);
      return vistaRopa(creada);
    },

    /** @param {number} id @param {ComandoEntregaRopa} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = cargarRopa(id);
        const despues = repo.ropa.actualizar(id, datosRopa(cmd));
        auditor.registrar(ctx, { accion: `${R_ROPA}.editar`, entidad: { tipo: R_ROPA, id }, antes, despues });
        return despues;
      });
      publicar(R_ROPA);
      return vistaRopa(guardada);
    },

    /** C4 replacement of Java eliminar. @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = cargarRopa(id);
        const a = anulacion(ctx);
        repo.ropa.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_ROPA}.anular`, entidad: { tipo: R_ROPA, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar(R_ROPA);
    },
  };

  return { epp, ropa };
};

/** @typedef {ReturnType<typeof crearCasosEntregas>} CasosEntregas */
