// @ts-check
// Project expenses and their categories. Every write is audited in the same transaction and
// published over SSE after commit. C4: DELETE of an expense voids it; DELETE of a category
// deactivates it (activo = false) so old expenses keep their category.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import {
  validarCategoria, validarGasto,
  NOMBRE_DUPLICADO, PROYECTO_NO_ENCONTRADO, CATEGORIA_NO_ENCONTRADA, CATEGORIA_INACTIVA,
} from './dominio.js';

/** @typedef {import('./dominio.js').CategoriaGasto} CategoriaGasto */
/** @typedef {import('./dominio.js').DatosCategoria} DatosCategoria */
/** @typedef {import('./dominio.js').ComandoCategoria} ComandoCategoria */
/** @typedef {import('./dominio.js').GastoProyecto} GastoProyecto */
/** @typedef {import('./dominio.js').DatosGasto} DatosGasto */
/** @typedef {import('./dominio.js').ComandoGasto} ComandoGasto */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('../../nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * Reads never return voided expenses.
 * @typedef {{
 *   existeProyecto: (id: number) => boolean,
 *   existeProveedor: (id: number) => boolean,
 *   categorias: {
 *     todos: () => CategoriaGasto[],
 *     porId: (id: number) => CategoriaGasto | null,
 *     existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *     insertar: (d: DatosCategoria) => CategoriaGasto,
 *     actualizar: (id: number, d: DatosCategoria) => CategoriaGasto,
 *   },
 *   gastos: {
 *     porProyecto: (proyectoId: number) => GastoProyecto[],
 *     porId: (id: number) => GastoProyecto | null,
 *     insertar: (d: DatosGasto, creadoEn: string) => GastoProyecto,
 *     actualizar: (id: number, d: DatosGasto) => GastoProyecto,
 *     anular: (id: number, a: Anulacion) => void,
 *   },
 * }} RepositorioGastos
 */

/**
 * @typedef {{
 *   repo: RepositorioGastos,
 *   reloj: { ahoraIso: () => string },
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const R_CATEGORIAS = 'categorias-gasto';
const R_GASTOS = 'gastos-proyecto';

/** @param {Puertos} p */
export const crearCasosGastosProyecto = ({ repo, reloj, transaccion, auditor, notificador }) => {
  /** @param {number} id */
  const obtenerCategoria = (id) => repo.categorias.porId(id) ?? (() => { throw noEncontrado(CATEGORIA_NO_ENCONTRADA); })();

  /** @param {number} id */
  const obtenerGasto = (id) => repo.gastos.porId(id) ?? (() => { throw noEncontrado('Gasto no encontrado'); })();

  /** @param {number} id */
  const verificarProyecto = (id) => {
    if (!repo.existeProyecto(id)) throw noEncontrado(PROYECTO_NO_ENCONTRADO);
  };

  /**
   * Project, category (active, unless it is the one the expense already had) and supplier.
   * @param {DatosGasto} d
   * @param {number | null} categoriaActualId
   */
  const verificarReferencias = (d, categoriaActualId) => {
    verificarProyecto(d.proyectoId);
    const categoria = obtenerCategoria(d.categoriaId);
    if (!categoria.activo && categoria.id !== categoriaActualId) throw invalido(CATEGORIA_INACTIVA);
    if (d.proveedorId != null && !repo.existeProveedor(d.proveedorId)) throw noEncontrado('Proveedor no encontrado');
  };

  /** @param {ContextoAuditoria} ctx @param {string} motivo @returns {Anulacion} */
  const anulacion = (ctx, motivo) => ({
    en: reloj.ahoraIso(),
    por: ctx.actor.username ?? (ctx.actor.usuarioId == null ? null : String(ctx.actor.usuarioId)),
    motivo,
  });

  const categorias = {
    listar: () => repo.categorias.todos(),

    /** @param {ComandoCategoria} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creada = transaccion(() => {
        const d = validarCategoria(cmd, null);
        if (repo.categorias.existeNombre(d.nombre, null)) throw conflicto(NOMBRE_DUPLICADO);
        const c = repo.categorias.insertar(d);
        auditor.registrar(ctx, { accion: `${R_CATEGORIAS}.crear`, entidad: { tipo: R_CATEGORIAS, id: c.id }, despues: c });
        return c;
      });
      notificador.publicar(R_CATEGORIAS);
      return creada;
    },

    /** @param {number} id @param {ComandoCategoria} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardada = transaccion(() => {
        const antes = obtenerCategoria(id);
        const d = validarCategoria(cmd, antes);
        if (repo.categorias.existeNombre(d.nombre, id)) throw conflicto(NOMBRE_DUPLICADO);
        const c = repo.categorias.actualizar(id, d);
        auditor.registrar(ctx, { accion: `${R_CATEGORIAS}.editar`, entidad: { tipo: R_CATEGORIAS, id }, antes, despues: c });
        return c;
      });
      notificador.publicar(R_CATEGORIAS);
      return guardada;
    },

    /** Deactivates (never deletes: expenses keep pointing to it). @param {number} id @param {ContextoAuditoria} ctx */
    desactivar(id, ctx) {
      transaccion(() => {
        const antes = obtenerCategoria(id);
        if (!antes.activo) return;
        const c = repo.categorias.actualizar(id, { nombre: antes.nombre, activo: false });
        auditor.registrar(ctx, { accion: `${R_CATEGORIAS}.desactivar`, entidad: { tipo: R_CATEGORIAS, id }, antes, despues: c });
      });
      notificador.publicar(R_CATEGORIAS);
    },
  };

  const gastos = {
    /** @param {number} proyectoId */
    porProyecto(proyectoId) {
      verificarProyecto(proyectoId);
      return repo.gastos.porProyecto(proyectoId);
    },

    /** @param {ComandoGasto} cmd @param {ContextoAuditoria} ctx */
    crear(cmd, ctx) {
      const creado = transaccion(() => {
        const d = validarGasto(cmd);
        verificarReferencias(d, null);
        const g = repo.gastos.insertar(d, reloj.ahoraIso());
        auditor.registrar(ctx, { accion: `${R_GASTOS}.crear`, entidad: { tipo: R_GASTOS, id: g.id }, despues: g });
        return g;
      });
      notificador.publicar(R_GASTOS);
      return creado;
    },

    /** @param {number} id @param {ComandoGasto} cmd @param {ContextoAuditoria} ctx */
    actualizar(id, cmd, ctx) {
      const guardado = transaccion(() => {
        const antes = obtenerGasto(id);
        const d = validarGasto(cmd);
        verificarReferencias(d, antes.categoria?.id ?? null);
        const g = repo.gastos.actualizar(id, d);
        auditor.registrar(ctx, { accion: `${R_GASTOS}.editar`, entidad: { tipo: R_GASTOS, id }, antes, despues: g });
        return g;
      });
      notificador.publicar(R_GASTOS);
      return guardado;
    },

    /** C4: voids the expense. @param {number} id @param {ContextoAuditoria} ctx */
    anular(id, ctx) {
      transaccion(() => {
        const antes = obtenerGasto(id);
        const a = anulacion(ctx, 'Anulado por el usuario');
        repo.gastos.anular(id, a);
        auditor.registrar(ctx, {
          accion: `${R_GASTOS}.anular`, entidad: { tipo: R_GASTOS, id }, antes,
          despues: { ...antes, anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo }, motivo: a.motivo,
        });
      });
      notificador.publicar(R_GASTOS);
    },
  };

  return { categorias, gastos };
};

/** @typedef {ReturnType<typeof crearCasosGastosProyecto>} CasosGastosProyecto */
