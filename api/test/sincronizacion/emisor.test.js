// @ts-check
// Emitter module (modulos/sincronizacion-nube/{dominio,casos-de-uso}.js): batch arming, the
// response table of protocolo §2.4-§2.5 and the N5 pause + notice. Runs on plain node --test with
// fake ports (in-memory outbox + scripted ClienteNube); no database and no installed dependencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { calcularHash, MODO_JCS, HASH_GENESIS } from '../../src/plataforma/sincronizacion/cadena.js';
import { ESQUEMA_VERSION } from '../../src/plataforma/sincronizacion/esquema.js';
import { REINTENTO_POR_DEFECTO_SEG, armarLote, procesarRespuesta } from '../../src/modulos/sincronizacion-nube/dominio.js';
import { cicloEmisor } from '../../src/modulos/sincronizacion-nube/casos-de-uso.js';

/** @param {string} texto @returns {string} */
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

const cadena = { calcularHash, MODO_JCS, HASH_GENESIS };
const reloj = { ahoraIso: () => '2026-12-15T10:00:00.000Z' };
const CREDENCIAL = 'credencial-de-prueba-0123456789';
const LIMITES = { loteMaxEventos: 500, loteMaxBytes: 5_000_000 };

/** @param {number} id */
const cambio = (id) => ({ tabla: 'proveedores', op: 'upsert', clave: { id }, fila: { id, nombre: `P${id}` } });

/**
 * In-memory outbox with the same semantics as plataforma/sincronizacion/cola.js.
 */
const crearColaFalsa = () => {
  /** @type {{ id: number, estado: 'pendiente' | 'confirmado', creadoEn: string, cambios: any[], seqEvento: number | null, hash: string | null }[]} */
  const filas = [];
  let siguienteId = 0;
  let estado = { ultimoSeqConfirmado: 0, ultimoHash: HASH_GENESIS, pausado: false, pausadoMotivo: null, pausadoEn: null };
  /** @type {{ confirmar: any[], reencolar: any[], asignarSeq: any[], guardarHash: any[], guardarEstadoEmisor: any[] }} */ const llamadas = { confirmar: [], reencolar: [], asignarSeq: [], guardarHash: [], guardarEstadoEmisor: [] };
  const pendientes = () => filas.filter((f) => f.estado === 'pendiente').sort((a, b) => a.id - b.id);
  const maxSeq = () => filas.reduce((m, f) => (f.seqEvento === null ? m : Math.max(m, f.seqEvento)), 0);
  const fila = (/** @type {number} */ id) => filas.find((f) => f.id === id);

  /** @param {number[]} ids @returns {number[]} */
  /** @param {any} ids */ const normalizar = (ids) => [...new Set(ids)];

  return {
    llamadas,
    agregar(/** @type {any[]} */ cambios) {
      const id = ++siguienteId;
      filas.push({ id, estado: 'pendiente', creadoEn: reloj.ahoraIso(), cambios, seqEvento: null, hash: null });
      return { id, creadoEn: reloj.ahoraIso() };
    },
    tomarPendientes(/** @type {number} */ limite, /** @type {number} */ maxBytes) {
      /** @type {any[]} */
      const salida = [];
      let bytes = 0;
      for (const f of pendientes().slice(0, limite)) {
        const tamano = Buffer.byteLength(JSON.stringify(f.cambios), 'utf8');
        if (salida.length > 0 && bytes + tamano > maxBytes) break;
        salida.push({ id: f.id, creadoEn: f.creadoEn, cambios: f.cambios, seqEvento: f.seqEvento });
        bytes += tamano;
      }
      return salida;
    },
    confirmar(/** @type {any} */ ids) {
      const lista = normalizar(/** @type {any} */ (ids));
      llamadas.confirmar.push(lista);
      return lista.reduce((total, id) => {
        const f = fila(id);
        if (f === undefined || f.estado !== 'pendiente') return total;
        f.estado = 'confirmado';
        return total + 1;
      }, 0);
    },
    reencolar(/** @type {any} */ ids) {
      const lista = normalizar(/** @type {any} */ (ids));
      llamadas.reencolar.push(lista);
      return lista.reduce((total, id) => {
        const f = fila(id);
        if (f === undefined) return total;
        f.estado = 'pendiente';
        f.seqEvento = null;
        f.hash = null;
        return total + 1;
      }, 0);
    },
    asignarSeq(/** @type {number[]} */ ids) {
      const lista = normalizar(/** @type {any} */ (ids));
      llamadas.asignarSeq.push(lista);
      let seq = maxSeq();
      return lista.map((id) => {
        const f = fila(id);
        const siguiente = seq + 1;
        if (f === undefined || f.estado !== 'pendiente' || f.seqEvento !== null) {
          throw new Error(`No se pudo asignar seq al evento ${id}: no está pendiente o ya tiene seq`);
        }
        f.seqEvento = siguiente;
        seq = siguiente;
        return siguiente;
      });
    },
    guardarHash(/** @type {number} */ id, /** @type {string} */ hash) {
      llamadas.guardarHash.push([id, hash]);
      const f = fila(id);
      if (f === undefined || f.estado !== 'pendiente') throw new Error(`No se pudo guardar el hash del evento ${id}`);
      f.hash = hash;
      return 1;
    },
    hashDeSeq(/** @type {number} */ seq) {
      if (seq === 0) return HASH_GENESIS;
      const f = filas.find((x) => x.seqEvento === seq);
      return f === undefined || f.hash === null ? null : f.hash;
    },
    idsDesdeSeq(/** @type {number} */ seq) {
      return filas.filter((f) => f.seqEvento !== null && f.seqEvento >= seq)
        .sort((a, b) => Number(a.seqEvento) - Number(b.seqEvento)).map((f) => f.id);
    },
    ultimoSeq: () => maxSeq(),
    leerEstadoEmisor: () => ({ ...estado }),
    guardarEstadoEmisor(/** @type {any} */ nuevo) {
      llamadas.guardarEstadoEmisor.push({ ...nuevo });
      estado = { ...nuevo };
      return { ...estado };
    },
    /** Test-only snapshot of rows and state. */
    foto: () => JSON.parse(JSON.stringify({ filas, estado })),
    /** Test-only view of one row. */
    fila: (/** @type {number} */ id) => JSON.parse(JSON.stringify(fila(id))),
  };
};

/**
 * Scripted ClienteNube: each enviarLote call consumes the next response (the last one repeats);
 * an Error instance is thrown (transport failure).
 * @param {{
 *   respuestas?: any[],
 *   notificar?: (datos: { credencial: string, evento: object }) => Promise<{ estado: number }>,
 * }} [opciones]
 */
const crearClienteFalso = ({ respuestas = [], notificar = async () => ({ estado: 201 }) } = {}) => {
  /** @type {any[]} */ const enviados = [];
  /** @type {any[]} */ const notificados = [];
  let i = 0;
  return {
    enviados,
    notificados,
    async enviarLote(/** @type {{ credencial: string, cuerpo: any }} */ datos) {
      enviados.push(JSON.parse(JSON.stringify(datos)));
      const siguiente = respuestas[Math.min(i++, respuestas.length - 1)];
      if (siguiente instanceof Error) throw siguiente;
      return siguiente;
    },
    async notificar(/** @type {{ credencial: string, evento: object }} */ datos) {
      notificados.push(JSON.parse(JSON.stringify(datos)));
      return notificar(datos);
    },
  };
};

const crearRegistro = () => {
  /** @type {{ nivel: string, obj: any, msg?: string }[]} */
  const entradas = [];
  const anotar = (/** @type {string} */ nivel) => (/** @type {any} */ obj, /** @type {string | undefined} */ msg) => {
    entradas.push({ nivel, obj, msg });
  };
  return { entradas, info: anotar('info'), warn: anotar('warn'), error: anotar('error'), debug: anotar('debug') };
};

/** ErrorNube-shaped transport failure (never imports dependencias). */
class ErrorNubeFalso extends Error {
  constructor(/** @type {string} */ codigo) {
    super('No se pudo conectar con la nube');
    this.name = 'ErrorNube';
    this.codigo = codigo;
  }
}

/** @param {ReturnType<typeof crearColaFalsa>} cola @param {any} clienteNube @param {any} [extra] */
const depsDe = (cola, clienteNube, extra = {}) => ({
  cola, clienteNube, credencial: CREDENCIAL, reloj, cadena, sha256, esquemaVersion: ESQUEMA_VERSION,
  ...LIMITES, ...extra,
});

/** @param {ReturnType<typeof crearColaFalsa>} cola @param {any} clienteNube @param {any} [extra] */
const depsCiclo = (cola, clienteNube, extra = {}) => ({
  cola, clienteNube, reloj,
  config: { habilitada: true, ...LIMITES },
  registro: crearRegistro(),
  cadena, sha256, esquemaVersion: ESQUEMA_VERSION, credencial: CREDENCIAL, ...extra,
});

/**
 * @param {ReturnType<typeof crearColaFalsa>} cola
 * @param {number} [loteMaxEventos]
 * @param {number} [loteMaxBytes]
 */
const armar = (cola, loteMaxEventos = LIMITES.loteMaxEventos, loteMaxBytes = LIMITES.loteMaxBytes) =>
  armarLote({ cola, cadena: /** @type {any} */ (cadena), sha256, esquemaVersion: ESQUEMA_VERSION, loteMaxEventos, loteMaxBytes });

/** @param {any} lote */
const seqsDe = (lote) => lote.eventos.map((/** @type {any} */ e) => e.seq);

/**
 * Recomputes the expected chain over the given cambios arrays (seq 1..n from genesis) to compare
 * against what armarLote produced.
 * @param {any[][]} cambiosPorEvento
 */
const cadenaEsperada = (cambiosPorEvento) => {
  let hashPrevio = HASH_GENESIS;
  return cambiosPorEvento.map((cambios, i) => {
    const seq = i + 1;
    const hash = calcularHash({ seq, cambios }, hashPrevio, sha256, MODO_JCS);
    const evento = { seq, hashPrevio, hash, cambios };
    hashPrevio = hash;
    return evento;
  });
};

// ---- armarLote ----

test('armarLote: contiguous seq from genesis, JCS chain, envelope shape and stored hashes', () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  cola.agregar([cambio(3)]);

  const lote = armar(cola);
  const esperados = cadenaEsperada([[cambio(1)], [cambio(2)], [cambio(3)]]);

  assert.deepEqual(seqsDe(lote), [1, 2, 3]);
  assert.deepEqual(lote.ids, [1, 2, 3]);
  for (let i = 0; i < 3; i++) {
    assert.equal(lote.eventos[i].hashPrevio, esperados[i].hashPrevio);
    assert.equal(lote.eventos[i].hash, esperados[i].hash);
    assert.equal(cola.fila(i + 1).hash, esperados[i].hash);
    assert.equal(cola.fila(i + 1).seqEvento, i + 1);
  }
  assert.equal(lote.eventos[0].hashPrevio, HASH_GENESIS);
  assert.deepEqual(lote.sobre, {
    schemaVersion: ESQUEMA_VERSION,
    eventos: esperados.map(({ seq, hashPrevio, hash, cambios }) => ({ seq, hashPrevio, hash, cambios })),
  });
  assert.equal(Object.hasOwn(lote.sobre.eventos[0], 'id'), false);
  assert.equal(lote.bytes, Buffer.byteLength(JSON.stringify(lote.sobre), 'utf8'));
});

test('armarLote: empty outbox gives an empty batch and touches nothing', () => {
  const cola = crearColaFalsa();
  const lote = armar(cola);
  assert.deepEqual(lote, { eventos: [], ids: [], sobre: null, bytes: 0 });
  assert.deepEqual(cola.llamadas.asignarSeq, []);
});

test('armarLote: reuses the seq and hash of rows already armed (retry of the same ids)', () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const primero = armar(cola);
  const segundo = armar(cola);
  assert.deepEqual(segundo.eventos, primero.eventos);
  assert.deepEqual(cola.llamadas.asignarSeq, [[1, 2]]);
});

test('armarLote: chains from the emitter state after a confirmation and respects loteMaxEventos', () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const primero = armar(cola, 2);
  const cliente = crearClienteFalso();
  return procesarRespuesta(
    { estado: 200, cuerpo: { aceptadoHasta: 2, hash: primero.eventos[1].hash, duplicado: false } },
    primero, depsDe(cola, cliente),
  ).then(() => {
    cola.agregar([cambio(3)]);
    cola.agregar([cambio(4)]);
    cola.agregar([cambio(5)]);
    const segundo = armar(cola, 2);
    assert.deepEqual(seqsDe(segundo), [3, 4]);
    assert.equal(segundo.eventos[0].hashPrevio, primero.eventos[1].hash);
    assert.equal(segundo.eventos[0].hash,
      calcularHash({ seq: 3, cambios: [cambio(3)] }, primero.eventos[1].hash, sha256, MODO_JCS));
  });
});

test('armarLote: trims trailing events that do not fit in loteMaxBytes and re-queues them', () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  cola.agregar([cambio(3)]);
  const completo = armar(cola);
  // Snapshot the armed rows, then re-encolar everything to start over with a tight byte limit.
  cola.reencolar(completo.ids);
  const unEvento = Buffer.byteLength(JSON.stringify(/** @type {any} */ (completo.sobre).eventos[0]), 'utf8');
  const limite = unEvento * 2 + 40;
  const recortado = armar(cola, 10, limite);
  assert.ok(recortado.bytes <= limite);
  assert.ok(recortado.eventos.length >= 1 && recortado.eventos.length < 3);
  assert.deepEqual(seqsDe(recortado), recortado.eventos.map((_e, i) => i + 1));
  // The trimmed rows are pending again with no seq, so the next cycle re-arms them.
  const recortados = cola.foto().filas.filter((/** @type {any} */ f) => f.estado === 'pendiente' && f.seqEvento === null);
  assert.equal(recortados.length, 3 - recortado.eventos.length);
});

// ---- response table ----

test('200: confirms the batch, persists the confirmed head and reports duplicado false', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta(
    { estado: 200, cuerpo: { aceptadoHasta: 2, hash: lote.eventos[1].hash, duplicado: false } },
    lote, depsDe(cola, cliente),
  );
  assert.deepEqual(r, { accion: 'confirmado', estado: 200, duplicado: false, aceptadoHasta: 2 });
  assert.equal(cola.fila(1).estado, 'confirmado');
  assert.equal(cola.fila(2).estado, 'confirmado');
  assert.deepEqual(cola.leerEstadoEmisor(), {
    ultimoSeqConfirmado: 2, ultimoHash: lote.eventos[1].hash, pausado: false, pausadoMotivo: null, pausadoEn: null,
  });
  assert.equal(cola.llamadas.confirmar.length, 1);
});

test('200 duplicado:true (resent batch whose 200 was lost) also confirms', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta(
    { estado: 200, cuerpo: { aceptadoHasta: 1, hash: lote.eventos[0].hash, duplicado: true } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'confirmado');
  assert.equal(r.duplicado, true);
  assert.equal(r.aceptadoHasta, 1);
  assert.equal(cola.fila(1).estado, 'confirmado');
});

test('200 overlap: confirms only up to aceptadoHasta and keeps the rest pending with its seq', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  cola.agregar([cambio(3)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta(
    { estado: 200, cuerpo: { aceptadoHasta: 2, hash: lote.eventos[1].hash, duplicado: false } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'confirmado');
  assert.equal(cola.fila(1).estado, 'confirmado');
  assert.equal(cola.fila(2).estado, 'confirmado');
  assert.equal(cola.fila(3).estado, 'pendiente');
  assert.equal(cola.fila(3).seqEvento, 3);
  assert.equal(cola.leerEstadoEmisor().ultimoSeqConfirmado, 2);
  // Next batch resends the armed tail with the same seq and hash.
  const siguiente = armar(cola);
  assert.deepEqual(siguiente.eventos.map((e) => e.seq), [3]);
  assert.equal(siguiente.eventos[0].hash, lote.eventos[2].hash);
});

test('200 with an unusable body retries without changing the outbox', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const r = await procesarRespuesta({ estado: 200, cuerpo: { aceptadoHasta: 'x', hash: 'zz' } }, lote, depsDe(cola, crearClienteFalso()));
  assert.equal(r.accion, 'reintentar');
  assert.equal(r.motivo, 'respuesta-200-invalida');
  assert.deepEqual(cola.foto(), antes);
});

test('409 convergente inside the batch: confirms below esperado, re-chains and resends the same ids', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  cola.agregar([cambio(3)]);
  const lote = armar(cola);
  const h1 = lote.eventos[0].hash;
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta(
    { estado: 409, cuerpo: { mensaje: 'Cadena divergente', esperado: { seq: 2, hashPrevio: h1 } } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'rearmado');
  assert.ok(r.lote);
  assert.deepEqual(seqsDe(r.lote), [2, 3]);
  assert.deepEqual(r.lote.ids, [2, 3]);
  assert.equal(r.lote.eventos[0].hashPrevio, h1);
  assert.equal(r.lote.eventos[0].hash, lote.eventos[1].hash);
  assert.equal(r.lote.eventos[1].hash, lote.eventos[2].hash);
  assert.equal(cola.fila(1).estado, 'confirmado');
  assert.equal(cola.fila(2).seqEvento, 2);
  assert.deepEqual(cola.leerEstadoEmisor(), {
    ultimoSeqConfirmado: 1, ultimoHash: h1, pausado: false, pausadoMotivo: null, pausadoEn: null,
  });
  assert.equal(cliente.notificados.length, 0);
});

test('409 convergente with the cloud behind: re-queues from esperado.seq including confirmed rows and resends them', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const primero = armar(cola);
  const cliente = crearClienteFalso();
  await procesarRespuesta(
    { estado: 200, cuerpo: { aceptadoHasta: 2, hash: primero.eventos[1].hash, duplicado: false } },
    primero, depsDe(cola, cliente),
  );
  cola.agregar([cambio(3)]);
  const lote = armar(cola);
  const r = await procesarRespuesta(
    { estado: 409, cuerpo: { mensaje: 'Lote fuera de secuencia', esperado: { seq: 1, hashPrevio: HASH_GENESIS } } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'rearmado');
  assert.ok(r.lote);
  assert.deepEqual(seqsDe(r.lote), [1, 2, 3]);
  assert.deepEqual(r.lote.ids, [1, 2, 3]);
  assert.deepEqual(r.lote.eventos.map((e) => e.hash), [
    primero.eventos[0].hash, primero.eventos[1].hash, lote.eventos[0].hash,
  ]);
  assert.deepEqual(cola.leerEstadoEmisor(), {
    ultimoSeqConfirmado: 0, ultimoHash: HASH_GENESIS, pausado: false, pausadoMotivo: null, pausadoEn: null,
  });
  assert.equal(cola.fila(1).estado, 'pendiente');
  assert.equal(cola.fila(2).estado, 'pendiente');
});

test('409 no convergente (hash mismatch): N5 pauses with divergencia, notifies the cloud and keeps the rows', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const antes = cola.foto().filas;
  const r = await procesarRespuesta(
    {
      estado: 409,
      cuerpo: { mensaje: 'Cadena divergente', esperado: { seq: 1, hashPrevio: 'a'.repeat(64) } },
    },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'divergencia');
  assert.equal(r.notificado, true);
  assert.deepEqual(cola.leerEstadoEmisor(), {
    ultimoSeqConfirmado: 0, ultimoHash: HASH_GENESIS,
    pausado: true, pausadoMotivo: 'divergencia', pausadoEn: reloj.ahoraIso(),
  });
  assert.equal(cliente.notificados.length, 1);
  assert.equal(cliente.notificados[0].credencial, CREDENCIAL);
  const evento = cliente.notificados[0].evento;
  assert.equal(evento.tipo, 'divergencia');
  assert.equal(evento.motivo, 'divergencia');
  assert.equal(evento.mensaje, 'Cadena divergente');
  assert.deepEqual(evento.esperado, { seq: 1, hashPrevio: 'a'.repeat(64) });
  assert.deepEqual(evento.local, {
    ultimoSeqConfirmado: 0, ultimoHash: HASH_GENESIS, ultimoSeq: 2, loteDesdeSeq: 1, loteHastaSeq: 2,
  });
  assert.equal(evento.ocurridoEn, reloj.ahoraIso());
  // No blind retry: nothing was confirmed, re-queued or re-assigned.
  assert.deepEqual(cola.llamadas.confirmar, []);
  assert.deepEqual(cola.llamadas.reencolar, []);
  assert.deepEqual(cola.foto().filas, antes);
});

test('409 no convergente when esperado.seq is beyond the local chain plus one: also N5 pause', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta(
    { estado: 409, cuerpo: { mensaje: 'Lote fuera de secuencia', esperado: { seq: 7, hashPrevio: 'b'.repeat(64) } } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'divergencia');
  assert.equal(cola.leerEstadoEmisor().pausado, true);
  assert.equal(cliente.notificados.length, 1);
});

test('409 without a usable esperado: N5 pause with esperado null', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta({ estado: 409, cuerpo: { mensaje: 'Lote fuera de secuencia' } }, lote, depsDe(cola, cliente));
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'divergencia');
  assert.equal(cliente.notificados[0].evento.esperado, null);
});

test('N5: a failed notice never undoes the pause nor throws (local inventory keeps operating)', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso({
    notificar: async () => { throw new Error('nube caída'); },
  });
  const r = await procesarRespuesta(
    { estado: 409, cuerpo: { mensaje: 'Cadena divergente', esperado: { seq: 1, hashPrevio: 'c'.repeat(64) } } },
    lote, depsDe(cola, cliente),
  );
  assert.equal(r.accion, 'pausado');
  assert.equal(r.notificado, false);
  assert.equal(cola.leerEstadoEmisor().pausado, true);
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'divergencia');
});

test('413 with several events: splits in half and hands the first half to send now', async () => {
  const cola = crearColaFalsa();
  for (let i = 1; i <= 4; i++) cola.agregar([cambio(i)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta({ estado: 413, cuerpo: { mensaje: 'El lote excede el tamaño máximo' } }, lote, depsDe(cola, cliente));
  assert.equal(r.accion, 'dividido');
  assert.ok(r.lote);
  assert.deepEqual(seqsDe(r.lote), [1, 2]);
  assert.deepEqual(r.lote.ids, [1, 2]);
  assert.equal(r.lote.eventos[0].hash, lote.eventos[0].hash);
  assert.equal(r.lote.eventos[1].hash, lote.eventos[1].hash);
  assert.ok(r.lote.bytes < lote.bytes);
  assert.deepEqual(/** @type {any} */ (r.lote.sobre).schemaVersion, ESQUEMA_VERSION);
  assert.deepEqual(cola.foto(), antes);
});

test('413 on a single event: pauses with lote-grande', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta({ estado: 413, cuerpo: {} }, lote, depsDe(cola, cliente));
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'lote-grande');
  assert.equal(cola.leerEstadoEmisor().pausado, true);
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'lote-grande');
  assert.equal(cliente.notificados.length, 0);
});

test('429: honours Retry-After in whole seconds without touching the outbox', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const cliente = crearClienteFalso();
  const conCabecera = await procesarRespuesta(
    { estado: 429, cuerpo: { mensaje: 'Demasiadas solicitudes. Intente más tarde' }, cabeceras: { retryAfter: '30' } },
    lote, depsDe(cola, cliente),
  );
  assert.deepEqual(conCabecera, { accion: 'esperar', estado: 429, esperarSegundos: 30 });
  const sinCabecera = await procesarRespuesta({ estado: 429, cuerpo: {} }, lote, depsDe(cola, cliente));
  assert.equal(sinCabecera.esperarSegundos, REINTENTO_POR_DEFECTO_SEG);
  const basura = await procesarRespuesta({ estado: 429, cuerpo: {}, cabeceras: { retryAfter: 'pronto' } }, lote, depsDe(cola, cliente));
  assert.equal(basura.esperarSegundos, REINTENTO_POR_DEFECTO_SEG);
  const cero = await procesarRespuesta({ estado: 429, cuerpo: {}, cabeceras: { retryAfter: '0' } }, lote, depsDe(cola, cliente));
  assert.equal(cero.esperarSegundos, 0);
  assert.deepEqual(cola.foto(), antes);
});

test('400: pauses with rechazado, keeps the reason and never drops the batch', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const r = await procesarRespuesta(
    { estado: 400, cuerpo: { mensaje: 'eventos.0.cambios.0.tabla: tabla no replicada en schemaVersion 1' } },
    lote, depsDe(cola, crearClienteFalso()),
  );
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'rechazado');
  assert.equal(r.mensaje, 'eventos.0.cambios.0.tabla: tabla no replicada en schemaVersion 1');
  assert.equal(cola.leerEstadoEmisor().pausado, true);
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'rechazado');
  // Only the pause flag changed: every row stays pending with its seq and hash.
  assert.deepEqual(cola.foto().filas, antes.filas);
});

test('401: pauses with credencial and notifies nothing', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const cliente = crearClienteFalso();
  const r = await procesarRespuesta({ estado: 401, cuerpo: { mensaje: 'Credencial de instalacion invalida' } }, lote, depsDe(cola, cliente));
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'credencial');
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'credencial');
  assert.equal(cliente.notificados.length, 0);
  assert.deepEqual(cola.foto().filas, antes.filas);
});

test('500, 503 and unknown statuses: retry the same ids later with the outbox untouched', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const lote = armar(cola);
  const antes = cola.foto();
  const cliente = crearClienteFalso();
  for (const estado of [500, 503, 404]) {
    const r = await procesarRespuesta({ estado, cuerpo: {} }, lote, depsDe(cola, cliente));
    assert.equal(r.accion, 'reintentar');
    assert.equal(r.estado, estado);
    assert.deepEqual(cola.foto(), antes);
  }
  const siguiente = armar(cola);
  assert.deepEqual(siguiente.eventos, lote.eventos);
});

// ---- cicloEmisor ----

test('cicloEmisor: no-op when NUBE_SYNC_HABILITADA is off, logging the reason', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({ respuestas: [{ estado: 200, cuerpo: {} }] });
  const registro = crearRegistro();
  const antes = cola.foto();
  const r = await cicloEmisor({
    ...depsCiclo(cola, cliente),
    config: { habilitada: false, ...LIMITES },
    registro,
  });
  assert.deepEqual(r, { accion: 'inactivo' });
  assert.equal(cliente.enviados.length, 0);
  assert.equal(registro.entradas.length, 1);
  assert.equal(registro.entradas[0].nivel, 'info');
  assert.deepEqual(cola.foto(), antes);
});

test('cicloEmisor: no-op while the emitter is paused for a divergence, without sending', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({ respuestas: [{ estado: 200, cuerpo: {} }] });
  cola.guardarEstadoEmisor({
    ultimoSeqConfirmado: 0, ultimoHash: HASH_GENESIS, pausado: true, pausadoMotivo: 'divergencia', pausadoEn: reloj.ahoraIso(),
  });
  const registro = crearRegistro();
  const r = await cicloEmisor({ ...depsCiclo(cola, cliente), registro });
  assert.equal(r.accion, 'pausado');
  assert.equal(r.motivo, 'divergencia');
  assert.equal(cliente.enviados.length, 0);
  assert.equal(registro.entradas[0].nivel, 'warn');
});

test('cicloEmisor: no-op without a credential and without pending events', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({ respuestas: [{ estado: 200, cuerpo: {} }] });
  const sinCredencial = await cicloEmisor(depsCiclo(cola, cliente, { credencial: null }));
  assert.equal(sinCredencial.accion, 'sin-credencial');
  assert.equal(cliente.enviados.length, 0);

  const vacia = crearColaFalsa();
  const sinPendientes = await cicloEmisor(depsCiclo(vacia, cliente));
  assert.equal(sinPendientes.accion, 'sin-pendientes');
  assert.equal(cliente.enviados.length, 0);
});

test('cicloEmisor: happy path sends the envelope, confirms and persists the head; never logs the credential', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  const registro = crearRegistro();
  // The hash the cloud reports: recomputed from the expected chain.
  const h2 = cadenaEsperada([[cambio(1)], [cambio(2)]])[1].hash;
  const clienteBien = crearClienteFalso({ respuestas: [{ estado: 200, cuerpo: { aceptadoHasta: 2, hash: h2, duplicado: false } }] });
  const r = await cicloEmisor({ ...depsCiclo(cola, clienteBien), registro });
  assert.equal(r.accion, 'confirmado');
  assert.equal(clienteBien.enviados.length, 1);
  const enviado = clienteBien.enviados[0].cuerpo;
  assert.equal(enviado.schemaVersion, ESQUEMA_VERSION);
  assert.deepEqual(enviado.eventos.map((/** @type {any} */ e) => e.seq), [1, 2]);
  assert.equal(enviado.eventos[1].hash, h2);
  assert.equal(clienteBien.enviados[0].credencial, CREDENCIAL);
  assert.deepEqual(cola.leerEstadoEmisor(), {
    ultimoSeqConfirmado: 2, ultimoHash: h2, pausado: false, pausadoMotivo: null, pausadoEn: null,
  });
  assert.ok(!JSON.stringify(registro.entradas).includes(CREDENCIAL), 'the credential never reaches the log');
});

test('cicloEmisor: a transport error (ErrorNube) leaves the outbox untouched and the next cycle resends the same ids', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  // The first cycle arms the batch; the transport error must not confirm, re-queue or pause anything.
  for (const codigo of ['NUBE_RED', 'NUBE_TIMEOUT', 'NUBE_URL']) {
    const cliente = crearClienteFalso({ respuestas: [new ErrorNubeFalso(codigo)] });
    const registro = crearRegistro();
    const r = await cicloEmisor({ ...depsCiclo(cola, cliente), registro });
    const armado = cola.foto();
    assert.deepEqual(r, { accion: 'reintentar', motivo: 'transporte' });
    assert.equal(cliente.enviados.length, 1);
    assert.equal(armado.filas[0].estado, 'pendiente');
    assert.equal(armado.filas[0].seqEvento, 1);
    assert.equal(armado.estado.pausado, false);
    assert.equal(registro.entradas[0].nivel, 'warn');
    assert.equal(registro.entradas[0].obj.codigo, codigo);
    assert.ok(!JSON.stringify(registro.entradas).includes(CREDENCIAL));
    // The next cycle re-arms the same ids with the same seq and hash.
    const siguiente = crearClienteFalso({ respuestas: [new ErrorNubeFalso(codigo)] });
    await cicloEmisor(depsCiclo(cola, siguiente));
    assert.deepEqual(cola.foto(), armado);
  }
  const h2 = cadenaEsperada([[cambio(1)], [cambio(2)]])[1].hash;
  const cliente = crearClienteFalso({ respuestas: [{ estado: 200, cuerpo: { aceptadoHasta: 2, hash: h2, duplicado: false } }] });
  const r = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(r.accion, 'confirmado');
  assert.deepEqual(cliente.enviados[0].cuerpo.eventos.map((/** @type {any} */ e) => e.seq), [1, 2]);
  assert.equal(cliente.enviados[0].cuerpo.eventos[1].hash, h2);
});

test('cicloEmisor: 413 splits and resends the first half in the same pass; the rest goes out next cycle', async () => {
  const cola = crearColaFalsa();
  for (let i = 1; i <= 4; i++) cola.agregar([cambio(i)]);
  const esperada = cadenaEsperada([[cambio(1)], [cambio(2)], [cambio(3)], [cambio(4)]]);
  const cliente = crearClienteFalso({
    respuestas: [
      { estado: 413, cuerpo: { mensaje: 'El lote excede el tamaño máximo' } },
      { estado: 200, cuerpo: { aceptadoHasta: 2, hash: esperada[1].hash, duplicado: false } },
      { estado: 200, cuerpo: { aceptadoHasta: 4, hash: esperada[3].hash, duplicado: false } },
    ],
  });
  const r = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(r.accion, 'confirmado');
  assert.equal(cliente.enviados.length, 2);
  assert.deepEqual(cliente.enviados[0].cuerpo.eventos.map((/** @type {any} */ e) => e.seq), [1, 2, 3, 4]);
  assert.deepEqual(cliente.enviados[1].cuerpo.eventos.map((/** @type {any} */ e) => e.seq), [1, 2]);
  assert.equal(cola.fila(1).estado, 'confirmado');
  assert.equal(cola.fila(2).estado, 'confirmado');
  assert.equal(cola.fila(3).estado, 'pendiente');
  assert.equal(cola.fila(4).estado, 'pendiente');

  const segundo = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(segundo.accion, 'confirmado');
  assert.equal(cliente.enviados.length, 3);
  assert.deepEqual(cliente.enviados[2].cuerpo.eventos.map((/** @type {any} */ e) => e.seq), [3, 4]);
  assert.equal(cliente.enviados[2].cuerpo.eventos[0].hash, esperada[2].hash);
  assert.equal(cliente.enviados[2].cuerpo.eventos[1].hash, esperada[3].hash);
  assert.equal(cola.fila(3).estado, 'confirmado');
  assert.equal(cola.fila(4).estado, 'confirmado');
  assert.equal(cola.leerEstadoEmisor().ultimoSeqConfirmado, 4);
});

test('cicloEmisor: a convergent 409 resends the re-chained batch in the same pass', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  cola.agregar([cambio(2)]);
  cola.agregar([cambio(3)]);
  const esperada = cadenaEsperada([[cambio(1)], [cambio(2)], [cambio(3)]]);
  const cliente = crearClienteFalso({
    respuestas: [
      { estado: 409, cuerpo: { mensaje: 'Cadena divergente', esperado: { seq: 2, hashPrevio: esperada[0].hash } } },
      { estado: 200, cuerpo: { aceptadoHasta: 3, hash: esperada[2].hash, duplicado: false } },
    ],
  });
  const r = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(r.accion, 'confirmado');
  assert.equal(cliente.enviados.length, 2);
  assert.deepEqual(cliente.enviados[1].cuerpo.eventos.map((/** @type {any} */ e) => e.seq), [2, 3]);
  assert.equal(cliente.enviados[1].cuerpo.eventos[0].hashPrevio, esperada[0].hash);
  assert.equal(cliente.enviados[1].cuerpo.eventos[0].hash, esperada[1].hash);
  assert.equal(cliente.enviados[1].cuerpo.eventos[1].hash, esperada[2].hash);
  assert.equal(cola.fila(1).estado, 'confirmado');
  assert.equal(cola.fila(2).estado, 'confirmado');
  assert.equal(cola.fila(3).estado, 'confirmado');
});

test('cicloEmisor: 429 sends once, reports the wait and does not retry in the same pass', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({
    respuestas: [{ estado: 429, cuerpo: { mensaje: 'Demasiadas solicitudes. Intente más tarde' }, cabeceras: { retryAfter: '45' } }],
  });
  const r = await cicloEmisor(depsCiclo(cola, cliente));
  assert.deepEqual(r, { accion: 'esperar', estado: 429, esperarSegundos: 45 });
  assert.equal(cliente.enviados.length, 1);
  assert.equal(cola.fila(1).estado, 'pendiente');
  assert.equal(cola.leerEstadoEmisor().pausado, false);
});

test('cicloEmisor: 503 retries the same ids next cycle and 401 pauses without another send', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({
    respuestas: [
      { estado: 503, cuerpo: { mensaje: 'Servicio no disponible. Intente más tarde' } },
      { estado: 401, cuerpo: { mensaje: 'Credencial de instalacion invalida' } },
    ],
  });
  const primera = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(primera.accion, 'reintentar');
  assert.equal(cola.fila(1).estado, 'pendiente');
  const segunda = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(segunda.accion, 'pausado');
  assert.equal(segunda.motivo, 'credencial');
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'credencial');
  const tercera = await cicloEmisor(depsCiclo(cola, cliente));
  assert.equal(tercera.accion, 'pausado');
  assert.equal(cliente.enviados.length, 2);
});

test('cicloEmisor: N5 divergence pauses the emitter and notifies once; later cycles are no-ops', async () => {
  const cola = crearColaFalsa();
  cola.agregar([cambio(1)]);
  const cliente = crearClienteFalso({
    respuestas: [{ estado: 409, cuerpo: { mensaje: 'Cadena divergente', esperado: { seq: 4, hashPrevio: 'd'.repeat(64) } } }],
  });
  const registro = crearRegistro();
  const primera = await cicloEmisor({ ...depsCiclo(cola, cliente), registro });
  assert.equal(primera.accion, 'pausado');
  assert.equal(primera.motivo, 'divergencia');
  assert.equal(primera.notificado, true);
  assert.equal(cliente.notificados.length, 1);
  assert.equal(cliente.notificados[0].evento.tipo, 'divergencia');
  assert.equal(cola.leerEstadoEmisor().pausado, true);
  assert.equal(cola.leerEstadoEmisor().pausadoMotivo, 'divergencia');
  assert.equal(cola.leerEstadoEmisor().pausadoEn, reloj.ahoraIso());
  assert.equal(cola.fila(1).estado, 'pendiente');

  const segunda = await cicloEmisor({ ...depsCiclo(cola, cliente), registro });
  assert.equal(segunda.accion, 'pausado');
  assert.equal(cliente.enviados.length, 1);
  assert.equal(cliente.notificados.length, 1);
});
