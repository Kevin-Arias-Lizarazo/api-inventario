// @ts-check
// Cloud sync domain types and constants. Pure: only literal unions and numbers, no imports.

// schemaVersion this repository sends (P14): it stays 1 while inventario.db is exactly
// migrations 0000..0010. The queue lives in its own file and adds no main migrations (N6).
export const ESQUEMA_VERSION = 1;

// Genesis link of the sync chain: the first event of an installation has seq 1 and this hashPrevio.
export const HASH_GENESIS = '0'.repeat(64);

// Lote limits of v1 (P15): the same defaults nube-inventario enforces (SYNC_MAX_EVENTOS and SYNC_MAX_BYTES).
export const MAX_EVENTOS_LOTE = 500;
export const MAX_BYTES_LOTE = 5_242_880;

/** @typedef {'pendiente' | 'confirmado'} EstadoEvento */

/**
 * One row change as the cloud applier receives it (P1, contract §2.2).
 * @typedef {{
 *   tabla: string,
 *   op: 'upsert' | 'borrar',
 *   clave: Record<string, unknown>,
 *   fila?: Record<string, unknown>,
 * }} CambioCola
 */

/**
 * One event of the sync chain: the complete record covered by the hash (contract §2.2).
 * @typedef {{
 *   seq: number,
 *   hashPrevio: string,
 *   hash: string,
 *   cambios: CambioCola[],
 * }} EventoCola
 */
