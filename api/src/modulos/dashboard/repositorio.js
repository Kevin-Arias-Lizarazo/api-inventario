// @ts-check
// Read-only Drizzle adapter for the dashboard. Voided purchases excluded (C4). C6: the invoice
// spend is the sum of the purchase totals (cents; purchases without prices have no total).
import { and, asc, isNotNull, isNull } from 'drizzle-orm';
import { materiales, consumibles, epp, herramientas, compras } from '#plataforma/db/esquema/index.js';

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioDashboard}
 */
export const crearRepositorioDashboard = (bd) => ({
  materiales: () =>
    bd.select({ stock: materiales.stock, ultimoCosto: materiales.ultimoCosto }).from(materiales).orderBy(asc(materiales.id)).all(),

  // Java c.getStock().intValue(): BigDecimal truncated toward zero.
  consumibles: () =>
    bd.select({ stock: consumibles.stock, ultimoCosto: consumibles.ultimoCosto }).from(consumibles).orderBy(asc(consumibles.id)).all()
      .map((c) => ({ stock: c.stock == null ? null : Math.trunc(c.stock), ultimoCosto: c.ultimoCosto })),

  epp: () =>
    bd.select({ stock: epp.stock, ultimoCosto: epp.ultimoCosto }).from(epp).orderBy(asc(epp.id)).all(),

  herramientas: () =>
    bd.select({ stock: herramientas.cantidadTotal, ultimoCosto: herramientas.ultimoCosto }).from(herramientas).orderBy(asc(herramientas.id)).all(),

  totalesCompras: () =>
    bd.select({ fecha: compras.fecha, totalCentavos: compras.totalCentavos }).from(compras)
      .where(and(isNull(compras.anuladoEn), isNotNull(compras.totalCentavos))).orderBy(asc(compras.id)).all(),

  fechasCompras: () =>
    bd.select({ fecha: compras.fecha }).from(compras).where(isNull(compras.anuladoEn)).orderBy(asc(compras.id)).all().map((c) => c.fecha),
});
