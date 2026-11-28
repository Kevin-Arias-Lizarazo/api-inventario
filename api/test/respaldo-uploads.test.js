// @ts-check
// The uploads ZIP is persisted in APP_UPLOADS_BACKUPS_DIR (never DATA_DIR/tmp, which is emptied at
// every start) with mode 0600, and the download response no longer deletes it. The audit entry
// carries the file name, its SHA-256 and its size, never the absolute path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, statSync, existsSync, rmSync } from 'node:fs';
import { crearRepositorioRespaldo } from '../src/modulos/respaldo/repositorio.js';
import { crearCasosRespaldo } from '../src/modulos/respaldo/casos-de-uso.js';
import { crearEscritorZip } from '../src/dependencias/zip-escritor-node.js';
import { crearResumenNode } from '../src/dependencias/cripto-node.js';

const resumen = crearResumenNode();

/**
 * @param {(dirs: { raiz: string, uploads: string, tmp: string, uploadsBackups: string }) => Promise<void>} fn
 */
const conDirectorios = async (fn) => {
  const raiz = mkdtempSync(path.join(os.tmpdir(), 'respaldo-uploads-'));
  const uploads = path.join(raiz, 'uploads');
  const tmp = path.join(raiz, 'tmp');
  const uploadsBackups = path.join(raiz, 'datos', 'uploads-backups');
  mkdirSync(uploads, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  try {
    await fn({ raiz, uploads, tmp, uploadsBackups });
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
};

/** @param {{ uploads: string, tmp: string, uploadsBackups: string }} dirs */
const crearRepo = ({ uploads, tmp, uploadsBackups }) => crearRepositorioRespaldo({
  sqlite: /** @type {any} */ (null),
  rutaBd: path.join(path.dirname(uploadsBackups), 'inventario.db'),
  dirBackups: path.join(path.dirname(uploadsBackups), 'backups'),
  dirMigraciones: path.join(path.dirname(uploadsBackups), 'migraciones'),
  dirUploads: uploads,
  dirTemporal: tmp,
  dirUploadsBackups: uploadsBackups,
  zip: /** @type {any} */ (null),
  escritorZip: crearEscritorZip(),
  resumen,
  aleatorio: { uuid: () => 'uuid-1', token: () => 'token', enteroHasta: () => 0 },
});

test('rutaBackupUploads: creates the uploads backups folder and joins the name', async () => {
  await conDirectorios(async ({ uploads, tmp, uploadsBackups }) => {
    const repo = crearRepo({ uploads, tmp, uploadsBackups });
    assert.equal(existsSync(uploadsBackups), false);
    const ruta = await repo.rutaBackupUploads('inventario-uploads-20261128-101112.zip');
    assert.equal(ruta, path.join(path.resolve(uploadsBackups), 'inventario-uploads-20261128-101112.zip'));
    assert.ok(statSync(uploadsBackups).isDirectory());
    if (process.platform !== 'win32') assert.equal(statSync(uploadsBackups).mode & 0o777, 0o700);
  });
});

test('exportarUploads: keeps the ZIP in dirUploadsBackups with mode 0600 and audits name, sha256 and bytes', async () => {
  await conDirectorios(async ({ uploads, tmp, uploadsBackups }) => {
    writeFileSync(path.join(uploads, 'a.txt'), 'contenido-a');
    writeFileSync(path.join(uploads, 'b.bin'), Buffer.from([1, 2, 3, 4, 5]));
    // Subdirectories are not part of the ZIP (only regular files at the top level).
    mkdirSync(path.join(uploads, 'sub'), { recursive: true });
    writeFileSync(path.join(uploads, 'sub', 'ignorado.txt'), 'x');

    const repo = crearRepo({ uploads, tmp, uploadsBackups });
    /** @type {any[]} */
    const eventos = [];
    const casos = crearCasosRespaldo({
      repo,
      ahoraLocal: () => '2026-11-28T10:11:12.000',
      transaccion: (fn) => fn(),
      auditor: { registrar: (ctx, evento) => eventos.push(evento) },
    });

    const descarga = await casos.exportarUploads(/** @type {any} */ ({}));
    const nombre = 'inventario-uploads-20261128-101112.zip';
    const esperado = path.join(path.resolve(uploadsBackups), nombre);

    assert.equal(path.basename(descarga.ruta), nombre);
    assert.equal(descarga.ruta, esperado);
    assert.equal(descarga.nombreDescarga, nombre);
    assert.equal(descarga.borrar, false);
    // Persisted: still there after the download would have finished, and nothing was built in tmp.
    assert.ok(existsSync(esperado));
    assert.deepEqual(readdirSync(tmp), []);
    if (process.platform !== 'win32') assert.equal(statSync(esperado).mode & 0o777, 0o600);

    const sha256 = await resumen.sha256Archivo(esperado);
    const bytes = statSync(esperado).size;
    assert.ok(bytes > 0);

    assert.equal(eventos.length, 1);
    const evento = eventos[0];
    assert.equal(evento.accion, 'backup.exportar-uploads');
    assert.deepEqual(evento.despues, { archivo: nombre, sha256, bytes });
    assert.equal(evento.entidad.tipo, 'backup');
    // The audit entry carries no absolute path.
    assert.ok(!JSON.stringify(evento).includes(path.resolve(uploadsBackups)));
  });
});
