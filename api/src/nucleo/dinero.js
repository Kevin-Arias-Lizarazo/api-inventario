// @ts-check
// Money (C5): every amount is an integer number of cents in the database and at the HTTP
// boundary, in both directions. Only human-facing outputs (PDF/CSV) show pesos, through aPesos.

export const MONTO_ENTERO = 'El monto debe ser un número entero de centavos';

/** Largest accepted amount: $999.999.999.999,99 (well inside Number.MAX_SAFE_INTEGER, so sums stay exact). */
export const MONTO_MAXIMO_CENTAVOS = 99_999_999_999_999;
export const MONTO_DEMASIADO_GRANDE = 'El monto supera el máximo permitido ($999.999.999.999,99)';

/**
 * Integer cents -> pesos for human-facing formats (exact: c / 100 is the closest double).
 * @param {number | null | undefined} c
 * @returns {number | null}
 */
export const aPesos = (c) => (c == null ? null : c / 100);
