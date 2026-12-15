// @ts-check
// Emitter domain (S5, S6; docs/contratos/protocolo-sincronizacion.md §2.2-§2.5): builds chained
// batches out of the outbox and applies the response table. Pure domain: it imports nothing, so
// the outbox port (plataforma/sincronizacion/cola.js), the chain core (cadena.js), the sha256
// port, ESQUEMA_VERSION and the ClienteNube port arrive injected from main.js.
//
// N5 (docs/contratos/notificaciones.md §6): a 409 that does not converge pauses the emitter for
// that divergence and notifies the cloud instead of retrying blind; the local inventory is never
// stopped here.

/** @typedef {{ tabla: string, op: 'upsert' | 'borrar', clave: Record<string, unknown>, fila?: Record<string, unknown> }} Cambio */
/** @typedef {{ ultimoSeqConfirmado: number, ultimoHash: string, pausado: boolean, pausadoMotivo: string | null, pausadoEn: string | null }} EstadoEmisor */
/** @typedef {{ id: number, creadoEn: string, cambios: Cambio[], seqEvento: number | null }} EventoPendiente */

/**
 * Port of the outbox (plataforma/sincronizacion/cola.js, abrirCola): only what the emitter uses.
 * @typedef {{
 *   tomarPendientes: (limite: number, maxBytes: number) => EventoPendiente[],
 *   confirmar: (ids: number[]) => number,
 *   reencolar: (ids: number[]) => number,
 *   asignarSeq: (ids: number[]) => number[],
 *   guardarHash: (id: number, hash: string) => number,
 *   hashDeSeq: (seq: number) => string | null,
 *   idsDesdeSeq: (seq: number) => number[],
 *   ultimoSeq: () => number,
 *   leerEstadoEmisor: () => EstadoEmisor,
 *   guardarEstadoEmisor: (estado: EstadoEmisor) => EstadoEmisor,
 * }} ColaEmisor
 */

/**
 * Chain core port (plataforma/sincronizacion/cadena.js): link formula in JCS mode.
 * @typedef {{
 *   calcularHash: (registro: Record<string, unknown>, hashPrevio: string, sha256: (texto: string) => string, modo: string) => string,
 *   MODO_JCS: string,
 *   HASH_GENESIS: string,
 * }} CadenaPuerto
 */

/** @typedef {{ notificar: (datos: { credencial: string, evento: object }) => Promise<{ estado: number }> }} NotificadorNube */
/** @typedef {{ ahoraIso: () => string }} RelojEmisor */

/** @typedef {{ seq: number, hashPrevio: string, hash: string, cambios: Cambio[] }} EventoProtocolo */
/** @typedef {{ id: number, seq: number, hashPrevio: string, hash: string, cambios: Cambio[] }} EventoArmado */
/** @typedef {{ schemaVersion: number, eventos: EventoProtocolo[] }} SobreLote */

/**
 * Armed batch ready to send. `eventos` keeps the outbox row id next to the wire event; `sobre`
 * is the exact body of POST /api/sincronizacion/lotes (protocolo §2.2) and `bytes` its UTF-8 size.
 * @typedef {{ eventos: EventoArmado[], ids: number[], sobre: SobreLote | null, bytes: number }} LoteArmado
 */

/**
 * Outcome of one answer of the cloud (protocolo §2.5). `lote` comes only with 'dividido' (the
 * 413 half to send now) and 'rearmado' (the 409 repair to resend); 'esperar' carries the
 * Retry-After seconds for the caller to honour (the 429 never retries inside this module).
 * @typedef {{
 *   accion: 'confirmado' | 'rearmado' | 'dividido' | 'pausado' | 'esperar' | 'reintentar',
 *   estado: number,
 *   motivo?: string,
 *   mensaje?: string | null,
 *   lote?: LoteArmado,
 *   esperarSegundos?: number,
 *   notificado?: boolean,
 *   duplicado?: boolean,
 *   aceptadoHasta?: number,
 *   esperado?: { seq: number, hashPrevio: string } | null,
 * }} ResultadoRespuesta
 */

/** Retry-After fallback when a 429 arrives without a usable header (the cloud always sends it, §1.4). */
export const REINTENTO_POR_DEFECTO_SEG = 60;

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * @param {{ cadena: CadenaPuerto, sha256: (texto: string) => string, esquemaVersion: number, loteMaxEventos: number, loteMaxBytes: number }} deps
 */
const exigirDeps = ({ cadena, sha256, esquemaVersion, loteMaxEventos, loteMaxBytes }) => {
  if (cadena === null || typeof cadena !== 'object' || typeof cadena.calcularHash !== 'function'
    || typeof cadena.MODO_JCS !== 'string' || typeof cadena.HASH_GENESIS !== 'string') {
    throw new Error('Sincronización: falta inyectar el núcleo de cadena (calcularHash, MODO_JCS, HASH_GENESIS)');
  }
  if (typeof sha256 !== 'function') throw new Error('Sincronización: falta inyectar el puerto sha256');
  if (!Number.isSafeInteger(esquemaVersion) || esquemaVersion < 1) {
    throw new Error('Sincronización: esquemaVersion debe ser un entero >= 1');
  }
  if (!Number.isSafeInteger(loteMaxEventos) || loteMaxEventos < 1
    || !Number.isSafeInteger(loteMaxBytes) || loteMaxBytes < 1) {
    throw new Error('Sincronización: los límites del lote deben ser enteros positivos');
  }
};

/** @param {EventoArmado[]} eventos @param {number} esquemaVersion @returns {SobreLote} */
const sobreDe = (eventos, esquemaVersion) => ({
  schemaVersion: esquemaVersion,
  eventos: eventos.map(({ seq, hashPrevio, hash, cambios }) => ({ seq, hashPrevio, hash, cambios })),
});

/** @param {unknown} valor @returns {number} UTF-8 size of its JSON text */
const bytesDe = (valor) => Buffer.byteLength(JSON.stringify(valor), 'utf8');

/** @param {EventoArmado[]} eventos @param {number} esquemaVersion @returns {LoteArmado} */
const loteDe = (eventos, esquemaVersion) => {
  const sobre = sobreDe(eventos, esquemaVersion);
  return { eventos, ids: eventos.map((e) => e.id), sobre, bytes: bytesDe(sobre) };
};

/**
 * Arms the next batch out of the pending events: reuses the seq and hash of rows armed by a
 * previous cycle (retry of the same ids), assigns contiguous seq to the new ones and chains them
 * from the emitter state (ultimoHash, or HASH_GENESIS on an empty chain) in JCS mode. Trims the
 * trailing events that do not fit in `loteMaxBytes` (re-queued for the next cycle); a single
 * event over the limit is still sent, and the cloud's 413 pauses with 'lote-grande'.
 * @param {{
 *   cola: ColaEmisor, cadena: CadenaPuerto, sha256: (texto: string) => string, esquemaVersion: number,
 *   loteMaxEventos: number, loteMaxBytes: number,
 * }} deps
 * @returns {LoteArmado}
 */
export const armarLote = ({ cola, cadena, sha256, esquemaVersion, loteMaxEventos, loteMaxBytes }) => {
  exigirDeps({ cadena, sha256, esquemaVersion, loteMaxEventos, loteMaxBytes });
  const estado = cola.leerEstadoEmisor();
  const pendientes = cola.tomarPendientes(loteMaxEventos, loteMaxBytes);
  if (pendientes.length === 0) return { eventos: [], ids: [], sobre: null, bytes: 0 };

  const armados = pendientes.filter((p) => p.seqEvento !== null)
    .sort((a, b) => Number(a.seqEvento) - Number(b.seqEvento));
  const nuevos = pendientes.filter((p) => p.seqEvento === null);

  // Armed rows at or below the confirmed head are already in the cloud book (self-healing after an
  // interrupted repair): confirm them instead of refusing to rebuild the batch.
  const yaConfirmados = armados.filter((a) => Number(a.seqEvento) <= estado.ultimoSeqConfirmado);
  if (yaConfirmados.length > 0) cola.confirmar(yaConfirmados.map((a) => a.id));
  const armadosVivos = armados.filter((a) => Number(a.seqEvento) > estado.ultimoSeqConfirmado);

  /** @type {EventoArmado[]} */
  const eventos = [];
  let seqPrevio = estado.ultimoSeqConfirmado;
  let hashPrevio = estado.ultimoHash;
  for (const a of armadosVivos) {
    const seq = Number(a.seqEvento);
    const hash = cola.hashDeSeq(seq);
    const anterior = cola.hashDeSeq(seq - 1);
    if (seq !== seqPrevio + 1 || hash === null || anterior === null || anterior !== hashPrevio) {
      throw new Error(`Cola de salida inconsistente: el evento ${a.id} (seq ${seq}) no encadena con la cabeza seq ${seqPrevio}`);
    }
    eventos.push({ id: a.id, seq, hashPrevio: anterior, hash, cambios: a.cambios });
    seqPrevio = seq;
    hashPrevio = hash;
  }

  if (nuevos.length > 0) {
    const idsNuevos = nuevos.map((p) => p.id);
    const seqs = cola.asignarSeq(idsNuevos);
    try {
      nuevos.forEach((p, i) => {
        const seq = seqs[i];
        const hash = cadena.calcularHash({ seq, cambios: p.cambios }, hashPrevio, sha256, cadena.MODO_JCS);
        cola.guardarHash(p.id, hash);
        eventos.push({ id: p.id, seq, hashPrevio, hash, cambios: p.cambios });
        hashPrevio = hash;
      });
    } catch (err) {
      // A value that cannot be canonicalized must not leave rows armed with a seq and no hash.
      cola.reencolar(idsNuevos);
      throw err;
    }
  }

  let sobre = sobreDe(eventos, esquemaVersion);
  let bytes = bytesDe(sobre);
  while (bytes > loteMaxBytes && eventos.length > 1) {
    const ultimo = /** @type {EventoArmado} */ (eventos.pop());
    cola.reencolar([ultimo.id]);
    sobre = sobreDe(eventos, esquemaVersion);
    bytes = bytesDe(sobre);
  }
  return { eventos, ids: eventos.map((e) => e.id), sobre, bytes };
};

/** @param {unknown} cuerpo @returns {string | null} */
const mensajeDe = (cuerpo) => {
  if (cuerpo === null || typeof cuerpo !== 'object') return null;
  const mensaje = /** @type {{ mensaje?: unknown }} */ (cuerpo).mensaje;
  return typeof mensaje === 'string' ? mensaje : null;
};

/**
 * `esperado` of a 409 (protocolo §2.5: `{seq, hashPrevio}`), or null when it is missing or malformed.
 * @param {unknown} valor
 * @returns {{ seq: number, hashPrevio: string } | null}
 */
const leerEsperado = (valor) => {
  if (valor === null || typeof valor !== 'object') return null;
  const { seq, hashPrevio } = /** @type {{ seq?: unknown, hashPrevio?: unknown }} */ (valor);
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
  if (typeof hashPrevio !== 'string' || !HEX64.test(hashPrevio)) return null;
  return { seq, hashPrevio };
};

/**
 * Retry-After in whole seconds (protocolo §1.4); the default when the header is missing or unusable.
 * @param {unknown} valor raw header
 * @returns {number}
 */
const leerRetryAfter = (valor) => {
  if (typeof valor === 'string' && /^\d+$/.test(valor.trim())) {
    const segundos = Number.parseInt(valor.trim(), 10);
    if (Number.isSafeInteger(segundos) && segundos >= 0) return segundos;
  }
  return REINTENTO_POR_DEFECTO_SEG;
};

/**
 * Applies the response table of protocolo §2.4-§2.5 to one answer of POST /api/sincronizacion/lotes.
 * Every state change goes through the outbox port; nothing here touches the local inventory.
 * @param {{ estado: number, cuerpo?: object, cabeceras?: { retryAfter?: string } }} respuesta
 * @param {LoteArmado} lote the batch that was sent (as built by armarLote)
 * @param {{
 *   cola: ColaEmisor, clienteNube: NotificadorNube, credencial: string, reloj: RelojEmisor,
 *   cadena: CadenaPuerto, sha256: (texto: string) => string, esquemaVersion: number,
 *   loteMaxEventos: number, loteMaxBytes: number,
 * }} deps
 * @returns {Promise<ResultadoRespuesta>}
 */
export const procesarRespuesta = async (respuesta, lote, deps) => {
  const { cola, clienteNube, credencial, reloj, cadena, sha256, esquemaVersion, loteMaxEventos, loteMaxBytes } = deps;
  const estadoHttp = respuesta?.estado;

  /** @param {string} motivo */
  const pausar = (motivo) => {
    const actual = cola.leerEstadoEmisor();
    return cola.guardarEstadoEmisor({ ...actual, pausado: true, pausadoMotivo: motivo, pausadoEn: reloj.ahoraIso() });
  };

  if (estadoHttp === 200) {
    const cuerpo = /** @type {{ aceptadoHasta?: unknown, hash?: unknown, duplicado?: unknown }} */ (respuesta.cuerpo ?? {});
    const aceptadoHasta = cuerpo.aceptadoHasta;
    const hash = cuerpo.hash;
    if (typeof aceptadoHasta !== 'number' || !Number.isSafeInteger(aceptadoHasta) || aceptadoHasta < 1
      || typeof hash !== 'string' || !HEX64.test(hash)) {
      return { accion: 'reintentar', estado: 200, motivo: 'respuesta-200-invalida' };
    }
    const confirmables = lote.eventos.filter((e) => e.seq <= aceptadoHasta);
    if (confirmables.length === 0) return { accion: 'reintentar', estado: 200, motivo: 'respuesta-200-fuera-de-lote' };
    cola.confirmar(confirmables.map((e) => e.id));
    const actual = cola.leerEstadoEmisor();
    cola.guardarEstadoEmisor({
      ...actual, ultimoSeqConfirmado: aceptadoHasta, ultimoHash: hash, pausado: false, pausadoMotivo: null, pausadoEn: null,
    });
    return { accion: 'confirmado', estado: 200, duplicado: cuerpo.duplicado === true, aceptadoHasta };
  }

  if (estadoHttp === 409) {
    const esp = leerEsperado(/** @type {{ esperado?: unknown }} */ (respuesta.cuerpo ?? {}).esperado);
    const actual = cola.leerEstadoEmisor();
    const converge = esp !== null && esp.seq <= cola.ultimoSeq() + 1 && cola.hashDeSeq(esp.seq - 1) === esp.hashPrevio;
    if (esp === null || !converge) {
      // N5: do not retry blind. Pause the cloud updates, keep the local inventory running, notify.
      const ahora = reloj.ahoraIso();
      const mensaje = mensajeDe(respuesta.cuerpo) ?? 'Cadena divergente';
      cola.guardarEstadoEmisor({ ...actual, pausado: true, pausadoMotivo: 'divergencia', pausadoEn: ahora });
      const evento = {
        tipo: 'divergencia',
        motivo: 'divergencia',
        mensaje,
        esperado: esp === null ? null : { seq: esp.seq, hashPrevio: esp.hashPrevio },
        local: {
          ultimoSeqConfirmado: actual.ultimoSeqConfirmado,
          ultimoHash: actual.ultimoHash,
          ultimoSeq: cola.ultimoSeq(),
          loteDesdeSeq: lote.eventos.length > 0 ? lote.eventos[0].seq : null,
          loteHastaSeq: lote.eventos.length > 0 ? lote.eventos[lote.eventos.length - 1].seq : null,
        },
        ocurridoEn: ahora,
      };
      /** @type {boolean} */
      let notificado = false;
      try {
        const r = await clienteNube.notificar({ credencial, evento });
        notificado = typeof r?.estado === 'number' && r.estado >= 200 && r.estado < 300;
      } catch {
        // The cloud notice is best effort: the pause is already persisted and the local app goes on.
        notificado = false;
      }
      return { accion: 'pausado', estado: 409, motivo: 'divergencia', notificado, esperado: evento.esperado };
    }
    const idsAReencolar = cola.idsDesdeSeq(esp.seq);
    const confirmables = lote.eventos.filter((e) => e.seq < esp.seq);
    if (idsAReencolar.length === 0) {
      // The cloud head already covers our whole local chain: nothing to resend, confirm and move on.
      if (confirmables.length > 0) cola.confirmar(confirmables.map((e) => e.id));
      cola.guardarEstadoEmisor({
        ...actual, ultimoSeqConfirmado: esp.seq - 1, ultimoHash: esp.hashPrevio, pausado: false, pausadoMotivo: null, pausadoEn: null,
      });
      return { accion: 'confirmado', estado: 409, motivo: 'conflicto-convergente', aceptadoHasta: esp.seq - 1 };
    }
    // Convergent 409: the cloud head is esp.seq - 1; keep the armed rows below it, re-queue from
    // esp.seq and re-arm those same ids chained to esp.hashPrevio (protocolo §2.4, SYNC R5.1, S5).
    cola.guardarEstadoEmisor({
      ...actual, ultimoSeqConfirmado: esp.seq - 1, ultimoHash: esp.hashPrevio, pausado: false, pausadoMotivo: null, pausadoEn: null,
    });
    cola.reencolar(idsAReencolar);
    if (confirmables.length > 0) cola.confirmar(confirmables.map((e) => e.id));
    const rearmado = armarLote({ cola, cadena, sha256, esquemaVersion, loteMaxEventos, loteMaxBytes });
    if (rearmado.eventos.length === 0) return { accion: 'reintentar', estado: 409, motivo: 'rearmado-vacio' };
    return { accion: 'rearmado', estado: 409, lote: rearmado, esperado: { seq: esp.seq, hashPrevio: esp.hashPrevio } };
  }

  if (estadoHttp === 400) {
    // Emitter defect: never retry the same batch, never drop it. The outbox keeps every row.
    pausar('rechazado');
    return { accion: 'pausado', estado: 400, motivo: 'rechazado', mensaje: mensajeDe(respuesta.cuerpo) };
  }

  if (estadoHttp === 401) {
    pausar('credencial');
    return { accion: 'pausado', estado: 401, motivo: 'credencial' };
  }

  if (estadoHttp === 413) {
    if (lote.eventos.length <= 1) {
      pausar('lote-grande');
      return { accion: 'pausado', estado: 413, motivo: 'lote-grande' };
    }
    // Split in half; the first half goes out now, the rest stays armed for the next batch.
    const mitad = lote.eventos.slice(0, Math.ceil(lote.eventos.length / 2));
    return { accion: 'dividido', estado: 413, lote: loteDe(mitad, esquemaVersion) };
  }

  if (estadoHttp === 429) {
    return { accion: 'esperar', estado: 429, esperarSegundos: leerRetryAfter(respuesta.cabeceras?.retryAfter) };
  }

  if (estadoHttp === 500 || estadoHttp === 503) {
    // The cloud stored nothing (protocolo §2.5): retry the same ids on the next cycle.
    return { accion: 'reintentar', estado: estadoHttp, motivo: `servicio-${estadoHttp}` };
  }

  return { accion: 'reintentar', estado: typeof estadoHttp === 'number' ? estadoHttp : 0, motivo: 'estado-no-esperado' };
};
