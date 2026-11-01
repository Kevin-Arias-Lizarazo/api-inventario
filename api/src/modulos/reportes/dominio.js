// @ts-check
// PDF report content (Java ReportePdfAplicacion): same titles, columns and cell texts.
// Number formatting is injected (`redondear`) because money math goes through the Decimal port.

/**
 * @typedef {{ nombre: string | null, marca: string | null, stock: number | null, ultimoCosto: number | null }} ProductoReporte
 * stock: already an int as Java reads it (consumables truncated with BigDecimal.intValue()).
 */

/** @typedef {{ fecha: string | null, numero: string | null, proveedorNombre: string | null, total: number | null }} FacturaReporte */

/**
 * @typedef {{ tipo: string | null, nombre: string | null, marca: string | null, stock: number | null, stockMinimo: number | null }} AlertaReporte
 */

/** @typedef {{ titulo: string, encabezados: string[], filas: string[][] }} Reporte */

/**
 * Java String.format("%.0f", x): HALF_UP to an integer, plain digits.
 * @typedef {(valor: string | number) => string} Redondear
 */

/** @param {string | null | undefined} s */
export const n = (s) => (s == null ? '' : s);

/**
 * Java Double.toString (String.valueOf(double)): "12345.0", "0.5", "1.2345E7".
 * @param {number} x
 */
export const dobleJava = (x) => {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x > 0 ? 'Infinity' : '-Infinity';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const abs = Math.abs(x);
  if (abs >= 1e-3 && abs < 1e7) {
    const s = String(x);
    return s.includes('.') ? s : `${s}.0`;
  }
  const [mantisa, exponente] = x.toExponential().split('e');
  return `${mantisa.includes('.') ? mantisa : `${mantisa}.0`}E${Number(exponente)}`;
};

/**
 * Java String.valueOf(Object) for BigDecimal alert values ("null" when absent).
 * @param {number | null} x
 */
export const valorTexto = (x) => (x == null ? 'null' : String(x));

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
 * Java filaInv.
 * @param {string} tipo @param {ProductoReporte} p @param {(a: number, b: number) => string} multiplicar
 * @param {Redondear} redondear
 */
export const filaInventario = (tipo, p, multiplicar, redondear) => {
  const st = p.stock ?? 0;
  const c = p.ultimoCosto;
  return [tipo, n(p.nombre), n(p.marca), String(st), c == null ? '' : redondear(c), c == null ? '' : redondear(multiplicar(st, c))];
};

/**
 * Java filaValor.
 * @param {string} tipo @param {ProductoReporte} p @param {(a: number, b: number) => string} multiplicar
 * @param {Redondear} redondear
 */
export const filaValor = (tipo, p, multiplicar, redondear) => {
  const st = p.stock ?? 0;
  const c = p.ultimoCosto;
  return [tipo, n(p.nombre), String(st), c == null ? '' : redondear(c), c == null ? '0' : redondear(multiplicar(st, c))];
};

/**
 * Java parseValor: Double.parseDouble(v.replace(",", "")), 0 on error (empty cell).
 * @param {string} v
 */
export const parseValor = (v) => {
  const s = v.replace(/,/g, '').trim();
  return s === '' || Number.isNaN(Number(s)) ? '0' : s;
};

/** @param {FacturaReporte} f */
export const filaFactura = (f) => [n(f.fecha), n(f.numero), n(f.proveedorNombre), dobleJava(f.total ?? 0)];

/** @param {AlertaReporte} a */
export const filaAlerta = (a) => [n(a.tipo), n(a.nombre), n(a.marca), valorTexto(a.stock), valorTexto(a.stockMinimo)];

export const ENCABEZADOS_INVENTARIO = ['Tipo', 'Nombre', 'Marca', 'Stock', 'Costo', 'Valor'];
export const ENCABEZADOS_FACTURAS = ['Fecha', 'Número', 'Proveedor', 'Total'];
export const ENCABEZADOS_VALOR = ['Tipo', 'Nombre', 'Stock', 'Costo unit.', 'Valor'];
export const ENCABEZADOS_ALERTAS = ['Tipo', 'Producto', 'Marca', 'Stock', 'Mínimo'];
