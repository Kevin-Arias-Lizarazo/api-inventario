// @ts-check
// Operator and end-user usability guarantees (install, diagnostics, configuration messages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearTokenInstalacion } from '../src/plataforma/seguridad/token-instalacion.js';

const resumen = crearResumenNode();
const aleatorio = crearAleatorioNode();

/** Logger stub that records warn messages. */
const registroEspia = () => {
  /** @type {string[]} */
  const mensajes = [];
  const nada = () => {};
  return {
    mensajes,
    registro: /** @type {import('../src/dependencias/contratos.js').Registro} */ (/** @type {unknown} */ ({
      info: nada, error: nada, debug: nada, fatal: nada, trace: nada,
      warn: (/** @type {unknown} */ _o, /** @type {string} */ m) => { mensajes.push(m); },
      child: () => registroEspia().registro,
    })),
  };
};

test('install token: the operator finds the same token in the file and in the log line "Install token:"', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'inv-token-'));
  try {
    const archivo = path.join(dir, 'install-token');
    const espia = registroEspia();
    const token = crearTokenInstalacion({ archivo, aleatorio, resumen, registro: espia.registro });
    await token.emitir();
    const enArchivo = (await readFile(archivo, 'utf8')).trim();
    assert.ok(enArchivo.length >= 24);
    assert.ok(espia.mensajes.some((m) => m.includes(`Install token: ${enArchivo}`)), 'log line documented in CONFIGURAR-CLIENTE.md');
    // Pasted with surrounding spaces or a trailing newline (copied from a terminal) still works.
    assert.ok(token.valido(`  ${enArchivo}\n`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('install token: a restart issues a new token and the old one stops working; using it deletes the file', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'inv-token-'));
  try {
    const archivo = path.join(dir, 'sub', 'install-token');
    const token = crearTokenInstalacion({ archivo, aleatorio, resumen, registro: registroEspia().registro });
    await token.emitir();
    const primero = (await readFile(archivo, 'utf8')).trim();
    await token.emitir();
    const segundo = (await readFile(archivo, 'utf8')).trim();
    assert.notEqual(primero, segundo);
    assert.ok(!token.valido(primero));
    assert.ok(token.valido(segundo));
    await token.consumir();
    await assert.rejects(access(archivo));
    assert.ok(!token.valido(segundo));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---- Operator diagnostics: GET /api/sistema/estado ----
import { mkdir, writeFile, utimes } from 'node:fs/promises';
import { avisosDeEstado, DIAS_MAXIMOS_SIN_BACKUP } from '../src/modulos/sistema/dominio.js';
import { crearCasosSistema } from '../src/modulos/sistema/casos-de-uso.js';
import { crearRepositorioSistema } from '../src/modulos/sistema/repositorio.js';
import { EstadoSistemaSalida } from '../src/modulos/sistema/esquemas.js';
import { registrarRutasSistema } from '../src/modulos/sistema/rutas.js';
import { NOMBRE_STAGING } from '../src/plataforma/db/respaldo.js';

const GB = 1024 * 1024 * 1024;
const AHORA = new Date('2026-11-20T12:00:00Z');
const sinBackups = { cantidad: 0, bytes: 0, ultimo: null };
const backupDe = (/** @type {number} */ dias) => ({
  cantidad: 1, bytes: 10, ultimo: { fecha: new Date(AHORA.getTime() - dias * 86_400_000).toISOString(), archivo: 'inventario-x.db' },
});

test('diagnostics notices: healthy system has none', () => {
  const avisos = avisosDeEstado({
    ahora: AHORA, disco: { libreBytes: 50 * GB, totalBytes: 100 * GB }, backups: backupDe(1),
    restauracionPendiente: false, ultimaRestauracion: { aplicada: true, motivo: null },
  });
  assert.deepEqual(avisos, []);
});

test('diagnostics notices: no backup, stale backup, low disk, pending and failed restore', () => {
  const base = { ahora: AHORA, disco: { libreBytes: 50 * GB, totalBytes: 100 * GB }, restauracionPendiente: false, ultimaRestauracion: null };
  assert.match(avisosDeEstado({ ...base, backups: sinBackups })[0], /Todavía no hay ningún backup/);
  assert.match(avisosDeEstado({ ...base, backups: backupDe(DIAS_MAXIMOS_SIN_BACKUP) })[0], /tiene 7 días/);
  assert.deepEqual(avisosDeEstado({ ...base, backups: backupDe(DIAS_MAXIMOS_SIN_BACKUP - 1) }), []);
  assert.match(avisosDeEstado({ ...base, disco: { libreBytes: GB / 2, totalBytes: 100 * GB }, backups: backupDe(0) })[0], /poco espacio.*512 MB/);
  assert.match(avisosDeEstado({ ...base, disco: { libreBytes: 5 * GB, totalBytes: 100 * GB }, backups: backupDe(0) })[0], /poco espacio/);
  assert.match(avisosDeEstado({ ...base, restauracionPendiente: true, backups: backupDe(0) })[0], /reinicie el servicio/);
  const fallida = avisosDeEstado({ ...base, ultimaRestauracion: { aplicada: false, motivo: 'El archivo no es una base de datos SQLite válida' }, backups: backupDe(0) });
  assert.match(fallida[0], /no se aplicó: El archivo no es una base de datos SQLite válida/);
  // Unknown disk (null) never raises a disk notice.
  assert.deepEqual(avisosDeEstado({ ...base, disco: null, backups: backupDe(0) }), []);
});

test('diagnostics repository reads real files: backups, database size, pending restore, disk', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'inv-sistema-'));
  try {
    const rutaBd = path.join(dir, 'inventario.db');
    const dirBackups = path.join(dir, 'backups');
    await writeFile(rutaBd, Buffer.alloc(100));
    await writeFile(`${rutaBd}-wal`, Buffer.alloc(20));
    const repo = crearRepositorioSistema({ dirDatos: dir, rutaBd, dirBackups });
    assert.deepEqual(await repo.backups(), { cantidad: 0, bytes: 0, ultimo: null }, 'missing backups dir is not an error');
    await mkdir(dirBackups);
    await writeFile(path.join(dirBackups, 'inventario-20261101.db'), Buffer.alloc(30));
    await writeFile(path.join(dirBackups, 'inventario-20261115.db'), Buffer.alloc(40));
    await writeFile(path.join(dirBackups, 'antes-de-restaurar-20261110.db'), Buffer.alloc(50));
    await utimes(path.join(dirBackups, 'inventario-20261101.db'), new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
    await utimes(path.join(dirBackups, 'inventario-20261115.db'), new Date('2026-11-15T00:00:00Z'), new Date('2026-11-15T00:00:00Z'));
    const b = await repo.backups();
    assert.equal(b.cantidad, 2);
    assert.equal(b.bytes, 70);
    assert.deepEqual(b.ultimo, { fecha: '2026-11-15T00:00:00.000Z', archivo: 'inventario-20261115.db' });
    assert.equal(await repo.tamanoBaseDatos(), 120);
    assert.equal(await repo.restauracionPendiente(), false);
    await writeFile(path.join(dir, NOMBRE_STAGING), Buffer.alloc(1));
    assert.equal(await repo.restauracionPendiente(), true);
    const disco = await repo.disco();
    assert.ok(disco && disco.totalBytes > 0 && disco.libreBytes >= 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('diagnostics use case: output matches the HTTP schema and exposes no paths or secrets', async () => {
  const casos = crearCasosSistema({
    repo: {
      disco: async () => ({ libreBytes: 50 * GB, totalBytes: 100 * GB }),
      tamanoBaseDatos: async () => 2048,
      backups: async () => backupDe(2),
      restauracionPendiente: async () => false,
    },
    version: '0.1.0',
    iniciadoEn: new Date(AHORA.getTime() - 90_000),
    ahora: () => AHORA,
    instalacionPendiente: () => false,
    ultimaRestauracion: null,
    seguridad: () => ({ perfil: 'on-premise', claveFirma: 'generada', proxyConfiable: false, origenesCors: 0, proxySinConfigurar: false }),
  });
  const estado = await casos.estado();
  assert.deepEqual(EstadoSistemaSalida.parse(estado), estado);
  assert.equal(estado.segundosEncendido, 90);
  assert.equal(estado.version, '0.1.0');
  assert.deepEqual(estado.avisos, []);
  assert.ok(!/[\/]data[\/]|SECRETO|token/i.test(JSON.stringify(estado)));
});

test('diagnostics route: GET /api/sistema/estado is restricted to ADMIN and ROOT', () => {
  /** @type {any[]} */
  const defs = [];
  registrarRutasSistema((d) => { defs.push(d); }, /** @type {any} */ ({ estado: async () => ({}) }));
  assert.equal(defs.length, 1);
  assert.equal(defs[0].metodo, 'GET');
  assert.equal(defs[0].path, '/api/sistema/estado');
  assert.deepEqual(defs[0].acceso, { roles: ['ADMIN', 'ROOT'] });
});

// ---- Startup: migrations shipped with the code and actionable startup errors ----
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cargarConfig, ErrorConfiguracion } from '../src/config/index.js';
import { explicarErrorArranque } from '../src/plataforma/diagnostico-arranque.js';
import { resolverSecretoFirma } from '../src/plataforma/seguridad/secreto-firma.js';

const RAIZ_API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('startup: both migration folders exist in the source tree (a fresh copy can start)', () => {
  for (const carpeta of ['principal', 'sesiones']) {
    const sql = readdirSync(path.join(RAIZ_API, 'drizzle', carpeta)).filter((n) => n.endsWith('.sql'));
    assert.ok(sql.length > 0, `drizzle/${carpeta} has no .sql migrations`);
  }
});

test('config errors name the variable, say how to fix it in Spanish and never echo the value', () => {
  const secretoCorto = 'valor-secreto-corto';
  assert.throws(() => cargarConfig({ SECRETO_FIRMA: secretoCorto, PORT: 'abc' }), (/** @type {Error} */ e) => {
    assert.match(e.message, /^Configuración inválida/);
    assert.match(e.message, /archivo api\/\.env o sección "environment"/);
    assert.match(e.message, /- SECRETO_FIRMA: debe tener al menos 32 caracteres/);
    assert.match(e.message, /Ayuda: es opcional: bórrela de api\/\.env y el servidor genera/);
    assert.match(e.message, /- PORT: [^\n]*número/);
    assert.match(e.message, /Ayuda: debe ser un número entre 1 y 65535/);
    assert.ok(!e.message.includes(secretoCorto), 'secret value leaked into the error');
    return true;
  });
  // The signing secret is optional since the server generates it in DATA_DIR (security iteration 1).
  assert.equal(cargarConfig({}).secretoFirmaEntorno, null);
  assert.throws(
    () => cargarConfig({ SECRETO_FIRMA: 'x'.repeat(40), NODE_ENV: 'production', INSTALL_TOKEN: 'y'.repeat(20) }),
    (/** @type {Error} */ e) => {
      assert.match(e.message, /- INSTALL_TOKEN: .*no se permite en producción/);
      assert.match(e.message, /Ayuda: solo para pruebas/);
      return true;
    },
  );
  // A valid configuration still loads.
  assert.equal(cargarConfig({ SECRETO_FIRMA: 'x'.repeat(40) }).puerto, 8080);
});

test('every security validation of the config has its own Spanish hint and never echoes a secret', () => {
  const publico = 'dev-solo-local-cambiar-0123456789abcdef0123456789abcdef';
  /** @type {Array<[Record<string, string>, RegExp]>} */
  const casos = [
    [{ TRUST_PROXY: 'true' }, /Ayuda: solo perfil servidor: la IP o rango CIDR del proxy/],
    [{ CORS_ORIGENES: 'https://x.com/' }, /Ayuda: orígenes exactos separados por coma/],
    [{ NODE_ENV: 'production', SECRETO_FIRMA: publico }, /Ayuda: es opcional/],
    [{ LIMITE_AUTH_POR_MINUTO: '1' }, /Ayuda: debe ser un número entero de 5 o más/],
  ];
  for (const [env, ayuda] of casos) {
    assert.throws(() => cargarConfig(env), (/** @type {Error} */ e) => {
      assert.match(e.message, ayuda);
      assert.doesNotMatch(e.message, /valor inválido; compare con api\/example\.txt/, 'generic hint used for a known variable');
      if (env.SECRETO_FIRMA) assert.ok(!e.message.includes(env.SECRETO_FIRMA), 'secret value leaked into the error');
      return true;
    });
  }
  // The values that the dev compose file and the on-premise default use stay valid.
  assert.doesNotThrow(() => cargarConfig({ NODE_ENV: 'development', SECRETO_FIRMA: publico, CORS_ORIGENES: 'http://localhost:5173,http://127.0.0.1:5173' }));
  assert.doesNotThrow(() => cargarConfig({ NODE_ENV: 'production' }));
});

test('startup failures get one actionable Spanish line', () => {
  const conCodigo = (/** @type {string} */ code, /** @type {string} */ ruta) => Object.assign(new Error(code), { code, path: ruta });
  assert.match(explicarErrorArranque(new Error('Configuración inválida: x')), /configuración es inválida/);
  assert.match(explicarErrorArranque(conCodigo('ENOENT', '/app/drizzle/sesiones')), /faltan los archivos de migración \(\/app\/drizzle\/sesiones\)/);
  assert.match(explicarErrorArranque(conCodigo('EACCES', '/data/inventario.db')), /no tiene permiso para usar \/data\/inventario\.db/);
  assert.match(explicarErrorArranque(conCodigo('ENOSPC', '/data')), /disco está lleno/);
  assert.match(explicarErrorArranque(conCodigo('EADDRINUSE', '')), /puerto ya está en uso/);
  assert.match(explicarErrorArranque('raro'), /error inesperado/);
});

test('a damaged signing key file stops startup with the Spanish base message (no silent rotation)', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'inv-firma-'));
  try {
    const archivo = path.join(dir, 'secreto-firma');
    await writeFile(archivo, 'corta\n');
    await assert.rejects(resolverSecretoFirma({ archivo, desdeEntorno: null, aleatorio }), (/** @type {unknown} */ err) => {
      assert.ok(err instanceof ErrorConfiguracion);
      assert.match(err.message, /vacío o dañado/);
      return true;
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
