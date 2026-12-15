// @ts-check
// Sync emitter use case (S5, S6): one pass of the periodic process. main.js (T5) drives it every
// NUBE_INTERVALO_SEG seconds; there is no timer or self-scheduling loop here.
// Ports arrive injected (eslint layer rule: use cases cannot import plataforma/**, dependencias/**
// or config/**): main.js wires abrirCola (cola), the chain core (cadena), resumen.sha256,
// ESQUEMA_VERSION, crearClienteNube (clienteNube), config.nube (config), registro, reloj and the
// installation credential (its 0600 custody belongs to T5).
import { armarLote, procesarRespuesta } from './dominio.js';

/** Safety cap of sends in one pass (413 halvings plus one 409 repair fit well below it). */
const MAX_ENVIOS_POR_CICLO = 10;

/** Transport failure codes of the ClienteNube contract (dependencias/contratos.js). */
const CODIGOS_TRANSPORTE = new Set(['NUBE_URL', 'NUBE_TIMEOUT', 'NUBE_RED']);

/**
 * ErrorNube is recognised by shape (name + codigo) so this module never imports dependencias.
 * @param {unknown} err
 * @returns {boolean}
 */
const esErrorNube = (err) => err instanceof Error && err.name === 'ErrorNube'
  && CODIGOS_TRANSPORTE.has(String(/** @type {{ codigo?: unknown }} */ (err).codigo));

/**
 * One emitter pass: no-op when sending is off or the emitter is paused, otherwise arm a batch,
 * send it and apply the response table. Transport failures keep the same ids for the next cycle.
 * @param {{
 *   cola: import('./dominio.js').ColaEmisor,
 *   clienteNube: { enviarLote: (datos: { credencial: string, cuerpo: object }) => Promise<{ estado: number, cuerpo: object, cabeceras?: { retryAfter?: string } }> } & import('./dominio.js').NotificadorNube,
 *   reloj: import('./dominio.js').RelojEmisor,
 *   config: { habilitada: boolean, loteMaxEventos: number, loteMaxBytes: number },
 *   registro: { info: (obj: object | string, msg?: string) => void, warn: (obj: object | string, msg?: string) => void, error: (obj: object | string, msg?: string) => void, debug: (obj: object | string, msg?: string) => void },
 *   cadena: import('./dominio.js').CadenaPuerto,
 *   sha256: (texto: string) => string,
 *   esquemaVersion: number,
 *   credencial: string | null | undefined,
 * }} deps
 * @returns {Promise<{ accion: string, motivo?: string, estado?: number, esperarSegundos?: number, notificado?: boolean, duplicado?: boolean, aceptadoHasta?: number }>}
 */
export const cicloEmisor = async ({ cola, clienteNube, reloj, config, registro, cadena, sha256, esquemaVersion, credencial }) => {
  if (config.habilitada !== true) {
    registro.info('Sincronización con la nube deshabilitada: no se envía nada y la cola sigue acumulando');
    return { accion: 'inactivo' };
  }
  const estado = cola.leerEstadoEmisor();
  if (estado.pausado) {
    registro.warn(
      { motivo: estado.pausadoMotivo, desde: estado.pausadoEn, ultimoSeqConfirmado: estado.ultimoSeqConfirmado },
      'Emisor de sincronización en pausa: no se actualiza la nube; el inventario local sigue operando',
    );
    return { accion: 'pausado', motivo: estado.pausadoMotivo ?? undefined };
  }
  if (typeof credencial !== 'string' || credencial === '') {
    registro.warn('Sincronización sin credencial de instalación: active la instalación antes de habilitar el envío');
    return { accion: 'sin-credencial' };
  }

  const deps = {
    cola, clienteNube, credencial, reloj, cadena, sha256, esquemaVersion,
    loteMaxEventos: config.loteMaxEventos, loteMaxBytes: config.loteMaxBytes,
  };
  /** @type {import('./dominio.js').LoteArmado} */
  let lote = armarLote({
    cola, cadena, sha256, esquemaVersion, loteMaxEventos: config.loteMaxEventos, loteMaxBytes: config.loteMaxBytes,
  });
  if (lote.eventos.length === 0) {
    registro.debug('Sincronización sin eventos pendientes');
    return { accion: 'sin-pendientes' };
  }

  for (let envio = 1; envio <= MAX_ENVIOS_POR_CICLO; envio++) {
    const desdeSeq = lote.eventos[0].seq;
    const hastaSeq = lote.eventos[lote.eventos.length - 1].seq;
    /** @type {{ estado: number, cuerpo: object, cabeceras?: { retryAfter?: string } }} */
    let respuesta;
    try {
      respuesta = await clienteNube.enviarLote({ credencial, cuerpo: /** @type {object} */ (lote.sobre) });
    } catch (err) {
      if (!esErrorNube(err)) throw err;
      const codigo = /** @type {{ codigo?: string }} */ (err).codigo;
      registro.warn(
        { codigo, desdeSeq, hastaSeq, eventos: lote.eventos.length, bytes: lote.bytes },
        'Fallo de transporte con la nube: se reintenta el mismo lote en el siguiente ciclo',
      );
      return { accion: 'reintentar', motivo: 'transporte' };
    }

    const resultado = await procesarRespuesta(respuesta, lote, deps);
    const contexto = { estado: respuesta.estado, desdeSeq, hastaSeq, eventos: lote.eventos.length, bytes: lote.bytes };

    if (resultado.accion === 'confirmado') {
      const aceptadoHasta = resultado.aceptadoHasta ?? hastaSeq;
      registro.info({ ...contexto, duplicado: resultado.duplicado === true, aceptadoHasta },
        'Lote confirmado por la nube');
      return { accion: 'confirmado', estado: respuesta.estado, duplicado: resultado.duplicado === true, aceptadoHasta };
    }
    if (resultado.accion === 'pausado') {
      const nivel = resultado.motivo === 'divergencia' && resultado.notificado === true ? 'warn' : 'error';
      registro[nivel](
        { ...contexto, motivo: resultado.motivo, mensaje: resultado.mensaje ?? null, esperado: resultado.esperado ?? null, notificado: resultado.notificado === true },
        'Emisor de sincronización en pausa: no se actualiza la nube; el inventario local sigue operando',
      );
      return { accion: 'pausado', motivo: resultado.motivo, estado: respuesta.estado, notificado: resultado.notificado === true };
    }
    if (resultado.accion === 'esperar') {
      registro.warn({ ...contexto, esperarSegundos: resultado.esperarSegundos },
        'La nube pidió esperar (429): se reintenta el mismo lote cuando pase Retry-After');
      return { accion: 'esperar', estado: respuesta.estado, esperarSegundos: resultado.esperarSegundos };
    }
    if ((resultado.accion === 'dividido' || resultado.accion === 'rearmado') && resultado.lote) {
      registro.info(
        { ...contexto, accion: resultado.accion, motivo: resultado.motivo ?? null, siguienteDesdeSeq: resultado.lote.eventos[0].seq },
        resultado.accion === 'dividido' ? 'Lote demasiado grande (413): se envía la mitad' : 'Conflicto convergente (409): se reencadena y se reenvía',
      );
      if (envio === MAX_ENVIOS_POR_CICLO) {
        registro.warn({ ...contexto, motivo: 'limite-de-envios' },
          'Se alcanzó el máximo de envíos por ciclo; el resto se reintenta en el siguiente ciclo');
        return { accion: 'reintentar', motivo: 'limite-de-envios' };
      }
      lote = resultado.lote;
      continue;
    }
    registro.warn({ ...contexto, motivo: resultado.motivo ?? null },
      'La nube no confirmó el lote: se reintenta el mismo lote en el siguiente ciclo');
    return { accion: 'reintentar', motivo: resultado.motivo, estado: respuesta.estado };
  }
  return { accion: 'reintentar', motivo: 'limite-de-envios' };
};
