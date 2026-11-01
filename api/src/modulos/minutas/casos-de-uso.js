// @ts-check
// Port of Java MinutaAplicacion. C4: DELETE voids the minuta (204 as in Java); voided minutas
// leave every listing, lookup and the absence summary. Every write is audited in its
// transaction and published over SSE after commit.
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { paginaSegura, paginarLista, tamanoSeguro } from '#nucleo/paginacion.js';
import {
  exigirEmpleado, datosMinuta, filtrarMinutas, validarFechaParametro, diasDelRango, construirResumen,
} from './dominio.js';

/** @typedef {import('./dominio.js').Minuta} Minuta */
/** @typedef {import('./dominio.js').ComandoMinuta} ComandoMinuta */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */
/**
 * @template T
 * @typedef {import('../../nucleo/paginacion.js').Pagina<T>} Pagina
 */

/**
 * Reads never return voided rows (reference checks included: a voided row never blocks a delete).
 * @typedef {{
 *   todos: () => Minuta[],
 *   paginar: (c: ConsultaPaginada) => Pagina<Minuta>,
 *   recientes: (pagina: number, tamano: number) => Pagina<Minuta>,
 *   porId: (id: number) => Minuta | null,
 *   insertar: (d: import('./dominio.js').DatosMinuta) => Minuta,
 *   actualizar: (id: number, d: import('./dominio.js').DatosMinuta) => Minuta,
 *   anular: (id: number, a: Anulacion) => void,
 *   empleadoFechasEnRango: (desde: string, hasta: string, empleadoId: number | null) => { empleadoId: number, fecha: string }[],
 *   tieneProyecto: (proyectoId: number) => boolean,
 *   tieneEmpleado: (empleadoId: number) => boolean,
 * }} RepositorioMinutas
 */

/**
 * Employees (empleados module): lookup by id and the full list in Java todos() order.
 * @typedef {{
 *   porId: (id: number) => { id: number, nombre: string | null } | null,
 *   todos: () => { id: number, nombre: string | null }[],
 * }} PuertoEmpleados
 */

/**
 * @typedef {{
 *   repo: RepositorioMinutas,
 *   empleados: PuertoEmpleados,
 *   proyectos: { existe: (id: number) => boolean },
 *   contratos: { empleadoContratado: (empleadoId: number) => boolean },
 *   reloj: { ahoraIso: () => string },
 *   firmador: import('../../nucleo/puertos.js').FirmadorUrls,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const RECURSO = 'minutas';

/** @param {Puertos} p */
export const crearCasosMinutas = ({ repo, empleados, proyectos, contratos, reloj, firmador, transaccion, auditor, notificador }) => {
  /** @param {Minuta} m */
  const vista = (m) => ({
    id: m.id,
    hora: m.hora,
    fecha: m.fecha,
    empleado: m.empleado ? { ...m.empleado, fotoUrl: firmador.firmar(m.empleado.fotoUrl), contratado: null } : null,
    proyecto: m.proyecto,
  });

  /** @param {Pagina<Minuta>} pagina */
  const vistaPagina = (pagina) => ({ ...pagina, contenido: pagina.contenido.map(vista) });

  /** @param {number} id */
  const cargar = (id) => repo.porId(id) ?? (() => { throw noEncontrado('Minuta no encontrada'); })();

  /**
   * Java order: employee (required, exists) -> ACTIVO contract -> project (optional, exists).
   * @param {ComandoMinuta} cmd
   */
  const validar = (cmd) => {
    const empleadoId = exigirEmpleado(cmd);
    if (!empleados.porId(empleadoId)) throw invalido('Empleado no encontrado');
    if (!contratos.empleadoContratado(empleadoId)) throw invalido('El empleado no tiene un contrato activo');
    if (cmd.proyectoId != null && !proyectos.existe(cmd.proyectoId)) throw invalido('Proyecto no encontrado');
    return datosMinuta(cmd, empleadoId);
  };

  /** @param {ComandoMinuta} cmd @param {ContextoAuditoria} ctx */
  const crearEnTx = (cmd, ctx) => {
    const m = repo.insertar(validar(cmd));
    auditor.registrar(ctx, { accion: `${RECURSO}.crear`, entidad: { tipo: RECURSO, id: m.id }, despues: m });
    return m;
  };

  return {
    listar: () => repo.todos().map(vista),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => vistaPagina(repo.paginar(c)),

    /** @param {number | null} pagina @param {number | null} tamano */
    recientes: (pagina, tamano) => vistaPagina(repo.recientes(paginaSegura(pagina), tamanoSeguro(tamano))),

    /**
     * @param {{ fecha: string | null, empleadoId: number | null, q: string | null, orden: string }} filtros
     * @param {number | null} pagina
     * @param {number | null} tamano
     */
    filtradas: (filtros, pagina, tamano) => vistaPagina(paginarLista(filtrarMinutas(repo.todos(), filtros), pagina, tamano)),

    /**
     * Java resumenInasistencias.
     * @param {string | null | undefined} desde
     * @param {string | null | undefined} hasta
     * @param {number | null} empleadoId
     */
    resumenInasistencias(desde, hasta, empleadoId) {
      const d = validarFechaParametro(desde, 'desde');
      const h = validarFechaParametro(hasta, 'hasta');
      const dias = diasDelRango(d, h);
      /** @type {Map<number, Set<string>>} */
      const presentes = new Map();
      for (const f of repo.empleadoFechasEnRango(d, h, empleadoId)) {
        if (!presentes.has(f.empleadoId)) presentes.set(f.empleadoId, new Set());
        presentes.get(f.empleadoId)?.add(f.fecha);
      }
      /** @type {Map<number, string | null>} */
      const reportados = new Map();
      if (empleadoId != null) {
        const e = empleados.porId(empleadoId);
        if (!e) throw noEncontrado('Empleado no encontrado');
        reportados.set(e.id, e.nombre);
      } else {
        for (const e of empleados.todos()) reportados.set(e.id, e.nombre);
      }
      // Employees with minutas in the range that todos() did not return.
      for (const id of presentes.keys()) {
        if (!reportados.has(id)) reportados.set(id, empleados.porId(id)?.nombre ?? `Empleado #${id}`);
      }
      return construirResumen([...reportados].map(([id, nombre]) => ({ id, nombre })), presentes, dias);
    },

    /** @param {number} id */
    obtener: (id) => vista(cargar(id)),

    /** @param {ComandoMinuta} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const m = transaccion(() => crearEnTx(cmd, ctx));
      notificador.publicar(RECURSO);
      return vista(m);
    },

    /**
     * Java crearLote: all or nothing, one SSE event.
     * @param {ComandoMinuta[]} lista @param {ContextoAuditoria} ctx
     */
    crearLote(lista, ctx) {
      if (lista.length === 0) throw invalido('No hay minutas para registrar');
      const creadas = transaccion(() => {
        for (const cmd of lista) crearEnTx(cmd, ctx);
        return lista.length;
      });
      notificador.publicar(RECURSO);
      return { creadas };
    },

    /** @param {number} id @param {ComandoMinuta} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const m = transaccion(() => {
        const antes = cargar(id);
        const despues = repo.actualizar(id, validar(cmd));
        auditor.registrar(ctx, { accion: `${RECURSO}.editar`, entidad: { tipo: RECURSO, id }, antes, despues });
        return despues;
      });
      notificador.publicar(RECURSO);
      return vista(m);
    },

    /** C4 replacement of Java eliminar. @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = cargar(id);
        const a = {
          en: reloj.ahoraIso(),
          por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
          motivo: 'Anulado por el usuario',
        };
        repo.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${RECURSO}.anular`, entidad: { tipo: RECURSO, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      notificador.publicar(RECURSO);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosMinutas>} CasosMinutas */
