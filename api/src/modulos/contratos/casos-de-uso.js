// @ts-check
// Port of Java ContratoAplicacion (contracts, calculated snapshot, extras) and
// SimuladorCostoAplicacion. C4: deleting a contract or an extra voids it (204 as in Java).
// The snapshot keeps the Java design: every recalculation replaces it (audited with before/after).
// Every write is audited in its transaction and published over SSE after commit.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import {
  CONCLUIDO, exigirEmpleado, estadoOActivo, validarEstado, validarFechaInicio, validarDatosContrato,
  datosContrato, datosDe, validarExtra, totalEmpleador, aplicaCalculo, calcularPrestaciones, filasSnapshot,
  simularCosto,
} from './dominio.js';

/** @typedef {import('./dominio.js').Contrato} Contrato */
/** @typedef {import('./dominio.js').PrestacionCalculada} PrestacionCalculada */
/** @typedef {import('./dominio.js').PrestacionExtra} PrestacionExtra */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').ComandoContrato} ComandoContrato */
/** @typedef {import('./dominio.js').ComandoExtra} ComandoExtra */
/** @typedef {import('./dominio.js').TipoContrato} TipoContrato */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * Reads never return voided rows, except tieneContratos (voided contracts are still history).
 * @typedef {{
 *   todos: () => Contrato[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<Contrato>,
 *   porId: (id: number) => Contrato | null,
 *   insertar: (d: import('./dominio.js').DatosContrato) => Contrato,
 *   actualizar: (id: number, d: import('./dominio.js').DatosContrato) => Contrato,
 *   anular: (id: number, a: Anulacion) => void,
 *   empleadosContratados: () => number[],
 *   empleadoContratado: (empleadoId: number) => boolean,
 *   tieneContratos: (empleadoId: number) => boolean,
 *   calculadas: {
 *     porContrato: (contratoId: number) => PrestacionCalculada[],
 *     reemplazar: (contratoId: number, filas: import('./dominio.js').DatosCalculada[]) => PrestacionCalculada[],
 *   },
 *   extras: {
 *     porContrato: (contratoId: number) => PrestacionExtra[],
 *     porId: (id: number) => PrestacionExtra | null,
 *     insertar: (d: import('./dominio.js').DatosExtra) => PrestacionExtra,
 *     anular: (id: number, a: Anulacion) => void,
 *   },
 * }} RepositorioContratos
 */

/**
 * Benefit catalogs (catalogos-prestaciones module, wired in main.js).
 * parametroVigente throws the Java 400 when no legal parameters exist.
 * @typedef {{
 *   tipoPorId: (id: number) => TipoContrato | null,
 *   lineasMatriz: (tipoContratoId: number) => import('./dominio.js').LineaCalculo[],
 *   parametroVigente: () => import('./dominio.js').ParametrosCalculo,
 * }} PuertoCatalogos
 */

/** Employees module (Java EmpleadoPersistencia.obtener). @typedef {{ existe: (id: number) => boolean }} PuertoEmpleados */

/**
 * @typedef {{
 *   repo: RepositorioContratos,
 *   empleados: PuertoEmpleados,
 *   catalogos: PuertoCatalogos,
 *   decimal: import('./dominio.js').Aritmetica,
 *   reloj: { ahoraIso: () => string, hoyLocal: () => string },
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const R_CONTRATOS = 'contratos';
const R_EMPLEADOS = 'empleados';
const R_EXTRAS = 'contrato-prestacion-extra';

/** @param {Puertos} p */
export const crearCasosContratos = ({ repo, empleados, catalogos, decimal, reloj, firmador, transaccion, auditor, notificador }) => {
  // Java notificar(): contracts change the employees' "contratado" flag too.
  const publicar = () => {
    notificador.publicar(R_CONTRATOS);
    notificador.publicar(R_EMPLEADOS);
  };

  /** @param {ContextoAuditoria} ctx @param {string | null} motivo @returns {Anulacion} */
  const anulacion = (ctx, motivo) => ({
    en: reloj.ahoraIso(),
    por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
    motivo,
  });

  /** @param {Contrato} c */
  const vista = (c) => ({
    id: c.id,
    fechaInicio: c.fechaInicio,
    fechaFin: c.fechaFin,
    estado: c.estado,
    empleado: c.empleado ? { ...c.empleado, fotoUrl: firmador.firmar(c.empleado.fotoUrl), contratado: null } : null,
    tipoContrato: c.tipoContrato,
    remuneracionMensual: c.remuneracionMensual,
    faseAprendizaje: c.faseAprendizaje,
  });

  /** @param {number} id */
  const cargar = (id) => repo.porId(id) ?? (() => { throw noEncontrado('Contrato no encontrado'); })();

  /**
   * Java: empleado id required, then it must exist (400, not 404).
   * @param {ComandoContrato} cmd
   */
  const validarEmpleado = (cmd) => {
    const empleadoId = exigirEmpleado(cmd);
    if (!empleados.existe(empleadoId)) throw invalido('Empleado no encontrado');
    return empleadoId;
  };

  /** Java ContratoPersistenciaJpa.resolverTipoContrato (404). @param {number | null | undefined} id */
  const verificarTipo = (id) => {
    if (id != null && !catalogos.tipoPorId(id)) throw noEncontrado('Tipo de contrato no encontrado');
  };

  /**
   * Java reemplazarSnapshot: delete + insert, dated today. Audited when something changes.
   * @param {number} contratoId
   * @param {import('./dominio.js').LineaCalculada[]} lineas
   * @param {ContextoAuditoria} ctx
   */
  const reemplazarSnapshot = (contratoId, lineas, ctx) => {
    const antes = repo.calculadas.porContrato(contratoId);
    if (antes.length === 0 && lineas.length === 0) return;
    const despues = repo.calculadas.reemplazar(contratoId, filasSnapshot(lineas, contratoId, reloj.hoyLocal(), decimal));
    auditor.registrar(ctx, {
      accion: `${R_CONTRATOS}.recalcular-prestaciones`, entidad: { tipo: R_CONTRATOS, id: contratoId }, antes, despues,
    });
  };

  /**
   * Java contextoPara + calculadora.calcular.
   * @param {Contrato} c
   * @param {TipoContrato} tipo
   */
  const calcular = (c, tipo) => {
    const parametros = catalogos.parametroVigente();
    const contexto = { tipoContrato: tipo, lineas: catalogos.lineasMatriz(tipo.id), parametros };
    return calcularPrestaciones(contexto, c.remuneracionMensual, c.faseAprendizaje, decimal);
  };

  /**
   * Java recalcularSiAplica: a type without calculation clears the previous snapshot.
   * @param {Contrato} c
   * @param {ContextoAuditoria} ctx
   */
  const recalcularSiAplica = (c, ctx) => {
    const tipo = c.tipoContrato;
    if (tipo == null || !aplicaCalculo(tipo)) {
      reemplazarSnapshot(c.id, [], ctx);
      return;
    }
    reemplazarSnapshot(c.id, calcular(c, tipo), ctx);
  };

  /** @param {number} id */
  const prestacionesDe = (id) => {
    const calculadas = repo.calculadas.porContrato(id);
    const extras = repo.extras.porContrato(id);
    return { calculadas, extras, totalEmpleador: totalEmpleador(calculadas, extras, decimal) };
  };

  return {
    listar: () => repo.todos().map(vista),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map(vista) };
    },

    /** @param {number} id */
    obtener: (id) => vista(cargar(id)),

    /** @param {ComandoContrato} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        const empleadoId = validarEmpleado(cmd);
        const estado = estadoOActivo(cmd.estado);
        validarEstado(estado);
        validarFechaInicio(cmd);
        validarDatosContrato(cmd, decimal);
        verificarTipo(cmd.tipoContratoId);
        const c = repo.insertar(datosContrato(cmd, empleadoId, estado, decimal));
        auditor.registrar(ctx, { accion: `${R_CONTRATOS}.crear`, entidad: { tipo: R_CONTRATOS, id: c.id }, despues: c });
        recalcularSiAplica(c, ctx);
        return c;
      });
      publicar();
      return vista(creado);
    },

    /** @param {number} id @param {ComandoContrato} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = cargar(id);
        const empleadoId = validarEmpleado(cmd);
        const estado = estadoOActivo(cmd.estado);
        validarEstado(estado);
        validarDatosContrato(cmd, decimal);
        verificarTipo(cmd.tipoContratoId);
        const c = repo.actualizar(id, datosContrato(cmd, empleadoId, estado, decimal));
        auditor.registrar(ctx, { accion: `${R_CONTRATOS}.editar`, entidad: { tipo: R_CONTRATOS, id }, antes, despues: c });
        recalcularSiAplica(c, ctx);
        return c;
      });
      publicar();
      return vista(guardado);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    concluir(id, ctx) {
      const guardado = transaccion(() => {
        const antes = cargar(id);
        const c = repo.actualizar(id, { ...datosDe(antes), estado: CONCLUIDO });
        auditor.registrar(ctx, { accion: `${R_CONTRATOS}.concluir`, entidad: { tipo: R_CONTRATOS, id }, antes, despues: c });
        return c;
      });
      publicar();
      return vista(guardado);
    },

    /**
     * C4 replacement of Java eliminar: the contract is voided (its snapshot and extras stay, as
     * the Java physical delete also left them).
     * @param {number} id @param {ContextoAuditoria} ctx
     */
    anular(id, ctx) {
      transaccion(() => {
        const antes = cargar(id);
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_CONTRATOS}.anular`, entidad: { tipo: R_CONTRATOS, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar();
    },

    /** Java calcularPrestaciones. @param {number} id @param {ContextoAuditoria} ctx */
    calcularPrestaciones(id, ctx) {
      const resultado = transaccion(() => {
        const c = cargar(id);
        const tipo = c.tipoContrato;
        if (tipo == null) throw invalido('El contrato debe tener un tipo de contrato para calcular prestaciones');
        if (!aplicaCalculo(tipo)) throw invalido('No se pueden calcular prestaciones para este tipo de contrato');
        reemplazarSnapshot(id, calcular(c, tipo), ctx);
        return prestacionesDe(id);
      });
      publicar();
      return resultado;
    },

    /** @param {number} id */
    listarPrestaciones(id) {
      cargar(id);
      return prestacionesDe(id);
    },

    /** @param {number} id @param {ComandoExtra} cmd @param {ContextoAuditoria} ctx */
    agregarExtra(id, cmd, ctx) {
      const extra = transaccion(() => {
        cargar(id);
        const x = repo.extras.insertar(validarExtra(cmd, id, decimal));
        auditor.registrar(ctx, { accion: `${R_EXTRAS}.crear`, entidad: { tipo: R_EXTRAS, id: x.id }, despues: x });
        return x;
      });
      publicar();
      return extra;
    },

    /**
     * C4 replacement of Java eliminarExtra (the extra is a payment record: voided, not deleted).
     * @param {number} id @param {number} extraId @param {ContextoAuditoria} ctx
     */
    anularExtra(id, extraId, ctx) {
      transaccion(() => {
        cargar(id);
        const antes = repo.extras.porId(extraId);
        if (!antes) throw noEncontrado('Prestación extra no encontrada');
        if (antes.contratoId !== id) throw invalido('La prestación extra no pertenece al contrato');
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.extras.anular(extraId, a);
        auditor.registrar(ctx, {
          accion: `${R_EXTRAS}.anular`, entidad: { tipo: R_EXTRAS, id: extraId }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      publicar();
    },

    simulador: {
      /**
       * Java SimuladorCostoAplicacion.calcular (no persistence, no audit, no SSE).
       * @param {import('./dominio.js').SolicitudSimulacion} solicitud
       */
      calcular(solicitud) {
        const r = simularCosto(solicitud, catalogos.parametroVigente, decimal);
        return {
          salario: decimal.aNumero(r.salario),
          conceptos: r.conceptos.map((l) => ({
            codigo: l.codigo,
            concepto: l.concepto,
            porcentaje: l.porcentaje == null ? null : decimal.aNumero(l.porcentaje),
            valorMensual: decimal.aNumero(l.valorMensual),
            quienPaga: l.quienPaga,
          })),
          totalEmpleador: decimal.aNumero(r.totalEmpleador),
        };
      },
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosContratos>} CasosContratos */
