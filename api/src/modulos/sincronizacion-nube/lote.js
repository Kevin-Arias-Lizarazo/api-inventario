// @ts-check
// S5 lote assembly: builds one { schemaVersion, eventos } envelope from pending queue events.
// Each event travels with its chain link and only the row changes that belong in the cloud: ROOT
// user rows are never replicated (P8, ACT R11.0.1), so they are dropped here. The queue hashes the
// same filtered changes (see encadenador.js), so the stored hash still covers exactly what is sent.
import { ESQUEMA_VERSION, MAX_BYTES_LOTE, MAX_EVENTOS_LOTE } from './dominio.js';

/** @typedef {import('./dominio.js').CambioCola} CambioCola */
/** @typedef {import('./dominio.js').EventoCola} EventoCola */

/** @param {unknown} valor @returns {valor is Record<string, unknown>} */
const esObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/** @param {unknown} valor @returns {boolean} */
const esNivelRoot = (valor) => typeof valor === 'string' && valor.toUpperCase() === 'ROOT';

/** @param {unknown} valor @returns {number | null} */
const idSeguro = (valor) => (typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 1 ? valor : null);

/**
 * Root user ids named by the cambios themselves: the ROOT row of niveles_acceso carries its
 * usuario_raiz_id (fijarUsuarioRaiz), and a ROOT user upsert carries nivel_acceso = 'ROOT'.
 * @param {CambioCola[]} cambios
 * @returns {Set<number>}
 */
const idsUsuarioRaiz = (cambios) => {
  /** @type {Set<number>} */
  const ids = new Set();
  for (const cambio of cambios) {
    if (cambio.op !== 'upsert' || !esObjeto(cambio.fila)) continue;
    const fila = cambio.fila;
    if (cambio.tabla === 'niveles_acceso' && esNivelRoot(fila.codigo)) {
      const id = idSeguro(fila.usuario_raiz_id);
      if (id !== null) ids.add(id);
    }
    if (cambio.tabla === 'usuarios' && esNivelRoot(fila.nivel_acceso)) {
      const id = idSeguro(fila.id) ?? idSeguro(cambio.clave.id);
      if (id !== null) ids.add(id);
    }
  }
  return ids;
};

/**
 * Row changes that may travel to the cloud: every change except usuarios rows of the ROOT user.
 * The niveles_acceso catalog row is replicated (schemaVersion 1 includes it).
 * @param {CambioCola[]} cambios
 * @returns {CambioCola[]}
 */
export const cambiosEnviables = (cambios) => {
  const raiz = idsUsuarioRaiz(cambios);
  return cambios.filter((cambio) => {
    if (cambio.tabla !== 'usuarios') return true;
    if (cambio.op === 'upsert' && esObjeto(cambio.fila) && esNivelRoot(cambio.fila.nivel_acceso)) return false;
    return !raiz.has(Number(cambio.clave.id));
  });
};

/**
 * Wire shape of one queue event (contract §2.2): { seq, hashPrevio, hash, cambios }.
 * @param {import('./dominio.js').EventoCola} evento
 * @returns {import('#dependencias/contratos.js').EventoLote}
 */
export const eventoParaLote = (evento) => ({
  seq: evento.seq,
  hashPrevio: evento.hashPrevio,
  hash: evento.hash,
  cambios: /** @type {import('#dependencias/contratos.js').CambioLote[]} */ (cambiosEnviables(evento.cambios)),
});

/**
 * Assembles the prefix of `eventos` that fits both limits (at most maxEventos and maxBytes of
 * UTF-8 JSON, measured on the exact envelope JSON.stringify produces for the fetch body).
 * An event that does not fit stops the lote there so seqs stay contiguous; if even the first
 * event exceeds maxBytes the returned lote has no eventos.
 * @param {{
 *   eventos: ReadonlyArray<import('./dominio.js').EventoCola>,
 *   maxEventos?: number,
 *   maxBytes?: number,
 * }} entrada
 */
export const armarLote = ({
  eventos,
  maxEventos = MAX_EVENTOS_LOTE,
  maxBytes = MAX_BYTES_LOTE,
}) => {
  if (!Array.isArray(eventos)) throw new TypeError('eventos: debe ser una lista');
  if (!Number.isSafeInteger(maxEventos) || maxEventos < 1) throw new TypeError('maxEventos: debe ser un entero mayor o igual que 1');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('maxBytes: debe ser un entero mayor o igual que 1');

  /** @type {import('#dependencias/contratos.js').EventoLote[]} */
  const incluidos = [];
  let bytes = Buffer.byteLength(JSON.stringify({ schemaVersion: ESQUEMA_VERSION, eventos: [] }), 'utf8');
  for (const evento of eventos) {
    if (incluidos.length >= maxEventos) break;
    const parte = eventoParaLote(evento);
    const bytesEvento = Buffer.byteLength(JSON.stringify(parte), 'utf8');
    const separador = incluidos.length > 0 ? 1 : 0;
    if (bytes + separador + bytesEvento > maxBytes) break;
    incluidos.push(parte);
    bytes += separador + bytesEvento;
  }
  return { schemaVersion: ESQUEMA_VERSION, eventos: incluidos };
};
