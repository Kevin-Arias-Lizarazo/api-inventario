// @ts-check
// Port of Java EmpleadoAplicacion and EquipamientoAplicacion. Every write is audited in the
// same transaction and published over SSE after commit. File URLs are stored normalized and
// returned signed (C1).
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import { codigoEmpleado, crearDatosEmpleado, filtrarEmpleados, validarNombre } from './dominio.js';

/** @typedef {import('./dominio.js').Empleado} Empleado */
/** @typedef {import('./dominio.js').EmpleadoVista} EmpleadoVista */
/** @typedef {import('./dominio.js').DatosEmpleado} DatosEmpleado */
/** @typedef {import('./dominio.js').ComandoEmpleado} ComandoEmpleado */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * @typedef {{
 *   todos: () => Empleado[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<Empleado>,
 *   porId: (id: number) => Empleado | null,
 *   existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *   insertar: (d: DatosEmpleado) => Empleado,
 *   actualizar: (id: number, d: DatosEmpleado) => Empleado,
 *   eliminar: (id: number) => void,
 * }} RepositorioEmpleados
 */

/**
 * Contracts live in the personal module (Java ContratoPersistencia). "Contratado" means at
 * least one contract in state ACTIVO.
 * @typedef {{
 *   empleadosContratados: () => number[],
 *   empleadoContratado: (empleadoId: number) => boolean,
 *   tieneContratos: (empleadoId: number) => boolean,
 * }} PuertoContratos
 */

/**
 * Java EmpleadoPersistencia.tieneReferencias: minutas, entregas de ropa/EPP, asignaciones de herramientas.
 * @typedef {{ tieneReferencias: (empleadoId: number) => boolean }} PuertoReferencias
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, descripcion: string | null,
 *   stock: number | null, ultimoCosto: number | null, stockMinimo: number | null,
 *   fechaVencimiento: string | null, fotoUrl: string | null,
 * }} EppResumen
 */

/**
 * cantidadAsignada / cantidadDisponible are not filled by Java's Mapeador here: always null.
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, codigo: string | null,
 *   descripcion: string | null, fotoUrl: string | null, cantidadTotal: number | null,
 *   cantidadDanada: number | null, cantidadPerdida: number | null,
 *   cantidadAsignada: null, cantidadDisponible: null,
 *   ultimoCosto: number | null, stockMinimo: number | null,
 * }} HerramientaResumen
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, observacion: string | null, fotoUrl: string | null,
 *   firmaUrl: string | null, fechaVencimiento: string | null, epp: EppResumen | null,
 * }} EntregaEppFila
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, fotoUrl: string | null, firmaUrl: string | null,
 *   observacion: string | null,
 * }} EntregaRopaFila
 */

/**
 * @typedef {{
 *   id: number, lugar: string | null, fecha: string | null, devuelta: boolean | null,
 *   fechaDevolucion: string | null, herramienta: HerramientaResumen | null, cantidad: number | null,
 * }} AsignacionHerramientaFila
 */

/**
 * Read-only view of what an employee holds (tables owned by other modules).
 * @typedef {{
 *   entregasEpp: (empleadoId: number) => EntregaEppFila[],
 *   entregasRopa: (empleadoId: number) => EntregaRopaFila[],
 *   asignacionesHerramientas: (empleadoId: number) => AsignacionHerramientaFila[],
 * }} PuertoEquipamiento
 */

/**
 * @typedef {{
 *   repo: RepositorioEmpleados,
 *   contratos: PuertoContratos,
 *   referencias: PuertoReferencias,
 *   equipamiento: PuertoEquipamiento,
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const RECURSO = 'empleados';

/** @param {Puertos} p */
export const crearCasosEmpleados = ({ repo, contratos, referencias, equipamiento, firmador, transaccion, auditor, notificador }) => {
  /**
   * Serialized view: signed photo URL plus the transient `contratado` flag.
   * @param {Empleado} e
   * @param {boolean | null} contratado
   * @returns {EmpleadoVista}
   */
  const vista = (e, contratado) => ({ ...e, fotoUrl: firmador.firmar(e.fotoUrl), contratado });

  /** @param {number} id */
  const cargar = (id) => {
    const e = repo.porId(id);
    if (!e) throw noEncontrado('Empleado no encontrado');
    return e;
  };

  /**
   * Java order: name required -> unique name.
   * @param {ComandoEmpleado} cmd
   * @param {number | null} excluirId
   * @param {string | null} codigo
   */
  const validar = (cmd, excluirId, codigo) => {
    const nombre = validarNombre(cmd);
    if (repo.existeNombre(nombre, excluirId)) throw invalido('Ya existe un empleado con ese nombre');
    return crearDatosEmpleado(cmd, codigo, firmador.normalizar(cmd.fotoUrl));
  };

  return {
    /**
     * @param {string | null | undefined} q
     * @param {boolean} soloContratados
     */
    listar(q, soloContratados) {
      const contratados = new Set(contratos.empleadosContratados());
      const lista = repo.todos().map((e) => vista(e, contratados.has(e.id)));
      return filtrarEmpleados(lista, q, soloContratados);
    },

    /** @param {ConsultaPaginada} c */
    paginar(c) {
      const pagina = repo.paginar(c);
      return { ...pagina, contenido: pagina.contenido.map((e) => vista(e, null)) };
    },

    /** @param {number} id */
    obtener(id) {
      const e = cargar(id);
      return vista(e, contratos.empleadoContratado(id));
    },

    /**
     * @param {ComandoEmpleado} cmd
     * @param {ContextoAuditoria} ctx
     */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        const datos = validar(cmd, null, null);
        const insertado = repo.insertar(datos);
        const e = repo.actualizar(insertado.id, { ...datos, codigo: codigoEmpleado(insertado.id) });
        auditor.registrar(ctx, { accion: 'empleados.crear', entidad: { tipo: RECURSO, id: e.id }, despues: e });
        return e;
      });
      notificador.publicar(RECURSO);
      return vista(creado, null);
    },

    /**
     * @param {number} id
     * @param {ComandoEmpleado} cmd
     * @param {ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = cargar(id);
        const datos = validar(cmd, id, antes.codigo);
        const e = repo.actualizar(id, datos);
        auditor.registrar(ctx, { accion: 'empleados.editar', entidad: { tipo: RECURSO, id }, antes, despues: e });
        return e;
      });
      notificador.publicar(RECURSO);
      return vista(guardado, null);
    },

    /**
     * @param {number} id
     * @param {ContextoAuditoria} ctx
     */
    eliminar(id, ctx) {
      transaccion(() => {
        const antes = cargar(id);
        if (referencias.tieneReferencias(id) || contratos.tieneContratos(id)) {
          throw conflicto('No se puede eliminar: el empleado tiene registros asociados');
        }
        repo.eliminar(id);
        auditor.registrar(ctx, { accion: 'empleados.eliminar', entidad: { tipo: RECURSO, id }, antes });
      });
      notificador.publicar(RECURSO);
    },

    /**
     * Java EquipamientoAplicacion.equipamientoEmpleado. Java loads the employee straight from
     * persistence, so `contratado` is null both at the top level and inside each entry.
     * @param {number} id
     */
    equipamiento(id) {
      const empleado = vista(cargar(id), null);
      return {
        empleado,
        entregasEpp: equipamiento.entregasEpp(id).map((x) => ({
          ...x,
          fotoUrl: firmador.firmar(x.fotoUrl),
          firmaUrl: firmador.firmar(x.firmaUrl),
          empleado,
          epp: x.epp ? { ...x.epp, fotoUrl: firmador.firmar(x.epp.fotoUrl) } : null,
        })),
        entregasRopa: equipamiento.entregasRopa(id).map((x) => ({
          ...x,
          fotoUrl: firmador.firmar(x.fotoUrl),
          firmaUrl: firmador.firmar(x.firmaUrl),
          empleado,
        })),
        asignacionesHerramientas: equipamiento.asignacionesHerramientas(id).map((x) => ({
          ...x,
          empleado,
          herramienta: x.herramienta ? { ...x.herramienta, fotoUrl: firmador.firmar(x.herramienta.fotoUrl) } : null,
        })),
      };
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosEmpleados>} CasosEmpleados */
