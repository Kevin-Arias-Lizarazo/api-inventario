// @ts-check
// Port of Java DashboardAplicacion. Sums use the Decimal port; voided purchases are excluded
// (C4). C6: gastoFacturasRango = sum of the purchase totals in range (stored in cents).
// Alert counts come from the inventario module through ports.
import { DIAS_VENCIMIENTO, enRango, totalizarCategoria } from './dominio.js';

/** @typedef {import('./dominio.js').ProductoDashboard} ProductoDashboard */
/** @typedef {import('./dominio.js').ResumenDashboard} ResumenDashboard */
/** @typedef {import('./dominio.js').CategoriaDashboard} CategoriaDashboard */

/**
 * @typedef {{
 *   materiales: () => ProductoDashboard[],
 *   consumibles: () => ProductoDashboard[],
 *   epp: () => ProductoDashboard[],
 *   herramientas: () => ProductoDashboard[],
 *   totalesCompras: () => { fecha: string | null, totalCentavos: number | null }[],
 *   fechasCompras: () => (string | null)[],
 * }} RepositorioDashboard
 */

/**
 * @typedef {{
 *   repo: RepositorioDashboard,
 *   contarAlertasReposicion: () => number,
 *   contarVencimientosEpp: (dias: number) => number,
 *   decimal: import('#dependencias/contratos.js').Decimal,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosDashboard = ({ repo, contarAlertasReposicion, contarVencimientosEpp, decimal }) => ({
  /**
   * GET /api/dashboard?desde=&hasta=
   * @param {string | null | undefined} desde
   * @param {string | null | undefined} hasta
   * @returns {ResumenDashboard}
   */
  resumen(desde, hasta) {
    /** @param {string | number} a @param {string | number} b */
    const sumar = (a, b) => decimal.sumar(a, b);
    /** @param {number} a @param {number} b */
    const multiplicar = (a, b) => decimal.multiplicar(a, b);

    /** @type {[CategoriaDashboard, ProductoDashboard[]][]} */
    const categorias = [
      ['MATERIAL', repo.materiales()],
      ['CONSUMIBLE', repo.consumibles()],
      ['EPP', repo.epp()],
      ['HERRAMIENTA', repo.herramientas()],
    ];
    let valor = '0';
    let sinCosto = 0;
    let total = 0;
    const valorPorCategoria = categorias.map(([tipo, lista]) => {
      const t = totalizarCategoria(lista, sumar, multiplicar);
      valor = sumar(valor, t.valor);
      sinCosto += t.sinCosto;
      total += t.cantidad;
      return { tipo, cantidad: t.cantidad, valor: decimal.aNumero(t.valor) };
    });

    let gastoCentavos = '0';
    for (const c of repo.totalesCompras()) {
      if (enRango(c.fecha, desde, hasta)) gastoCentavos = sumar(gastoCentavos, c.totalCentavos ?? 0);
    }
    const gasto = decimal.dividir(gastoCentavos, 100, 2);
    const comprasRango = repo.fechasCompras().filter((fecha) => enRango(fecha, desde, hasta)).length;

    return {
      valorInventario: decimal.aNumero(valor),
      productosSinCosto: sinCosto,
      alertasReposicion: contarAlertasReposicion(),
      alertasVencimientoEpp: contarVencimientosEpp(DIAS_VENCIMIENTO),
      totalProductos: total,
      gastoFacturasRango: decimal.aNumero(gasto),
      comprasRango,
      valorPorCategoria,
    };
  },
});

/** @typedef {ReturnType<typeof crearCasosDashboard>} CasosDashboard */
