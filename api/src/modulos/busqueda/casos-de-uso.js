// @ts-check
// Port of Java BusquedaAplicacion. Voided contracts and minutas are not searched (C4).
import { normalizar, coincide, conCodigo, etiquetaMinuta, consultaVacia } from './dominio.js';

/** @typedef {import('./dominio.js').ResultadoBusqueda} ResultadoBusqueda */

/**
 * @typedef {{
 *   proyectos: () => { id: number, nombre: string | null, codigo: string | null, cliente: string | null }[],
 *   proveedores: () => { id: number, nombre: string | null, telefono: string | null, correo: string | null }[],
 *   materiales: () => { id: number, nombre: string | null, marca: string | null }[],
 *   consumibles: () => { id: number, nombre: string | null, codigo: string | null, marca: string | null }[],
 *   epp: () => { id: number, nombre: string | null, marca: string | null }[],
 *   herramientas: () => { id: number, nombre: string | null, codigo: string | null, marca: string | null }[],
 *   contratos: () => { id: number, empleadoId: number | null, empleadoNombre: string | null }[],
 *   minutas: () => {
 *     id: number, fecha: string | null, empleadoId: number | null, empleadoNombre: string | null,
 *     proyectoId: number | null, proyectoNombre: string | null,
 *   }[],
 * }} RepositorioBusqueda
 * empleadoId/proyectoId are the joined row ids (null when the relation is missing).
 */

/** @param {{ repo: RepositorioBusqueda }} p */
export const crearCasosBusqueda = ({ repo }) => ({
  /**
   * GET /api/buscar?q=
   * @param {string | null | undefined} q
   * @returns {ResultadoBusqueda[]}
   */
  buscar(q) {
    if (consultaVacia(q)) return [];
    const c = normalizar(q);
    /** @type {ResultadoBusqueda[]} */
    const r = [];

    for (const p of repo.proyectos()) {
      if (coincide(c, p.nombre, p.codigo, p.cliente)) r.push({ recurso: 'proyecto', id: p.id, etiqueta: conCodigo(p.nombre, p.codigo) });
    }
    for (const p of repo.proveedores()) {
      if (coincide(c, p.nombre, p.telefono, p.correo)) r.push({ recurso: 'proveedor', id: p.id, etiqueta: p.nombre });
    }
    for (const m of repo.materiales()) {
      if (coincide(c, m.nombre, m.marca)) r.push({ recurso: 'material', id: m.id, etiqueta: m.nombre });
    }
    for (const x of repo.consumibles()) {
      if (coincide(c, x.nombre, x.codigo, x.marca)) r.push({ recurso: 'consumible', id: x.id, etiqueta: conCodigo(x.nombre, x.codigo) });
    }
    for (const e of repo.epp()) {
      if (coincide(c, e.nombre, e.marca)) r.push({ recurso: 'epp', id: e.id, etiqueta: e.nombre });
    }
    for (const h of repo.herramientas()) {
      if (coincide(c, h.nombre, h.codigo, h.marca)) r.push({ recurso: 'herramienta', id: h.id, etiqueta: conCodigo(h.nombre, h.codigo) });
    }
    for (const k of repo.contratos()) {
      if (k.empleadoId != null && coincide(c, k.empleadoNombre)) {
        r.push({ recurso: 'contrato', id: k.id, etiqueta: `Contrato de ${k.empleadoNombre}` });
      }
    }
    for (const m of repo.minutas()) {
      const empleado = m.empleadoId == null ? '' : m.empleadoNombre;
      const proyecto = m.proyectoId == null ? '' : (m.proyectoNombre ?? '');
      if (coincide(c, empleado, proyecto)) {
        r.push({ recurso: 'minuta', id: m.id, etiqueta: etiquetaMinuta(empleado, proyecto, m.fecha ?? '') });
      }
    }
    return r;
  },
});

/** @typedef {ReturnType<typeof crearCasosBusqueda>} CasosBusqueda */
