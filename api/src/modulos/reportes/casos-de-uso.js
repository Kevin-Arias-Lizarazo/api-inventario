// @ts-check
// Port of Java ReportePdfAplicacion: A4 landscape, 24pt margins, centered bold 14pt title,
// full-width bordered table (bold 9pt header, 8pt cells). Voided invoices are excluded (C4).
import { invalido } from '#nucleo/errores.js';
import {
  enRango, filaInventario, filaValor, filaFactura, filaAlerta, parseValor,
  ENCABEZADOS_INVENTARIO, ENCABEZADOS_FACTURAS, ENCABEZADOS_VALOR, ENCABEZADOS_ALERTAS,
} from './dominio.js';

/** @typedef {import('./dominio.js').ProductoReporte} ProductoReporte */
/** @typedef {import('./dominio.js').FacturaReporte} FacturaReporte */
/** @typedef {import('./dominio.js').AlertaReporte} AlertaReporte */

/**
 * @typedef {{
 *   materiales: () => ProductoReporte[],
 *   consumibles: () => ProductoReporte[],
 *   epp: () => ProductoReporte[],
 *   herramientas: () => ProductoReporte[],
 *   facturas: () => FacturaReporte[],
 * }} RepositorioReportes
 * Every list in id order (Java findAll). herramientas.stock = cantidad_total.
 */

/**
 * @typedef {{
 *   repo: RepositorioReportes,
 *   alertasReposicion: () => AlertaReporte[],
 *   pdf: import('#dependencias/contratos.js').GeneradorPdf,
 *   decimal: import('#dependencias/contratos.js').Decimal,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosReportes = ({ repo, alertasReposicion, pdf, decimal }) => {
  /** @param {string | number} v */
  const redondear = (v) => decimal.escalarMitadArriba(v, 0);
  /** @param {number} a @param {number} b */
  const multiplicar = (a, b) => decimal.multiplicar(a, b);

  /**
   * Java conDocumento + tabla.
   * @param {string} titulo @param {string[]} encabezados @param {() => string[][]} filas
   * @returns {Promise<Buffer>}
   */
  const documento = async (titulo, encabezados, filas) => {
    try {
      const doc = pdf.crear({ horizontal: true, margen: 24 });
      doc.titulo(titulo, { tamano: 14, espacioDespues: 12 });
      doc.tabla(encabezados, filas(), undefined, { bordes: true, tamanoEncabezado: 9, tamanoCelda: 8 });
      return await doc.terminar();
    } catch (e) {
      throw invalido(`No se pudo generar el PDF: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** Products in Java order: materials, consumables, PPE, tools. */
  const productos = () => /** @type {[string, ProductoReporte[]][]} */ ([
    ['MATERIAL', repo.materiales()],
    ['CONSUMIBLE', repo.consumibles()],
    ['EPP', repo.epp()],
    ['HERRAMIENTA', repo.herramientas()],
  ]);

  return {
    inventario: () =>
      documento('Inventario', ENCABEZADOS_INVENTARIO, () =>
        productos().flatMap(([tipo, lista]) => lista.map((p) => filaInventario(tipo, p, multiplicar, redondear)))),

    /**
     * @param {string | null | undefined} desde
     * @param {string | null | undefined} hasta
     */
    facturas: (desde, hasta) =>
      documento('Facturas', ENCABEZADOS_FACTURAS, () =>
        repo.facturas().filter((f) => enRango(f.fecha, desde, hasta)).map(filaFactura)),

    valorInventario: () =>
      documento('Valor del inventario', ENCABEZADOS_VALOR, () => {
        /** @type {string[][]} */
        const filas = [];
        let total = '0';
        for (const [tipo, lista] of productos()) {
          for (const p of lista) {
            const f = filaValor(tipo, p, multiplicar, redondear);
            total = decimal.sumar(total, parseValor(f[4]));
            filas.push(f);
          }
        }
        filas.push(['', 'TOTAL', '', '', redondear(total)]);
        return filas;
      }),

    alertasReposicion: () =>
      documento('Alertas de reposición', ENCABEZADOS_ALERTAS, () => alertasReposicion().map(filaAlerta)),
  };
};

/** @typedef {ReturnType<typeof crearCasosReportes>} CasosReportes */
