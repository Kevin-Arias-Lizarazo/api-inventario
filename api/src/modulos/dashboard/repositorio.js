// @ts-check
// Read-only Drizzle adapter for the dashboard. Voided invoices and purchases excluded (C4).
import { asc, isNull } from 'drizzle-orm';
import { materiales, consumibles, epp, herramientas, facturas, compras } from '#plataforma/db/esquema/index.js';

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

  facturas: () =>
    bd.select({ fecha: facturas.fecha, total: facturas.total }).from(facturas).where(isNull(facturas.anuladoEn)).orderBy(asc(facturas.id)).all(),

  fechasCompras: () =>
    bd.select({ fecha: compras.fecha }).from(compras).where(isNull(compras.anuladoEn)).orderBy(asc(compras.id)).all().map((c) => c.fecha),
});
