// @ts-check
// Read-only Drizzle adapter for the PDF reports (Java MaterialPersistencia/... listar + FacturaPersistencia).
// Lists in id order; voided invoices excluded (C4).
import { asc, eq, isNull } from 'drizzle-orm';
import { materiales, consumibles, epp, herramientas, facturas, proveedores } from '#plataforma/db/esquema/index.js';

/** @typedef {import('./dominio.js').ProductoReporte} ProductoReporte */

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioReportes}
 */
export const crearRepositorioReportes = (bd) => ({
  materiales: () =>
    bd.select({ nombre: materiales.nombre, marca: materiales.marca, stock: materiales.stock, ultimoCosto: materiales.ultimoCosto })
      .from(materiales).orderBy(asc(materiales.id)).all(),

  // Java c.getStock().intValue(): BigDecimal truncated toward zero.
  consumibles: () =>
    bd.select({ nombre: consumibles.nombre, marca: consumibles.marca, stock: consumibles.stock, ultimoCosto: consumibles.ultimoCosto })
      .from(consumibles).orderBy(asc(consumibles.id)).all()
      .map((c) => ({ ...c, stock: c.stock == null ? null : Math.trunc(c.stock) })),

  epp: () =>
    bd.select({ nombre: epp.nombre, marca: epp.marca, stock: epp.stock, ultimoCosto: epp.ultimoCosto })
      .from(epp).orderBy(asc(epp.id)).all(),

  herramientas: () =>
    bd.select({ nombre: herramientas.nombre, marca: herramientas.marca, stock: herramientas.cantidadTotal, ultimoCosto: herramientas.ultimoCosto })
      .from(herramientas).orderBy(asc(herramientas.id)).all(),

  facturas: () =>
    bd.select({ fecha: facturas.fecha, numero: facturas.numero, proveedorNombre: proveedores.nombre, total: facturas.total })
      .from(facturas)
      .leftJoin(proveedores, eq(facturas.proveedorId, proveedores.id))
      .where(isNull(facturas.anuladoEn))
      .orderBy(asc(facturas.id))
      .all(),
});
