// @ts-check
// Shared frozen chain vectors (cadena-hashes R9) run against the copy of the core in the sync
// module, with the repository Resumen.sha256 dependency. The digest of vectores.json must match
// the value frozen in nube-inventario (commit 9c63df9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registrarVectores } from './ejecutor.js';
import { crearResumenNode } from '../../../src/dependencias/cripto-node.js';

const url = new URL('./vectores.json', import.meta.url);
const vectores = JSON.parse(readFileSync(url, 'utf8'));
const resumen = crearResumenNode();

test('frozen vectores.json copy matches the published sha256', () => {
  const huella = createHash('sha256').update(readFileSync(url)).digest('hex');
  assert.equal(huella, '96b88af497b563f371d0ed5cdf6b5920057fa36e425d832619711b7ae4237a73');
});

test('all frozen chain digests are filled', () => {
  for (const cadena of vectores.cadenas) {
    for (const hash of cadena.hashes) assert.notEqual(hash, null);
  }
});

registrarVectores(vectores, { sha256: resumen.sha256, test, assert });
