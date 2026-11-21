// @ts-check
// Dashboard summary (Java DashboardAplicacion + ResumenDashboard). Money in integer cents (C5).

/** @typedef {'MATERIAL' | 'CONSUMIBLE' | 'EPP' | 'HERRAMIENTA'} CategoriaDashboard */

/**
 * @typedef {{ stock: number | null, ultimoCosto: number | null }} ProductoDashboard
 * ultimoCosto: unit cost in cents (weighted average, else last cost).
 * stock: int as Java reads it (consumables truncated; tools use cantidad_total).
 */

/** @typedef {{ tipo: CategoriaDashboard, cantidad: number, valor: number }} ValorCategoria */

/**
 * Field order = Java getter order (Jackson).
 * @typedef {{
 *   valorInventario: number,
 *   productosSinCosto: number,
 *   alertasReposicion: number,
 *   alertasVencimientoEpp: number,
 *   totalProductos: number,
 *   gastoFacturasRango: number,
 *   comprasRango: number,
 *   valorPorCategoria: ValorCategoria[],
 * }} ResumenDashboard
 */

/** Java uses a 30-day window for the PPE expiry count. */
export const DIAS_VENCIMIENTO = 30;

/**
 * Java fecha range filter on ISO strings (lexicographic compare; blank bounds ignored).
 * @param {string | null} fecha
 * @param {string | null | undefined} desde
 * @param {string | null | undefined} hasta
 */
export const enRango = (fecha, desde, hasta) => {
  if (fecha == null) return false;
  if (desde != null && desde.trim() !== '' && fecha < desde) return false;
  if (hasta != null && hasta.trim() !== '' && fecha > hasta) return false;
  return true;
};

/**
 * Per-category totals: products with stock > 0 and no cost count as "sin costo".
 * @param {ProductoDashboard[]} lista
 * @param {(a: string | number, b: string | number) => string} sumar
 * @param {(a: number, b: number) => string} multiplicar
 * @returns {{ cantidad: number, valor: string, sinCosto: number }}
 */
export const totalizarCategoria = (lista, sumar, multiplicar) => {
  let valor = '0';
  let sinCosto = 0;
  for (const p of lista) {
    const st = p.stock ?? 0;
    if (p.ultimoCosto == null) {
      if (st > 0) sinCosto++;
    } else {
      valor = sumar(valor, multiplicar(st, p.ultimoCosto));
    }
  }
  return { cantidad: lista.length, valor, sinCosto };
};
