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

/** Money in Colombian pesos with 2 decimals (e.g. $ 5.000,00). Empty values render as $ 0,00. */
export function fmtMoneda(n) {
  return COP.format(Number(n) || 0);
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
