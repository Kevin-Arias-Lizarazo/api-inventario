// @ts-check
// ClienteNube fetch port: raw categorized outcomes, credential read per request, no real network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { crearClienteNubeFetch } from '../../src/dependencias/cliente-nube-fetch.js';

const URL_NUBE = 'https://nube.example';

/**
 * @param {(dir: string, archivo: string) => Promise<void> | void} fn
 * @param {string} [contenido]
 */
const conCredencial = async (fn, contenido = 'credencial-instalacion\n') => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cliente-nube-'));
  const archivo = path.join(dir, 'credencial');
  writeFileSync(archivo, contenido, { mode: 0o600 });
  try {
    await fn(dir, archivo);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * @param {number} status
 * @param {object} [cuerpo]
 * @param {Record<string, string>} [cabeceras]
 */
const respuesta = (status, cuerpo, cabeceras = {}) =>
  new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), {
    status,
    headers: { 'content-type': 'application/json', ...cabeceras },
  });

/**
 * @param {number} status
 * @param {object} [cuerpo]
 * @param {Record<string, string>} [cabeceras]
 */
const fetchQueResponde = (status, cuerpo, cabeceras) => {
  /** @type {{ url: string, init: RequestInit | undefined }[]} */
  const llamadas = [];
  /** @type {typeof globalThis.fetch} */
  const fetchFalso = async (entrada, init) => {
    llamadas.push({ url: String(entrada), init });
    return respuesta(status, cuerpo, cabeceras);
  };
  return { llamadas, fetchFalso };
};

/** @type {import('../../src/dependencias/contratos.js').LoteSincronizacion} */
const LOTE = {
  schemaVersion: 1,
  eventos: [
    {
      seq: 1,
      hashPrevio: '0'.repeat(64),
      hash: 'b'.repeat(64),
      cambios: [
        { tabla: 'proveedores', op: 'upsert', clave: { id: 3 }, fila: { id: 3, nombre: 'A' } },
      ],
    },
  ],
};

// ---- POST /api/sincronizacion/lotes ----

test('enviarLote posts the envelope with Bearer and maps 200 to aceptado', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { llamadas, fetchFalso } = fetchQueResponde(200, {
      aceptadoHasta: 5,
      hash: 'a'.repeat(64),
      duplicado: false,
    });
    const cliente = crearClienteNubeFetch({ url: `${URL_NUBE}/`, archivoCredencial: archivo, fetch: fetchFalso });
    const resultado = await cliente.enviarLote(LOTE);
    assert.deepEqual(resultado, {
      tipo: 'aceptado',
      estado: 200,
      aceptadoHasta: 5,
      hash: 'a'.repeat(64),
      duplicado: false,
    });
    assert.equal(llamadas.length, 1);
    const llamada = llamadas[0];
    assert.equal(llamada.url, `${URL_NUBE}/api/sincronizacion/lotes`);
    assert.equal(llamada.init?.method, 'POST');
    const cabeceras = new Headers(llamada.init?.headers);
    assert.equal(cabeceras.get('authorization'), 'Bearer credencial-instalacion');
    assert.equal(cabeceras.get('content-type'), 'application/json');
    assert.deepEqual(JSON.parse(String(llamada.init?.body)), LOTE);
    assert.ok(!llamada.url.includes('credencial'), 'credential never travels in the URL');
  });
});

test('enviarLote maps a duplicate 200 (duplicado:true) as the same aceptado outcome', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(200, {
      aceptadoHasta: 12,
      hash: 'd'.repeat(64),
      duplicado: true,
    });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'aceptado',
      estado: 200,
      aceptadoHasta: 12,
      hash: 'd'.repeat(64),
      duplicado: true,
    });
  });
});

test('enviarLote maps both 409 messages to conflicto with the raw esperado cursor', async () => {
  await conCredencial(async (_dir, archivo) => {
    const esperado = { seq: 7, hashPrevio: 'c'.repeat(64) };
    for (const mensaje of ['Lote fuera de secuencia', 'Cadena divergente']) {
      const { fetchFalso } = fetchQueResponde(409, { mensaje, esperado });
      const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
      assert.deepEqual(await cliente.enviarLote(LOTE), {
        tipo: 'conflicto',
        estado: 409,
        mensaje,
        esperado,
      });
    }
  });
});

test('enviarLote maps 400 to invalido', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(400, { mensaje: 'eventos: debe tener al menos un evento' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'invalido',
      estado: 400,
      mensaje: 'eventos: debe tener al menos un evento',
    });
  });
});

test('enviarLote maps 401 to no-autorizado', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(401, { mensaje: 'Credencial de instalacion invalida' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'no-autorizado',
      estado: 401,
      mensaje: 'Credencial de instalacion invalida',
    });
  });
});

test('enviarLote maps 413 to demasiado-grande', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(413, { mensaje: 'El lote excede el tamaño máximo' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'demasiado-grande',
      estado: 413,
      mensaje: 'El lote excede el tamaño máximo',
    });
  });
});

test('enviarLote maps 429 with Retry-After seconds (and without the header as null)', async () => {
  await conCredencial(async (_dir, archivo) => {
    const conCabecera = fetchQueResponde(
      429,
      { mensaje: 'Demasiadas solicitudes. Intente más tarde' },
      { 'Retry-After': '120' },
    );
    const clienteConCabecera = crearClienteNubeFetch({
      url: URL_NUBE,
      archivoCredencial: archivo,
      fetch: conCabecera.fetchFalso,
    });
    assert.deepEqual(await clienteConCabecera.enviarLote(LOTE), {
      tipo: 'limite',
      estado: 429,
      mensaje: 'Demasiadas solicitudes. Intente más tarde',
      retryAfterSeg: 120,
    });

    const sinCabecera = fetchQueResponde(429, { mensaje: 'Demasiados intentos. Espere unos minutos' });
    const clienteSinCabecera = crearClienteNubeFetch({
      url: URL_NUBE,
      archivoCredencial: archivo,
      fetch: sinCabecera.fetchFalso,
    });
    assert.deepEqual(await clienteSinCabecera.enviarLote(LOTE), {
      tipo: 'limite',
      estado: 429,
      mensaje: 'Demasiados intentos. Espere unos minutos',
      retryAfterSeg: null,
    });
  });
});

test('enviarLote maps 500 to error-servidor', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(500, { mensaje: 'Error interno', requestId: 'req-500' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'error-servidor',
      estado: 500,
      mensaje: 'Error interno',
      requestId: 'req-500',
    });
  });
});

test('enviarLote maps the 503 quarantine to no-disponible', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(503, { mensaje: 'Servicio en cuarentena' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'no-disponible',
      estado: 503,
      mensaje: 'Servicio en cuarentena',
      requestId: null,
    });
  });
});

test('enviarLote maps an unknown status to inesperado', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { fetchFalso } = fetchQueResponde(418, { mensaje: 'Soy una tetera' });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    assert.deepEqual(await cliente.enviarLote(LOTE), {
      tipo: 'inesperado',
      estado: 418,
      mensaje: 'Soy una tetera',
    });
  });
});

// ---- GET /api/sincronizacion/estado ----

test('leerEstado GETs /api/sincronizacion/estado with Bearer and returns the remote state', async () => {
  await conCredencial(async (_dir, archivo) => {
    const estado = {
      ultimoSeqConfirmado: 41,
      ultimaConfirmacion: '2026-12-15T14:00:00.000Z',
      ultimoSeqAplicado: 41,
      pendientesAplicar: 0,
      ultimoErrorAplicacion: null,
      versionEsquemaSoportada: [1],
    };
    const { llamadas, fetchFalso } = fetchQueResponde(200, estado);
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    const resultado = await cliente.leerEstado();
    assert.deepEqual(resultado, { tipo: 'estado', estado: 200, estadoRemoto: estado });
    const llamada = llamadas[0];
    assert.equal(llamada.url, `${URL_NUBE}/api/sincronizacion/estado`);
    assert.equal(llamada.init?.method, 'GET');
    assert.equal(new Headers(llamada.init?.headers).get('authorization'), 'Bearer credencial-instalacion');
    assert.equal(llamada.init?.body, undefined);
  });
});

test('leerEstado preserves a non-null ultimoErrorAplicacion and maps error statuses', async () => {
  await conCredencial(async (_dir, archivo) => {
    const estado = {
      ultimoSeqConfirmado: 10,
      ultimaConfirmacion: null,
      ultimoSeqAplicado: 9,
      pendientesAplicar: 1,
      ultimoErrorAplicacion: { seq: 10, mensaje: 'El cambio nombra una tabla que no existe en el esquema replicado', fecha: '2026-12-15T14:05:00.000Z' },
      versionEsquemaSoportada: [1],
    };
    const ok = fetchQueResponde(200, estado);
    const clienteOk = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: ok.fetchFalso });
    assert.deepEqual(await clienteOk.leerEstado(), { tipo: 'estado', estado: 200, estadoRemoto: estado });

    const limite = fetchQueResponde(429, { mensaje: 'Demasiadas solicitudes. Intente más tarde' }, { 'Retry-After': '30' });
    const clienteLimite = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: limite.fetchFalso });
    assert.deepEqual(await clienteLimite.leerEstado(), {
      tipo: 'limite',
      estado: 429,
      mensaje: 'Demasiadas solicitudes. Intente más tarde',
      retryAfterSeg: 30,
    });

    const noDisp = fetchQueResponde(503, { mensaje: 'Servicio no disponible. Intente más tarde', requestId: 'req-503' });
    const clienteNoDisp = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: noDisp.fetchFalso });
    assert.deepEqual(await clienteNoDisp.leerEstado(), {
      tipo: 'no-disponible',
      estado: 503,
      mensaje: 'Servicio no disponible. Intente más tarde',
      requestId: 'req-503',
    });
  });
});

// ---- POST /api/activacion/instalacion ----

test('activarInstalacion posts token, etiqueta and identificador without credential and maps 201', async () => {
  await conCredencial(async (_dir, archivo) => {
    const { llamadas, fetchFalso } = fetchQueResponde(201, {
      instalacionId: 'inst-uuid-1',
      credencial: 'credencial-nueva',
    });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    const resultado = await cliente.activarInstalacion({
      token: 'token-arranque',
      etiqueta: 'servidor-principal',
      identificador: 'maquina-0001',
    });
    assert.deepEqual(resultado, {
      tipo: 'activada',
      estado: 201,
      instalacionId: 'inst-uuid-1',
      credencial: 'credencial-nueva',
    });
    const llamada = llamadas[0];
    assert.equal(llamada.url, `${URL_NUBE}/api/activacion/instalacion`);
    assert.equal(llamada.init?.method, 'POST');
    const cabeceras = new Headers(llamada.init?.headers);
    assert.equal(cabeceras.get('authorization'), null, 'public activation sends no credential');
    assert.equal(cabeceras.get('content-type'), 'application/json');
    assert.deepEqual(JSON.parse(String(llamada.init?.body)), {
      token: 'token-arranque',
      etiqueta: 'servidor-principal',
      identificador: 'maquina-0001',
    });
  });
});

test('activarInstalacion maps 400, 401, both 409 and 429 as raw outcomes', async () => {
  await conCredencial(async (_dir, archivo) => {
    /** @type {{ estado: number, cuerpo: object, cabeceras?: Record<string, string>, esperado: object }[]} */
    const casos = [
      {
        estado: 400,
        cuerpo: { mensaje: 'identificador: debe tener de 8 a 128 caracteres: letras, dígitos, punto, guion o guion bajo' },
        esperado: {
          tipo: 'invalido',
          estado: 400,
          mensaje: 'identificador: debe tener de 8 a 128 caracteres: letras, dígitos, punto, guion o guion bajo',
        },
      },
      {
        estado: 401,
        cuerpo: { mensaje: 'Token de arranque invalido' },
        esperado: { tipo: 'no-autorizado', estado: 401, mensaje: 'Token de arranque invalido' },
      },
      {
        estado: 409,
        cuerpo: { mensaje: 'La instalacion ya esta activada' },
        esperado: { tipo: 'conflicto', estado: 409, mensaje: 'La instalacion ya esta activada' },
      },
      {
        estado: 409,
        cuerpo: { mensaje: 'Cambio de instalación no habilitado' },
        esperado: { tipo: 'conflicto', estado: 409, mensaje: 'Cambio de instalación no habilitado' },
      },
      {
        estado: 429,
        cuerpo: { mensaje: 'Demasiados intentos. Espere unos minutos' },
        cabeceras: { 'Retry-After': '900' },
        esperado: {
          tipo: 'limite',
          estado: 429,
          mensaje: 'Demasiados intentos. Espere unos minutos',
          retryAfterSeg: 900,
        },
      },
    ];
    for (const caso of casos) {
      const { fetchFalso } = fetchQueResponde(caso.estado, caso.cuerpo, caso.cabeceras);
      const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
      const resultado = await cliente.activarInstalacion({
        token: 'token',
        etiqueta: 'equipo',
        identificador: 'maquina-0001',
      });
      assert.deepEqual(resultado, caso.esperado);
    }
  });
});

// ---- Custodia de la credencial y transporte ----

test('a missing or empty credential file rejects with NUBE_CREDENCIAL without calling fetch', async () => {
  const { llamadas, fetchFalso } = fetchQueResponde(200, {});
  const archivoInexistente = path.join(os.tmpdir(), `cliente-nube-inexistente-${process.pid}-${Date.now()}`);
  const cliente = crearClienteNubeFetch({
    url: URL_NUBE,
    archivoCredencial: archivoInexistente,
    fetch: fetchFalso,
  });
  await assert.rejects(
    () => cliente.enviarLote(LOTE),
    (/** @type {unknown} */ err) => {
      assert.ok(err instanceof Error);
      const error = /** @type {Error & { codigo?: string }} */ (err);
      assert.equal(error.codigo, 'NUBE_CREDENCIAL');
      assert.ok(!error.message.includes('cliente-nube-inexistente'), 'path is not echoed');
      return true;
    },
  );
  assert.equal(llamadas.length, 0);

  await conCredencial(
    async (_dir, archivo) => {
      const clienteVacio = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
      await assert.rejects(
        () => clienteVacio.leerEstado(),
        (/** @type {unknown} */ err) => {
          assert.ok(err instanceof Error);
          assert.equal(/** @type {Error & { codigo?: string }} */ (err).codigo, 'NUBE_CREDENCIAL');
          return true;
        },
      );
    },
    '\n',
  );
  assert.equal(llamadas.length, 0);
});

test('the credential file is read on every request so rotation is picked up without rebuilding the client', async () => {
  await conCredencial(
    async (_dir, archivo) => {
      /** @type {string[]} */
      const autorizaciones = [];
      /** @type {typeof globalThis.fetch} */
      const fetchFalso = async (_entrada, init) => {
        autorizaciones.push(new Headers(init?.headers).get('authorization') ?? '');
        return respuesta(200, { aceptadoHasta: 1, hash: 'a'.repeat(64), duplicado: false });
      };
      const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
      await cliente.enviarLote(LOTE);
      writeFileSync(archivo, 'credencial-rotada\n', { mode: 0o600 });
      await cliente.enviarLote(LOTE);
      assert.deepEqual(autorizaciones, ['Bearer credencial-instalacion', 'Bearer credencial-rotada']);
    },
    'credencial-instalacion\n',
  );
});

test('a fetch rejection rejects with NUBE_RED and a message without URL or credential', async () => {
  await conCredencial(async (_dir, archivo) => {
    /** @type {typeof globalThis.fetch} */
    const fetchFalso = async () => {
      throw new Error('connect ECONNREFUSED https://nube.example Bearer credencial-instalacion');
    };
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    await assert.rejects(
      () => cliente.leerEstado(),
      (/** @type {unknown} */ err) => {
        assert.ok(err instanceof Error);
        const error = /** @type {Error & { codigo?: string }} */ (err);
        assert.equal(error.codigo, 'NUBE_RED');
        assert.equal(error.message, 'No se pudo contactar con la nube');
        assert.ok(!error.message.includes('nube.example'));
        assert.ok(!error.message.includes('credencial'));
        return true;
      },
    );
  });
});

// ---- notificarDivergencia (POST /api/notificaciones, docs/contratos/notificaciones.md §5.2) ----

test('notificarDivergencia sends the body with the installation credential and answers 204 as aviso-aceptado', async () => {
  await conCredencial(async (_dir, archivo) => {
    /** @type {{ url: string, init: RequestInit | undefined }[]} */
    const llamadas = [];
    const fetchFalso = /** @type {typeof globalThis.fetch} */ (async (url, init) => {
      llamadas.push({ url: String(url), init });
      return respuesta(204);
    });
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
    const aviso = { evento: { tipo: 'divergencia', motivo: 'divergencia-n5', mensaje: 'm' } };
    const resultado = await cliente.notificarDivergencia(aviso);
    assert.equal(resultado.tipo, 'aceptado');
    assert.equal(resultado.estado, 204);
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].url, `${URL_NUBE}/api/notificaciones`);
    const cabeceras = /** @type {Record<string, string>} */ (llamadas[0].init?.headers);
    assert.equal(cabeceras.authorization, 'Bearer credencial-instalacion');
    assert.deepEqual(JSON.parse(String(llamadas[0].init?.body)), aviso);
  });
});

test('notificarDivergencia categorizes the rejection statuses of the contract', async () => {
  const casos = /** @type {const} */ ([
    [400, { mensaje: 'Cuerpo JSON inválido' }, 'invalido'],
    [401, { mensaje: 'Credencial de instalacion invalida' }, 'no-autorizado'],
    [429, { mensaje: 'Demasiadas solicitudes. Intente más tarde' }, 'limite'],
    [500, { mensaje: 'Error interno', requestId: 'r1' }, 'error-servidor'],
    [503, { mensaje: 'Servicio no disponible. Intente más tarde', requestId: 'r2' }, 'no-disponible'],
  ]);
  for (const [estado, cuerpo, tipo] of casos) {
    await conCredencial(async (_dir, archivo) => {
      const fetchFalso = /** @type {typeof globalThis.fetch} */ (async () => respuesta(estado, cuerpo));
      const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: archivo, fetch: fetchFalso });
      const resultado = await cliente.notificarDivergencia({ evento: { tipo: 'divergencia', motivo: 'm', mensaje: 'm' } });
      assert.equal(resultado.tipo, tipo);
    });
  }
});

test('notificarDivergencia rejects with NUBE_CREDENCIAL without echoing the path', async () => {
  await conCredencial(async (dir, _archivo) => {
    rmSync(path.join(dir, 'credencial'), { force: true });
    const fetchFalso = /** @type {typeof globalThis.fetch} */ (async () => respuesta(204));
    const cliente = crearClienteNubeFetch({ url: URL_NUBE, archivoCredencial: path.join(dir, 'credencial'), fetch: fetchFalso });
    await assert.rejects(
      () => cliente.notificarDivergencia({ evento: { tipo: 'divergencia', motivo: 'm', mensaje: 'm' } }),
      (/** @type {unknown} */ err) => {
        const error = /** @type {Error & { codigo?: string }} */ (err);
        assert.equal(error.codigo, 'NUBE_CREDENCIAL');
        assert.ok(!error.message.includes(dir));
        return true;
      },
    );
  });
});
