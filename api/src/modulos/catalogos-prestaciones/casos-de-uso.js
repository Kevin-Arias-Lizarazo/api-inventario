// @ts-check
// Port of Java TipoContratoAplicacion, PrestacionAplicacion, TipoContratoPrestacionAplicacion and
// ParametroLegalAplicacion. Catalogs keep the Java behavior (physical delete; contract types are
// listed only while active). Every write is audited in its transaction and published over SSE
// after commit with the Java CambiosNotificador names.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import {
  enBlanco, validarNombreTipo, validarCategoriaTipo, datosTipoContrato,
  validarPrestacion, validarCamposNuevosPrestacion, datosPrestacion, vistaPrestacion,
  validarOverride, datosRelacion, vistaRelacion, RELACION_DUPLICADA,
  validarParametro, elegirParametroVigente,
} from './dominio.js';

/** @typedef {import('./dominio.js').TipoContrato} TipoContrato */
/** @typedef {import('./dominio.js').Prestacion} Prestacion */
/** @typedef {import('./dominio.js').RelacionMatriz} RelacionMatriz */
/** @typedef {import('./dominio.js').LineaMatriz} LineaMatriz */
/** @typedef {import('./dominio.js').ParametroLegal} ParametroLegal */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

/**
 * @typedef {{
 *   tipos: {
 *     activos: () => TipoContrato[],
 *     paginar: (c: ConsultaPaginada) => Pagina<TipoContrato>,
 *     porId: (id: number) => TipoContrato | null,
 *     existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *     existeCodigo: (codigo: string, excluirId: number | null) => boolean,
 *     insertar: (d: import('./dominio.js').DatosTipoContrato) => TipoContrato,
 *     actualizar: (id: number, d: import('./dominio.js').DatosTipoContrato) => TipoContrato,
 *     eliminar: (id: number) => void,
 *   },
 *   prestaciones: {
 *     todas: () => Prestacion[],
 *     paginar: (c: ConsultaPaginada) => Pagina<Prestacion>,
 *     porTipoContrato: (tipoContratoId: number) => Prestacion[],
 *     porId: (id: number) => Prestacion | null,
 *     existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *     existeCodigo: (codigo: string, excluirId: number | null) => boolean,
 *     insertar: (d: import('./dominio.js').DatosPrestacion) => Prestacion,
 *     actualizar: (id: number, d: import('./dominio.js').DatosPrestacion) => Prestacion,
 *     eliminar: (id: number) => void,
 *   },
 *   matriz: {
 *     todas: () => RelacionMatriz[],
 *     porTipoContrato: (tipoContratoId: number) => RelacionMatriz[],
 *     lineasConDetalle: (tipoContratoId: number) => LineaMatriz[],
 *     porId: (id: number) => RelacionMatriz | null,
 *     existePar: (tipoContratoId: number, prestacionId: number) => boolean,
 *     insertar: (d: import('./dominio.js').DatosRelacion) => RelacionMatriz,
 *     actualizar: (id: number, d: import('./dominio.js').DatosRelacion) => RelacionMatriz,
 *     eliminar: (id: number) => void,
 *   },
 *   parametros: {
 *     todos: () => ParametroLegal[],
 *     porId: (id: number) => ParametroLegal | null,
 *     porAnio: (anio: number) => ParametroLegal | null,
 *     existeAnio: (anio: number) => boolean,
 *     insertar: (d: import('./dominio.js').DatosParametro) => ParametroLegal,
 *     actualizar: (id: number, d: import('./dominio.js').DatosParametro) => ParametroLegal,
 *     eliminar: (id: number) => void,
 *   },
 * }} RepositorioCatalogos
 */

/**
 * @typedef {{
 *   repo: RepositorioCatalogos,
 *   reloj: { hoyLocal: () => string },
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const R_TIPOS = 'tipos-contrato';
const R_PRESTACIONES = 'prestaciones';
const R_MATRIZ = 'matriz-prestaciones';
const R_PARAMETROS = 'parametros-legales';

/** @param {Puertos} p */
export const crearCasosCatalogos = ({ repo, reloj, transaccion, auditor, notificador }) => {
  /** @param {number} id */
  const cargarTipo = (id) => repo.tipos.porId(id) ?? (() => { throw noEncontrado('Tipo de contrato no encontrado'); })();
  /** @param {number} id */
  const cargarPrestacion = (id) => repo.prestaciones.porId(id) ?? (() => { throw noEncontrado('Prestación no encontrada'); })();
  /** @param {number} id */
  const cargarRelacion = (id) => repo.matriz.porId(id) ?? (() => { throw noEncontrado('Relación de matriz no encontrada'); })();
  /** @param {number} id */
  const cargarParametro = (id) => repo.parametros.porId(id) ?? (() => { throw noEncontrado('Parámetro legal no encontrado'); })();

  const anioActual = () => Number.parseInt(reloj.hoyLocal().slice(0, 4), 10);

  // ---- Contract types ----

  /**
   * Java order: name -> unique name -> unique code -> category.
   * @param {import('./dominio.js').ComandoTipoContrato} cmd
   * @param {number | null} excluirId
   */
  const validarTipo = (cmd, excluirId) => {
    const nombre = validarNombreTipo(cmd);
    if (repo.tipos.existeNombre(nombre, excluirId)) throw invalido('Ya existe un tipo de contrato con ese nombre');
    if (!enBlanco(cmd.codigo) && repo.tipos.existeCodigo(/** @type {string} */ (cmd.codigo), excluirId)) {
      throw invalido('Ya existe un tipo de contrato con ese código');
    }
    validarCategoriaTipo(cmd);
  };

  const tipos = {
    listar: () => repo.tipos.activos(),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.tipos.paginar(c),

    /** @param {number} id */
    obtener: (id) => cargarTipo(id),

    /** @param {import('./dominio.js').ComandoTipoContrato} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const t = transaccion(() => {
        validarTipo(cmd, null);
        const creado = repo.tipos.insertar(datosTipoContrato(cmd, true));
        auditor.registrar(ctx, { accion: `${R_TIPOS}.crear`, entidad: { tipo: R_TIPOS, id: creado.id }, despues: creado });
        return creado;
      });
      notificador.publicar(R_TIPOS);
      return t;
    },

    /** @param {number} id @param {import('./dominio.js').ComandoTipoContrato} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const t = transaccion(() => {
        const antes = cargarTipo(id);
        validarTipo(cmd, id);
        const despues = repo.tipos.actualizar(id, datosTipoContrato(cmd, false));
        auditor.registrar(ctx, { accion: `${R_TIPOS}.editar`, entidad: { tipo: R_TIPOS, id }, antes, despues });
        return despues;
      });
      notificador.publicar(R_TIPOS);
      return t;
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = cargarTipo(id);
        if (repo.matriz.porTipoContrato(id).length > 0) {
          throw conflicto('No se puede eliminar: el tipo de contrato tiene prestaciones asociadas');
        }
        repo.tipos.eliminar(id);
        auditor.registrar(ctx, { accion: `${R_TIPOS}.eliminar`, entidad: { tipo: R_TIPOS, id }, antes });
      });
      notificador.publicar(R_TIPOS);
    },
  };

  // ---- Benefits ----

  /**
   * Java order: name + legacy tipo -> unique name -> unique code -> new fields.
   * @param {import('./dominio.js').ComandoPrestacion} cmd
   * @param {number | null} excluirId
   */
  const validarPrestacionCompleta = (cmd, excluirId) => {
    const nombre = validarPrestacion(cmd);
    if (repo.prestaciones.existeNombre(nombre, excluirId)) throw invalido('Ya existe una prestación con ese nombre');
    if (!enBlanco(cmd.codigo) && repo.prestaciones.existeCodigo(/** @type {string} */ (cmd.codigo), excluirId)) {
      throw invalido('Ya existe una prestación con ese código');
    }
    validarCamposNuevosPrestacion(cmd);
  };

  const listaPrestaciones = {
    listar: () => repo.prestaciones.todas().map(vistaPrestacion),

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.prestaciones.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map(vistaPrestacion) };
    },

    /** @param {number} tipoContratoId */
    listarPorTipoContrato(tipoContratoId) {
      cargarTipo(tipoContratoId);
      return repo.prestaciones.porTipoContrato(tipoContratoId).map(vistaPrestacion);
    },

    /** @param {number} id */
    obtener: (id) => vistaPrestacion(cargarPrestacion(id)),

    /** @param {import('./dominio.js').ComandoPrestacion} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        validarPrestacionCompleta(cmd, null);
        const x = repo.prestaciones.insertar(datosPrestacion(cmd));
        auditor.registrar(ctx, { accion: `${R_PRESTACIONES}.crear`, entidad: { tipo: R_PRESTACIONES, id: x.id }, despues: x });
        return x;
      });
      notificador.publicar(R_PRESTACIONES);
      return vistaPrestacion(creada);
    },

    /** @param {number} id @param {import('./dominio.js').ComandoPrestacion} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = cargarPrestacion(id);
        validarPrestacionCompleta(cmd, id);
        const despues = repo.prestaciones.actualizar(id, datosPrestacion(cmd));
        auditor.registrar(ctx, { accion: `${R_PRESTACIONES}.editar`, entidad: { tipo: R_PRESTACIONES, id }, antes, despues });
        return despues;
      });
      notificador.publicar(R_PRESTACIONES);
      return vistaPrestacion(guardada);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = cargarPrestacion(id);
        repo.prestaciones.eliminar(id);
        auditor.registrar(ctx, { accion: `${R_PRESTACIONES}.eliminar`, entidad: { tipo: R_PRESTACIONES, id }, antes });
      });
      notificador.publicar(R_PRESTACIONES);
    },
  };

  // ---- Matrix ----

  /**
   * Java validarRelacion: both catalog rows must exist (404 with the persistence messages).
   * Java fails with a 500 on a null id; here a null id is simply "not found".
   * @param {import('./dominio.js').ComandoRelacion} cmd
   */
  const validarRelacion = (cmd) => {
    if (cmd.tipoContratoId == null || !repo.tipos.porId(cmd.tipoContratoId)) throw noEncontrado('Tipo de contrato no encontrado');
    if (cmd.prestacionId == null || !repo.prestaciones.porId(cmd.prestacionId)) throw noEncontrado('Prestación no encontrada');
    return { tipoContratoId: cmd.tipoContratoId, prestacionId: cmd.prestacionId };
  };

  const matriz = {
    /** @param {number | null} tipoContratoId */
    listar: (tipoContratoId) =>
      (tipoContratoId == null ? repo.matriz.todas() : repo.matriz.porTipoContrato(tipoContratoId)).map(vistaRelacion),

    /** @param {import('./dominio.js').ComandoRelacion} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const { tipoContratoId, prestacionId } = validarRelacion(cmd);
        validarOverride(cmd);
        if (repo.matriz.existePar(tipoContratoId, prestacionId)) throw invalido(RELACION_DUPLICADA);
        const r = repo.matriz.insertar(datosRelacion(cmd, tipoContratoId, prestacionId));
        auditor.registrar(ctx, { accion: `${R_MATRIZ}.crear`, entidad: { tipo: R_MATRIZ, id: r.id }, despues: r });
        return r;
      });
      notificador.publicar(R_PRESTACIONES);
      return vistaRelacion(creada);
    },

    /** @param {number} id @param {import('./dominio.js').ComandoRelacion} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = cargarRelacion(id);
        const { tipoContratoId, prestacionId } = validarRelacion(cmd);
        validarOverride(cmd);
        const mismoPar = antes.tipoContratoId === tipoContratoId && antes.prestacionId === prestacionId;
        if (!mismoPar && repo.matriz.existePar(tipoContratoId, prestacionId)) throw invalido(RELACION_DUPLICADA);
        const despues = repo.matriz.actualizar(id, datosRelacion(cmd, tipoContratoId, prestacionId));
        auditor.registrar(ctx, { accion: `${R_MATRIZ}.editar`, entidad: { tipo: R_MATRIZ, id }, antes, despues });
        return despues;
      });
      notificador.publicar(R_PRESTACIONES);
      return vistaRelacion(guardada);
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = cargarRelacion(id);
        repo.matriz.eliminar(id);
        auditor.registrar(ctx, { accion: `${R_MATRIZ}.eliminar`, entidad: { tipo: R_MATRIZ, id }, antes });
      });
      notificador.publicar(R_PRESTACIONES);
    },
  };

  // ---- Legal parameters ----

  const parametros = {
    listar: () => repo.parametros.todos(),

    /** @param {number} id */
    obtener: (id) => cargarParametro(id),

    /** @param {import('./dominio.js').ComandoParametro} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        const datos = validarParametro(cmd);
        if (repo.parametros.existeAnio(datos.anio)) throw invalido('Ya existe un parámetro legal para ese año');
        const x = repo.parametros.insertar(datos);
        auditor.registrar(ctx, { accion: `${R_PARAMETROS}.crear`, entidad: { tipo: R_PARAMETROS, id: x.id }, despues: x });
        return x;
      });
      notificador.publicar(R_PARAMETROS);
      return creado;
    },

    /**
     * Java does not re-check the year here: a year taken by another row fails on the unique
     * constraint (500), as in Java.
     * @param {number} id @param {import('./dominio.js').ComandoParametro} cmd @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = cargarParametro(id);
        const despues = repo.parametros.actualizar(id, validarParametro(cmd));
        auditor.registrar(ctx, { accion: `${R_PARAMETROS}.editar`, entidad: { tipo: R_PARAMETROS, id }, antes, despues });
        return despues;
      });
      notificador.publicar(R_PARAMETROS);
      return guardado;
    },

    /** @param {number} id @param {ContextoAuditoria} ctx */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = cargarParametro(id);
        if (antes.anio === anioActual()) {
          throw invalido('No es posible eliminar el parámetro legal del año en curso; edítelo en su lugar');
        }
        repo.parametros.eliminar(id);
        auditor.registrar(ctx, { accion: `${R_PARAMETROS}.eliminar`, entidad: { tipo: R_PARAMETROS, id }, antes });
      });
      notificador.publicar(R_PARAMETROS);
    },

    /** Java parametroVigente (used by contracts and the cost simulator). */
    vigente: () => elegirParametroVigente(repo.parametros.porAnio(anioActual()), repo.parametros.todos()),
  };

  return {
    tipos,
    prestaciones: listaPrestaciones,
    matriz,
    parametros,
    /**
     * Read-only lookups for the contracts module (wired in main.js).
     */
    consultas: {
      /** @param {number} id */
      tipoPorId: (id) => repo.tipos.porId(id),
      /** @param {number} tipoContratoId */
      lineasMatriz: (tipoContratoId) => repo.matriz.lineasConDetalle(tipoContratoId),
      parametroVigente: () => parametros.vigente(),
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosCatalogos>} CasosCatalogos */
