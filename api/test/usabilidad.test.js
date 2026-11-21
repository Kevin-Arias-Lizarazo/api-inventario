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
