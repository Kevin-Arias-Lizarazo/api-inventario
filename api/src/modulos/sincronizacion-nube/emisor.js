// @ts-check
// S5 emitter use case: reads pending events from the queue, assembles one lote within the cloud
// limits (ROOT rows dropped), sends it through the injected ClienteNube port and applies the
// response table. The timer and the N5 divergence notification belong to T5; here the emitter
// returns its action and persists pause/retry-after/reason/resume cursor in the state store.
import { HASH_GENESIS, MAX_BYTES_LOTE, MAX_EVENTOS_LOTE } from './dominio.js';
import { armarLote } from './lote.js';

/** @typedef {import('#dependencias/contratos.js').ClienteNube} ClienteNube */
/** @typedef {import('#dependencias/contratos.js').ResultadoLote} ResultadoLote */
/** @typedef {import('#dependencias/contratos.js').LoteSincronizacion} LoteSincronizacion */
/** @typedef {import('./estado.js').EstadoEmisor} EstadoEmisor */
/** @typedef {import('./estado.js').CambiosEstado} CambiosEstado */

/**
 * @typedef {{
 *   pendientes: (opciones?: { limite?: number }) => import('./cola.js').EventoGuardado[],
 *   evento: (seq: number) => import('./cola.js').EventoGuardado | null,
 *   ultimoSeq: () => number,
 *   marcarConfirmados: (hastaSeq: number) => number,
 * }} ColaEmisor
 */

/**
 * @typedef {{
 *   leer: () => EstadoEmisor,
 *   guardar: (cambios: CambiosEstado) => EstadoEmisor,
 * }} EstadoEmisorPort
 */

/** @typedef {{ warn: (obj: object | string, msg?: string) => void }} RegistroMinimo */

/**
 * @typedef {{
 *   accion: 'confirmar' | 'retomar' | 'pausar' | 'reintentar' | 'pausada' | 'esperando' | 'sin-pendientes',
 *   estado: EstadoEmisor,
 *   motivo?: string,
 *   confirmados?: number,
 *   aceptadoHasta?: number,
 *   hash?: string,
 *   duplicado?: boolean,
 *   esperado?: { seq: number, hashPrevio: string },
 *   desdeSeq?: number,
 *   detalle?: Record<string, unknown>,
 *   estadoHttp?: number,
 *   reintentarHasta?: string | null,
 *   lote?: LoteSincronizacion,
 * }} ResultadoEmisor
 */

const registroNulo = /** @type {RegistroMinimo} */ ({ warn() {} });

/**
 * @param {unknown} error
 * @returns {string}
 */
const codigoError = (error) => {
  if (typeof error !== 'object' || error === null) return 'error-envio';
  const codigo = /** @type {{ codigo?: unknown }} */ (error).codigo;
  return typeof codigo === 'string' && codigo !== '' ? codigo : 'error-envio';
};

/**
 * @param {{
 *   cola: ColaEmisor,
 *   cliente: ClienteNube,
 *   estado: EstadoEmisorPort,
 *   reloj: { ahora: () => Date },
 *   registro?: RegistroMinimo,
 *   maxEventos?: number,
 *   maxBytes?: number,
 * }} deps
 */
export const crearEmisorNube = ({
  cola,
  cliente,
  estado,
  reloj,
  registro = registroNulo,
  maxEventos = MAX_EVENTOS_LOTE,
  maxBytes = MAX_BYTES_LOTE,
}) => {
  /**
   * Pending events, or the contiguous range from the persisted resume cursor (which may include
   * events already confirmed locally when the cloud fell behind and answered a convergent 409).
   * @param {number | null} desdeSeq
   * @returns {import('./cola.js').EventoGuardado[]}
   */
  const eventosCandidatos = (desdeSeq) => {
    const pendientes = cola.pendientes();
    if (desdeSeq === null) return pendientes;
    const fin = cola.ultimoSeq();
    /** @type {import('./cola.js').EventoGuardado[]} */
    const desdeCursor = [];
    for (let seq = desdeSeq; seq <= fin; seq++) {
      const evento = cola.evento(seq);
      if (!evento) break;
      desdeCursor.push(evento);
    }
    return desdeCursor.length > 0 ? desdeCursor : pendientes;
  };

  /**
   * @param {Extract<ResultadoLote, { tipo: 'conflicto' }>} resultado
   * @param {LoteSincronizacion} lote
   * @returns {ResultadoEmisor}
   */
  const aplicarConflicto = (resultado, lote) => {
    const { esperado } = resultado;
    const ultimoLocal = cola.ultimoSeq();
    const seqPrevio = esperado.seq - 1;
    const hashLocal = seqPrevio === 0 ? HASH_GENESIS : (cola.evento(seqPrevio)?.hash ?? null);
    const converge = esperado.seq <= ultimoLocal + 1 && hashLocal === esperado.hashPrevio;
    const primerLoteSeq = lote.eventos[0].seq;
    const ultimoLoteSeq = lote.eventos[lote.eventos.length - 1].seq;

    if (converge) {
      cola.marcarConfirmados(seqPrevio);
      const nuevoEstado = estado.guardar({
        pausado: false, motivo: null, reintentarHasta: null, detalle: null, desdeSeq: esperado.seq,
      });
      return { accion: 'retomar', esperado, desdeSeq: esperado.seq, lote, estado: nuevoEstado };
    }

    const pendientes = cola.pendientes();
    const ultimoSeqConfirmado = pendientes.length > 0 ? pendientes[0].seq - 1 : ultimoLocal;
    const ultimoHash = ultimoSeqConfirmado === 0
      ? HASH_GENESIS
      : (cola.evento(ultimoSeqConfirmado)?.hash ?? HASH_GENESIS);
    const detalle = {
      esperado: { seq: esperado.seq, hashPrevio: esperado.hashPrevio },
      local: {
        ultimoSeqConfirmado,
        ultimoHash,
        ultimoSeq: ultimoLocal,
        loteDesdeSeq: primerLoteSeq,
        loteHastaSeq: ultimoLoteSeq,
      },
    };
    const nuevoEstado = estado.guardar({
      pausado: true, motivo: 'divergencia', reintentarHasta: null, detalle, desdeSeq: null,
    });
    registro.warn({
      motivo: 'divergencia', esperadoSeq: esperado.seq, loteDesdeSeq: primerLoteSeq, loteHastaSeq: ultimoLoteSeq,
    }, 'emisor en pausa por divergencia');
    return { accion: 'pausar', motivo: 'divergencia', esperado, detalle, lote, estado: nuevoEstado };
  };

  /**
   * @param {Exclude<ResultadoLote, { tipo: 'aceptado' } | { tipo: 'conflicto' }>} resultado
   * @param {LoteSincronizacion} lote
   * @returns {ResultadoEmisor}
   */
  const aplicarReintento = (resultado, lote) => {
    const segundos = resultado.tipo === 'limite' ? resultado.retryAfterSeg : null;
    const reintentarHasta = segundos === null
      ? null
      : new Date(reloj.ahora().getTime() + segundos * 1000).toISOString();
    const motivo = resultado.tipo;
    const requestId = 'requestId' in resultado ? resultado.requestId : null;
    registro.warn({ motivo, estado: resultado.estado, requestId }, 'lote no confirmado, se reintentara');
    const nuevoEstado = estado.guardar({
      pausado: false, motivo, reintentarHasta, detalle: null,
    });
    return {
      accion: 'reintentar', motivo, estadoHttp: resultado.estado, reintentarHasta, lote, estado: nuevoEstado,
    };
  };

  /**
   * Sends one lote, or returns the current pause/retry wait without calling the cloud.
   * @returns {Promise<ResultadoEmisor>}
   */
  const procesarUnaVez = async () => {
    const actual = estado.leer();
    if (actual.pausado) return { accion: 'pausada', estado: actual };
    if (actual.reintentarHasta !== null) {
      const espera = Date.parse(actual.reintentarHasta);
      if (Number.isFinite(espera) && reloj.ahora().getTime() < espera) {
        return { accion: 'esperando', estado: actual };
      }
    }

    const candidatos = eventosCandidatos(actual.desdeSeq);
    if (candidatos.length === 0) {
      const limpio = estado.guardar({
        pausado: false, motivo: null, reintentarHasta: null, detalle: null, desdeSeq: null,
      });
      return { accion: 'sin-pendientes', estado: limpio };
    }

    const lote = armarLote({ eventos: candidatos, maxEventos, maxBytes });
    if (lote.eventos.length === 0) {
      const nuevoEstado = estado.guardar({
        pausado: false, motivo: 'evento-excede-limite', reintentarHasta: null, detalle: null,
      });
      registro.warn({ motivo: 'evento-excede-limite' }, 'el primer evento pendiente excede el límite del lote');
      return { accion: 'reintentar', motivo: 'evento-excede-limite', lote, estado: nuevoEstado };
    }

    /** @type {ResultadoLote} */
    let resultado;
    try {
      resultado = await cliente.enviarLote(lote);
    } catch (error) {
      const motivo = codigoError(error);
      registro.warn({ motivo }, 'no se pudo enviar el lote a la nube');
      const nuevoEstado = estado.guardar({ pausado: false, motivo, reintentarHasta: null, detalle: null });
      return { accion: 'reintentar', motivo, lote, estado: nuevoEstado };
    }

    if (resultado.tipo === 'aceptado') {
      const ultimoLoteSeq = lote.eventos[lote.eventos.length - 1].seq;
      const primerLoteSeq = lote.eventos[0].seq;
      const hasta = Math.min(resultado.aceptadoHasta, ultimoLoteSeq);
      const confirmados = cola.marcarConfirmados(hasta);
      const ultimoSeq = cola.ultimoSeq();
      const desdeSeq = hasta < ultimoSeq ? Math.max(hasta + 1, primerLoteSeq) : null;
      const nuevoEstado = estado.guardar({
        pausado: false, motivo: null, reintentarHasta: null, detalle: null, desdeSeq,
      });
      return {
        accion: 'confirmar',
        confirmados,
        aceptadoHasta: resultado.aceptadoHasta,
        hash: resultado.hash,
        duplicado: resultado.duplicado,
        lote,
        estado: nuevoEstado,
      };
    }
    if (resultado.tipo === 'conflicto') return aplicarConflicto(resultado, lote);
    return aplicarReintento(resultado, lote);
  };

  const estadoActual = () => estado.leer();

  /**
   * Clears a pause (ADMIN resume in T5). The next attempt revalidates the chain against the cloud.
   */
  const reanudar = () => estado.guardar({
    pausado: false, motivo: null, reintentarHasta: null, detalle: null, desdeSeq: null,
  });

  return { procesarUnaVez, estadoActual, reanudar };
};
