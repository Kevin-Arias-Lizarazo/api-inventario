// Shared display formatters. Pages must use these instead of local Intl instances,
// so money and dates look the same everywhere.

const COP = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const NUMERO = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 });

const FECHA_HORA = new Intl.DateTimeFormat('es-CO', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Money (C5): the API sends every amount as integer cents. Renders pesos with 2 decimals
 * (e.g. 500000 -> $ 5.000,00). Empty values render as $ 0,00.
 */
export function fmtMoneda(centavos) {
  return COP.format((Number(centavos) || 0) / 100);
}

/**
 * Integer cents -> plain pesos text for number inputs ("1234.5" style, dot decimal, no
 * thousands separator). Exact (string arithmetic). Empty values give ''.
 */
export function centavosAPesosTexto(centavos) {
  if (centavos === null || centavos === undefined || centavos === '') return '';
  const c = Math.trunc(Number(centavos));
  if (!Number.isFinite(c)) return '';
  const abs = Math.abs(c);
  const enteros = Math.floor(abs / 100);
  const decimales = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${c < 0 ? '-' : ''}${enteros}${decimales ? `.${decimales}` : ''}`;
}

/**
 * Typed pesos -> integer cents without float arithmetic (the digits are parsed as text).
 * Accepts "1234.56", "1234,56", "1.234,56", "1,234.56" and "$ 1.234". When only one kind of
 * separator appears it is the decimal mark if it occurs once and is not followed by exactly 3
 * digits; otherwise it groups thousands ("1.5" = 1,50; "1.500" = 1.500,00; "1.500.000" = one
 * million and a half).
 * Empty -> null. Malformed or more than 2 decimals -> NaN.
 */
export function pesosACentavos(texto) {
  if (texto === null || texto === undefined) return null;
  let s = String(texto).replace(/[\s$]/g, '');
  if (s === '') return null;
  let signo = 1;
  if (s.startsWith('-')) {
    signo = -1;
    s = s.slice(1);
  }
  const ultimoPunto = s.lastIndexOf('.');
  const ultimaComa = s.lastIndexOf(',');
  let decimal = null;
  if (ultimoPunto >= 0 && ultimaComa >= 0) decimal = ultimoPunto > ultimaComa ? '.' : ',';
  else if (ultimoPunto >= 0) decimal = s.indexOf('.') === ultimoPunto && s.length - ultimoPunto !== 4 ? '.' : null;
  else if (ultimaComa >= 0) decimal = s.indexOf(',') === ultimaComa && s.length - ultimaComa !== 4 ? ',' : null;
  let enteros = s;
  let fraccion = '';
  if (decimal) {
    const i = s.lastIndexOf(decimal);
    enteros = s.slice(0, i);
    fraccion = s.slice(i + 1);
  }
  // Thousands groups must be well formed ("1.234.567", not "1234.567").
  if (/[.,]/.test(enteros) && !/^\d{1,3}([.,]\d{3})+$/.test(enteros)) return Number.NaN;
  enteros = enteros.replace(/[.,]/g, '');
  if (enteros === '') enteros = '0';
  if (!/^\d+$/.test(enteros) || !/^\d*$/.test(fraccion) || fraccion.length > 2) return Number.NaN;
  const c = Number(enteros) * 100 + Number(fraccion.padEnd(2, '0'));
  return Number.isSafeInteger(c) ? signo * c || 0 : Number.NaN;
}

/** Quantity with thousands separator (up to 3 decimals). Empty values render as an em dash. */
export function fmtNumero(n) {
  if (n === null || n === undefined || n === '') return '—';
  return NUMERO.format(Number(n));
}

/**
 * Date as dd/mm/yyyy. Accepts "yyyy-mm-dd" (parsed as a calendar date, never shifted by the
 * time zone) or a full ISO timestamp. Empty values render as an em dash.
 */
export function fmtFecha(valor) {
  if (!valor) return '—';
  const texto = String(valor);
  const m = SOLO_FECHA.exec(texto.slice(0, 10));
  if (m && (texto.length === 10 || !texto.includes('T'))) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(texto);
  if (Number.isNaN(d.getTime())) return texto;
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Timestamp as dd/mm/yyyy hh:mm (local time). Empty values render as an em dash. */
export function fmtFechaHora(valor) {
  if (!valor) return '—';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return String(valor);
  return FECHA_HORA.format(d);
}
