// @ts-check
// Port of Java ProveedorAplicacion: every write is audited in the same transaction and
// published over SSE after commit.
import { conflicto, invalido, noEncontrado } from '#nucleo/errores.js';
import { crearDatosProveedor } from './dominio.js';

/** @typedef {import('./dominio.js').Proveedor} Proveedor */
/** @typedef {import('../../nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */

/**
 * @typedef {{
 *   listar: () => Proveedor[],
 *   paginar: (c: ConsultaPaginada) => import('../../nucleo/paginacion.js').Pagina<Proveedor>,
 *   porId: (id: number) => Proveedor | null,
 *   existeNombre: (nombre: string, excluirId: number | null) => boolean,
 *   insertar: (d: import('./dominio.js').DatosProveedor) => Proveedor,
 *   actualizar: (id: number, d: import('./dominio.js').DatosProveedor) => Proveedor,
 *   eliminar: (id: number) => void,
 *   tieneComprasOFacturas: (id: number) => boolean,
 * }} RepositorioProveedores
 */

/**
 * @typedef {{
 *   repo: RepositorioProveedores,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   notificador: import('../../nucleo/puertos.js').Notificador,
 * }} Puertos
 */

const RECURSO = 'proveedores';

/** @param {Puertos} p */
export const crearCasosProveedores = ({ repo, transaccion, auditor, notificador }) => {
  /** @param {number} id */
  const obtener = (id) => {
    const pr = repo.porId(id);
    if (!pr) throw noEncontrado('Proveedor no encontrado');
    return pr;
  };

  return {
    listar: () => repo.listar(),

    /** @param {ConsultaPaginada} c */
    paginar: (c) => repo.paginar(c),

    obtener,

    /**
     * @param {Parameters<typeof crearDatosProveedor>[0]} cmd
     * @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx
     */
    crear(cmd, ctx) {
      const datos = crearDatosProveedor(cmd);
      const creado = transaccion(() => {
        if (repo.existeNombre(datos.nombre, null)) throw invalido('Ya existe un proveedor con ese nombre');
        const pr = repo.insertar(datos);
        auditor.registrar(ctx, { accion: 'proveedores.crear', entidad: { tipo: RECURSO, id: pr.id }, despues: pr });
        return pr;
      });
      notificador.publicar(RECURSO);
      return creado;
    },

    /**
     * @param {number} id
     * @param {Parameters<typeof crearDatosProveedor>[0]} cmd
     * @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx
     */
    actualizar(id, cmd, ctx) {
      const antes = obtener(id);
      const datos = crearDatosProveedor(cmd);
      const guardado = transaccion(() => {
        if (repo.existeNombre(datos.nombre, id)) throw invalido('Ya existe un proveedor con ese nombre');
        const pr = repo.actualizar(id, datos);
        auditor.registrar(ctx, { accion: 'proveedores.editar', entidad: { tipo: RECURSO, id }, antes, despues: pr });
        return pr;
      });
      notificador.publicar(RECURSO);
      return guardado;
    },

    /**
     * @param {number} id
     * @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx
     */
    eliminar(id, ctx) {
      const antes = obtener(id);
      if (repo.tieneComprasOFacturas(id)) {
        throw conflicto('No se puede eliminar: el proveedor tiene compras o facturas asociadas');
      }
      transaccion(() => {
        repo.eliminar(id);
        auditor.registrar(ctx, { accion: 'proveedores.eliminar', entidad: { tipo: RECURSO, id }, antes });
      });
      notificador.publicar(RECURSO);
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosProveedores>} CasosProveedores */
