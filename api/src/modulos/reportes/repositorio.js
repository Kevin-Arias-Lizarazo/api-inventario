// @ts-check
// Read-only Drizzle adapter for the PDF reports (Java MaterialPersistencia/... listar + FacturaPersistencia).
// Lists in id order; voided documents excluded (C4). C6: the invoices report reads the purchases
// that carry prices (the purchase is the supplier invoice). The PDFs are for humans: every amount
// (stored in integer cents, C5) is converted to pesos here.
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { materiales, consumibles, epp, herramientas, compras, proveedores } from '#plataforma/db/esquema/index.js';
import { aPesos } from '#nucleo/dinero.js';

/** @typedef {import('./dominio.js').ProductoReporte} ProductoReporte */

/**
 * Last cost in cents -> pesos.
 * @template {{ ultimoCosto: number | null }} T
 * @param {T} p
 * @returns {T}
 */
const enPesos = (p) => ({ ...p, ultimoCosto: aPesos(p.ultimoCosto) });

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioReportes}
 */
export const crearRepositorioReportes = (bd) => ({
  materiales: () =>
    bd.select({ nombre: materiales.nombre, marca: materiales.marca, stock: materiales.stock, ultimoCosto: materiales.ultimoCostoCentavos })
      .from(materiales).orderBy(asc(materiales.id)).all().map(enPesos),

  // Java c.getStock().intValue(): BigDecimal truncated toward zero.
  consumibles: () =>
    bd.select({ nombre: consumibles.nombre, marca: consumibles.marca, stock: consumibles.stock, ultimoCosto: consumibles.ultimoCostoCentavos })
      .from(consumibles).orderBy(asc(consumibles.id)).all()
      .map((c) => enPesos({ ...c, stock: c.stock == null ? null : Math.trunc(c.stock) })),

  epp: () =>
    bd.select({ nombre: epp.nombre, marca: epp.marca, stock: epp.stock, ultimoCosto: epp.ultimoCostoCentavos })
      .from(epp).orderBy(asc(epp.id)).all().map(enPesos),

  herramientas: () =>
    bd.select({ nombre: herramientas.nombre, marca: herramientas.marca, stock: herramientas.cantidadTotal, ultimoCosto: herramientas.ultimoCostoCentavos })
      .from(herramientas).orderBy(asc(herramientas.id)).all().map(enPesos),

  facturas: () =>
    bd.select({ fecha: compras.fecha, numero: compras.numeroFactura, proveedorNombre: proveedores.nombre, totalCentavos: compras.totalCentavos })
      .from(compras)
      .leftJoin(proveedores, eq(compras.proveedorId, proveedores.id))
      .where(and(isNull(compras.anuladoEn), isNotNull(compras.totalCentavos)))
      .orderBy(asc(compras.id))
      .all()
      .map(({ totalCentavos, ...f }) => ({ ...f, total: aPesos(totalCentavos) })),
});
