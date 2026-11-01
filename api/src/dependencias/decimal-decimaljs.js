// @ts-check
// Exact decimal arithmetic over decimal.js (half-even by default, like Java HALF_EVEN usages).
// The *MitadArriba functions replicate Java BigDecimal HALF_UP with a fixed scale.
import { Decimal as DecimalJs } from 'decimal.js';

const D = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_EVEN });

// Division before the final rounding needs more digits than any operand can carry, so the
// quotient is computed exactly enough that only the final HALF_UP rounding is visible.
const DIVISION = DecimalJs.clone({ precision: 120, rounding: DecimalJs.ROUND_DOWN });

/** @returns {import('./contratos.js').Decimal} */
export const crearDecimal = () => ({
  sumar: (a, b) => new D(a).plus(b).toString(),
  restar: (a, b) => new D(a).minus(b).toString(),
  multiplicar: (a, b) => new D(a).times(b).toString(),
  dividir: (a, b, decimales) => new D(a).dividedBy(b).toDecimalPlaces(decimales, D.ROUND_HALF_EVEN).toString(),
  redondear: (a, decimales) => new D(a).toDecimalPlaces(decimales, D.ROUND_HALF_EVEN).toString(),
  comparar: (a, b) => new D(a).comparedTo(b),
  aNumero: (a) => new D(a).toNumber(),
  escalarMitadArriba: (a, decimales) => new D(a).toFixed(decimales, D.ROUND_HALF_UP),
  dividirMitadArriba: (a, b, decimales) => {
    const cociente = new DIVISION(a).dividedBy(b);
    // ROUND_DOWN at 120 digits never crosses a .5 boundary of the final scale unless the
    // exact quotient does; a non-terminating quotient cannot sit exactly on .5.
    return new D(cociente).toFixed(decimales, D.ROUND_HALF_UP);
  },
});
