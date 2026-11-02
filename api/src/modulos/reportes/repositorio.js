// @ts-check
// Read-only Drizzle adapter for the PDF reports (Java MaterialPersistencia/... listar + FacturaPersistencia).
// Lists in id order; voided documents excluded (C4). C6: the invoices report reads the purchases
// that carry prices (the purchase is the supplier invoice); cents are converted to pesos here.
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { materiales, consumibles, epp, herramientas, compras, proveedores } from '#plataforma/db/esquema/index.js';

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
    bd.select({ fecha: compras.fecha, numero: compras.numeroFactura, proveedorNombre: proveedores.nombre, totalCentavos: compras.totalCentavos })
      .from(compras)
      .leftJoin(proveedores, eq(compras.proveedorId, proveedores.id))
      .where(and(isNull(compras.anuladoEn), isNotNull(compras.totalCentavos)))
      .orderBy(asc(compras.id))
      .all()
      .map(({ totalCentavos, ...f }) => ({ ...f, total: totalCentavos == null ? null : totalCentavos / 100 })),
});
