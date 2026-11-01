// @ts-check
// Read-only Drizzle adapter for the global search (Java *Persistencia.listar(), id order).
// Voided contracts and minutas are excluded (C4).
import { asc, eq, isNull } from 'drizzle-orm';
import {
  proyectos, proveedores, materiales, consumibles, epp, herramientas, contratos, minutas, empleados,
} from '#plataforma/db/esquema/index.js';

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioBusqueda}
 */
export const crearRepositorioBusqueda = (bd) => ({
  proyectos: () =>
    bd.select({ id: proyectos.id, nombre: proyectos.nombre, codigo: proyectos.codigo, cliente: proyectos.cliente })
      .from(proyectos).orderBy(asc(proyectos.id)).all(),

  proveedores: () =>
    bd.select({ id: proveedores.id, nombre: proveedores.nombre, telefono: proveedores.telefono, correo: proveedores.correo })
      .from(proveedores).orderBy(asc(proveedores.id)).all(),

  materiales: () =>
    bd.select({ id: materiales.id, nombre: materiales.nombre, marca: materiales.marca })
      .from(materiales).orderBy(asc(materiales.id)).all(),

  consumibles: () =>
    bd.select({ id: consumibles.id, nombre: consumibles.nombre, codigo: consumibles.codigo, marca: consumibles.marca })
      .from(consumibles).orderBy(asc(consumibles.id)).all(),

  epp: () =>
    bd.select({ id: epp.id, nombre: epp.nombre, marca: epp.marca })
      .from(epp).orderBy(asc(epp.id)).all(),

  herramientas: () =>
    bd.select({ id: herramientas.id, nombre: herramientas.nombre, codigo: herramientas.codigo, marca: herramientas.marca })
      .from(herramientas).orderBy(asc(herramientas.id)).all(),

  contratos: () =>
    bd.select({ id: contratos.id, empleadoId: empleados.id, empleadoNombre: empleados.nombre })
      .from(contratos)
      .leftJoin(empleados, eq(contratos.empleadoId, empleados.id))
      .where(isNull(contratos.anuladoEn))
      .orderBy(asc(contratos.id))
      .all(),

  minutas: () =>
    bd.select({
      id: minutas.id, fecha: minutas.fecha,
      empleadoId: empleados.id, empleadoNombre: empleados.nombre,
      proyectoId: proyectos.id, proyectoNombre: proyectos.nombre,
    })
      .from(minutas)
      .leftJoin(empleados, eq(minutas.empleadoId, empleados.id))
      .leftJoin(proyectos, eq(minutas.proyectoId, proyectos.id))
      .where(isNull(minutas.anuladoEn))
      .orderBy(asc(minutas.id))
      .all(),
});
