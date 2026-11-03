// @ts-check
// Port of Java ProyectoAplicacion: every write is audited in the same transaction and
// published over SSE after commit.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import {
  codigoProyecto, crearDatosProyecto, filtrarPorEstado, finalizarProyecto, resolverEstado, validarNombre,
} from './dominio.js';

/** @typedef {import('./dominio.js').Proyecto} Proyecto */
/** @typedef {import('./dominio.js').DatosProyecto} DatosProyecto */
/** @typedef {import('./dominio.js').ComandoProyecto} ComandoProyecto */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * @typedef {{
 *   listar: () => Proyecto[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<Proyecto>,
 *   porId: (id: number) => Proyecto | null,
 *   existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *   insertar: (d: DatosProyecto) => Proyecto,
 *   actualizar: (id: number, d: DatosProyecto) => Proyecto,
 *   eliminar: (id: number) => void,
 * }} RepositorioProyectos
 */

/**
 * @typedef {{
 *   repo: RepositorioProyectos,
 *   tieneMinutas: (proyectoId: number) => boolean,
 *   tieneGastos: (proyectoId: number) => boolean,
 *   hoyLocal: () => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 * tieneMinutas: provided by main.js (minutas belong to the personal module).
 */

const RECURSO = 'proyectos';

/** @param {Puertos} p */
export const crearCasosProyectos = ({ repo, tieneMinutas, tieneGastos, hoyLocal, transaccion, auditor, notificador }) => {
  /** @param {number} id */
  const obtener = (id) => {
    const pr = repo.porId(id);
    if (!pr) throw noEncontrado('Proyecto no encontrado');
    return pr;
  };

  /**
   * Java order: name required -> unique name -> state.
   * @param {ComandoProyecto} cmd
   * @param {number | null} excluirId
   * @param {string | null} codigo
   */
  const validar = (cmd, excluirId, codigo) => {
    const nombre = validarNombre(cmd);
    if (repo.existeNombre(nombre, excluirId)) throw invalido('Ya existe un proyecto con ese nombre');
    resolverEstado(cmd.estado);
    return crearDatosProyecto(cmd, codigo);
  };

  return {
    /** @param {string | null | undefined} estado */
    listar: (estado) => filtrarPorEstado(repo.listar(), estado),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.paginar(c),

    obtener,

    /**
     * @param {ComandoProyecto} cmd
     * @param {ContextoAuditoria} ctx
     */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        const datos = validar(cmd, null, null);
        const insertado = repo.insertar(datos);
        const pr = repo.actualizar(insertado.id, { ...datos, codigo: codigoProyecto(insertado.id) });
        auditor.registrar(ctx, { accion: 'proyectos.crear', entidad: { tipo: RECURSO, id: pr.id }, despues: pr });
        return pr;
      });
      notificador.publicar(RECURSO);
      return creado;
    },

    /**
     * @param {number} id
     * @param {ComandoProyecto} cmd
     * @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = obtener(id);
        const datos = validar(cmd, id, antes.codigo);
        const pr = repo.actualizar(id, datos);
        auditor.registrar(ctx, { accion: 'proyectos.editar', entidad: { tipo: RECURSO, id }, antes, despues: pr });
        return pr;
      });
      notificador.publicar(RECURSO);
      return guardado;
    },

    /**
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    finalizar(id, ctx) {
      const guardado = transaccion(() => {
        const antes = obtener(id);
        const pr = repo.actualizar(id, finalizarProyecto(antes, hoyLocal()));
        auditor.registrar(ctx, { accion: 'proyectos.finalizar', entidad: { tipo: RECURSO, id }, antes, despues: pr });
        return pr;
      });
      notificador.publicar(RECURSO);
      return guardado;
    },

    /**
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = obtener(id);
        if (tieneMinutas(id)) throw conflicto('No se puede eliminar: el proyecto tiene minutas asociadas');
        if (tieneGastos(id)) throw conflicto('No se puede eliminar: el proyecto tiene gastos asociados');
        repo.eliminar(id);
        auditor.registrar(ctx, { accion: 'proyectos.eliminar', entidad: { tipo: RECURSO, id }, antes });
      });
      notificador.publicar(RECURSO);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosProyectos>} CasosProyectos */
