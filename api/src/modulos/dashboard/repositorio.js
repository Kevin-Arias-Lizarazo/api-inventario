// @ts-check
// Read-only Drizzle adapter for the dashboard. Voided purchases excluded (C4). C6: the invoice
// spend is the sum of the purchase totals (cents; purchases without prices have no total).
// The inventory value uses the weighted average cost (0008, cents); a product without a known
// average (no cost row yet, or no priced purchase) falls back to its last cost (cents, 0009).
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  materiales, consumibles, epp, herramientas, compras,
  costosMateriales, costosConsumibles, costosEpp, costosHerramientas,
} from '#plataforma/db/esquema/index.js';

/**
 * Unit cost in integer cents: weighted average when known, else the last cost.
 * @param {any} costo cost table
 * @param {any} producto catalog table
 */
const costoUnitario = (costo, producto) =>
  sql`COALESCE(${costo.costoPromedioCentavos}, ${producto.ultimoCostoCentavos})`;

/** @param {unknown} v @returns {number | null} */
const numero = (v) => (v == null ? null : Number(v));

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @returns {import('./casos-de-uso.js').RepositorioDashboard}
 */
export const crearRepositorioDashboard = (bd) => ({
  materiales: () =>
    bd.select({ stock: materiales.stock, ultimoCosto: costoUnitario(costosMateriales, materiales) }).from(materiales)
      .leftJoin(costosMateriales, eq(costosMateriales.materialId, materiales.id))
      .orderBy(asc(materiales.id)).all()
      .map((m) => ({ stock: m.stock, ultimoCosto: numero(m.ultimoCosto) })),

  // Java c.getStock().intValue(): BigDecimal truncated toward zero.
  consumibles: () =>
    bd.select({ stock: consumibles.stock, ultimoCosto: costoUnitario(costosConsumibles, consumibles) }).from(consumibles)
      .leftJoin(costosConsumibles, eq(costosConsumibles.consumibleId, consumibles.id))
      .orderBy(asc(consumibles.id)).all()
      .map((c) => ({ stock: c.stock == null ? null : Math.trunc(c.stock), ultimoCosto: numero(c.ultimoCosto) })),

  epp: () =>
    bd.select({ stock: epp.stock, ultimoCosto: costoUnitario(costosEpp, epp) }).from(epp)
      .leftJoin(costosEpp, eq(costosEpp.eppId, epp.id))
      .orderBy(asc(epp.id)).all()
      .map((e) => ({ stock: e.stock, ultimoCosto: numero(e.ultimoCosto) })),

  herramientas: () =>
    bd.select({ stock: herramientas.cantidadTotal, ultimoCosto: costoUnitario(costosHerramientas, herramientas) }).from(herramientas)
      .leftJoin(costosHerramientas, eq(costosHerramientas.herramientaId, herramientas.id))
      .orderBy(asc(herramientas.id)).all()
      .map((h) => ({ stock: h.stock, ultimoCosto: numero(h.ultimoCosto) })),

  totalesCompras: () =>
    bd.select({ fecha: compras.fecha, totalCentavos: compras.totalCentavos }).from(compras)
      .where(and(isNull(compras.anuladoEn), isNotNull(compras.totalCentavos))).orderBy(asc(compras.id)).all(),

  fechasCompras: () =>
    bd.select({ fecha: compras.fecha }).from(compras).where(isNull(compras.anuladoEn)).orderBy(asc(compras.id)).all().map((c) => c.fecha),
});
