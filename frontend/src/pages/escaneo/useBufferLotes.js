import { useEffect } from 'react';
import { CLAVE_BUFFER } from './utilidades';

/**
 * Saved lots to restore, read synchronously so the first render already has them.
 * Approved and still-open lots are dropped. Use as the lazy initial state of `lotes`.
 * (Restoring in an effect raced with the save effect, which wrote [] first and lost the buffer.)
 */
export function leerBufferLotes() {
  try {
    const crudo = localStorage.getItem(CLAVE_BUFFER);
    if (!crudo) return [];
    const datos = JSON.parse(crudo);
    if (datos && datos.version === 1 && Array.isArray(datos.lotes)) {
      return datos.lotes.filter((l) => l.estado !== 'aprobado' && l.estado !== 'abierto');
    }
  } catch {
    /* corrupt buffer or storage unavailable: start empty */
  }
  return [];
}

/** Lot buffer in localStorage: survives reloads and closed tabs. Saves on every change. */
export default function useBufferLotes(lotes) {
  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_BUFFER, JSON.stringify({ version: 1, lotes }));
    } catch {
      /* storage unavailable: the buffer stays in memory only */
    }
  }, [lotes]);
}
