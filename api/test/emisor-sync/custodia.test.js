// @ts-check
// S7 custody: machine identifier and installation credential live in 0600 files next to each
// other, outside inventario.db (so they never travel in backups).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { crearCustodiaNube, rutaIdentificadorMaquina } from '../../src/modulos/sincronizacion-nube/custodia.js';
import { crearAleatorioNode } from '../../src/dependencias/cripto-node.js';

const PATRON = /^[A-Za-z0-9._-]{8,128}$/;

/** @param {(dir: string, archivoCredencial: string) => Promise<void>} fn */
const conDir = async (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-custodia-'));
  try {
    await fn(dir, path.join(dir, 'nube', 'nube-credencial'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('machine identifier is generated once, stored next to the credential with mode 0600 and reused', async () => {
  await conDir(async (dir, archivoCredencial) => {
    const custodia = crearCustodiaNube({ archivoCredencial, aleatorio: crearAleatorioNode() });
    const rutaId = rutaIdentificadorMaquina(archivoCredencial);
    assert.equal(rutaId, `${archivoCredencial}.identificador`);
    assert.equal(path.dirname(rutaId), path.dirname(archivoCredencial));

    const id1 = await custodia.obtenerIdentificador();
    assert.match(id1, PATRON);
    assert.equal(readFileSync(rutaId, 'utf8').trim(), id1);
    if (process.platform !== 'win32') assert.equal(statSync(rutaId).mode & 0o777, 0o600);

    // A reopened custody (same machine) reuses the persisted identifier.
    const otra = crearCustodiaNube({ archivoCredencial, aleatorio: crearAleatorioNode() });
    const id2 = await otra.obtenerIdentificador();
    assert.equal(id2, id1);
    assert.ok(rutaId.startsWith(dir), 'identifier lives outside the database folder');
  });
});

test('credential is saved with mode 0600 and active/read return its trimmed value', async () => {
  await conDir(async (_dir, archivoCredencial) => {
    const custodia = crearCustodiaNube({ archivoCredencial, aleatorio: crearAleatorioNode() });
    assert.equal(await custodia.activa(), false);
    assert.equal(await custodia.leerCredencial(), null);

    await custodia.guardarCredencial('credencial-secreta-1');
    assert.equal(await custodia.activa(), true);
    assert.equal(await custodia.leerCredencial(), 'credencial-secreta-1');
    assert.equal(readFileSync(archivoCredencial, 'utf8').trim(), 'credencial-secreta-1');
    if (process.platform !== 'win32') assert.equal(statSync(archivoCredencial).mode & 0o777, 0o600);

    await custodia.guardarCredencial('credencial-secreta-2');
    assert.equal(await custodia.leerCredencial(), 'credencial-secreta-2');
    if (process.platform !== 'win32') assert.equal(statSync(archivoCredencial).mode & 0o777, 0o600);
  });
});

test('guardarCredencial rejects an empty value without touching the file', async () => {
  await conDir(async (_dir, archivoCredencial) => {
    const custodia = crearCustodiaNube({ archivoCredencial, aleatorio: crearAleatorioNode() });
    await assert.rejects(custodia.guardarCredencial('   '), TypeError);
    assert.equal(await custodia.activa(), false);
  });
});
