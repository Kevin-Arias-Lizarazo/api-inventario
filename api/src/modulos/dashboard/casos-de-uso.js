// @ts-check
// Port of Java DashboardAplicacion. Sums use the Decimal port; voided invoices and purchases
// are excluded (C4). Alert counts come from the inventario module through ports.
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
 *   facturas: () => { fecha: string | null, total: number | null }[],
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

    let gasto = '0';
    for (const f of repo.facturas()) {
      if (enRango(f.fecha, desde, hasta)) gasto = sumar(gasto, f.total ?? 0);
    }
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
