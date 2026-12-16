// @ts-check
// S3 differential: with no capture port the transaction seam is byte-identical to today. The same
// scripted operation runs over two identical databases, one transaction port with the port and one
// without; return values, errors, notifications and the final database must match exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../../src/plataforma/db/esquema/index.js';
import { migrar } from '../../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { crearTransaccion } from '../../src/plataforma/db/transaccion.js';
import { crearRepositorioProveedores } from '../../src/modulos/proveedores/repositorio.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'principal');

/** @typedef {import('../../src/plataforma/db/transaccion.js').CambioCapturado} CambioCapturado */

/** @param {import('better-sqlite3').Database} sqlite */
const volcar = (sqlite) => {
  const tablas = /** @type {{ name: string }[]} */ (
    sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all());
  /** @type {Record<string, unknown[]>} */
  const volcado = {};
  // esquema_version stores the real clock of each migration, which differs between two runs.
  for (const { name } of tablas) {
    if (name === 'esquema_version') continue;
    volcado[name] = sqlite.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
  }
  return volcado;
};

/**
 * Runs the scripted operation over a fresh database with or without a capture port.
 * @param {{ conPuerto: boolean }} opciones
 */
const escenario = ({ conPuerto }) => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  const bd = drizzle({ client: sqlite, schema: esquema });
  /** @type {string[]} */
  const publicados = [];
  /** @type {CambioCapturado[][]} */
  const eventos = [];
  const { transaccion, notificador, captura } = crearTransaccion({
    sqlite,
    publicar: (r) => { publicados.push(r); },
    ...(conPuerto ? { captura: { registrar: (cambios) => { eventos.push(cambios); } } } : {}),
  });
  const repo = crearRepositorioProveedores(bd, { tieneDocumentos: () => false }, { captura });

  /** @param {() => unknown} fn */
  const intentar = (fn) => {
    try {
      return { ok: true, valor: fn() };
    } catch (e) {
      return { ok: false, mensaje: e instanceof Error ? e.message : String(e) };
    }
  };

  /** @type {{ ok: boolean, valor?: unknown, mensaje?: string }[] } */
  const resultados = [];
  resultados.push(intentar(() => transaccion(() => {
    const p = repo.insertar({ nombre: 'Ferretería', telefono: '555', correo: null, direccion: null });
    notificador.publicar('proveedores');
    return p.id;
  })));
  resultados.push(intentar(() => transaccion(() => {
    const primero = repo.listar()[0];
    repo.actualizar(primero.id, { nombre: 'Ferretería Norte', telefono: '556', correo: 'x@y.z', direccion: null });
    notificador.publicar('proveedores');
    return 'actualizado';
  })));
  resultados.push(intentar(() => transaccion(() => {
    repo.insertar({ nombre: 'Se revierte', telefono: null, correo: null, direccion: null });
    notificador.publicar('proveedores');
    throw new Error('falla externa');
  })));
  resultados.push(intentar(() => transaccion(() => {
    repo.insertar({ nombre: 'Fila B', telefono: null, correo: null, direccion: null });
    const idPrimero = repo.listar()[0].id;
    try {
      transaccion(() => {
        repo.eliminar(idPrimero);
        notificador.publicar('proveedores');
        throw new Error('fila mala');
      });
    } catch {
      // the failing savepoint discards only its own work
    }
    repo.insertar({ nombre: 'Fila C', telefono: null, correo: null, direccion: null });
    notificador.publicar('proveedores');
    return 'fin';
  })));
  resultados.push(intentar(() => transaccion(() => {
    const ultimo = repo.listar().at(-1);
    repo.eliminar(/** @type {number} */ (ultimo?.id));
    notificador.publicar('proveedores');
    return 'borrado';
  })));

  return { resultados, publicados, eventos, volcado: volcar(sqlite) };
};

test('differential: without a capture port the operation gives exactly the same outcome as with one', () => {
  const sin = escenario({ conPuerto: false });
  const con = escenario({ conPuerto: true });

  assert.deepEqual(con.resultados, sin.resultados);
  assert.deepEqual(con.publicados, sin.publicados);
  assert.deepEqual(con.volcado, sin.volcado);

  assert.deepEqual(sin.eventos, []);
  // Successful writes: insert, update, insert B, insert C, delete. Rolled-back writes capture nothing.
  assert.equal(con.eventos.length, 4);
  assert.deepEqual(con.eventos.map((e) => e.length), [1, 1, 2, 1]);
  assert.deepEqual(con.eventos.flat().map((c) => `${c.op}:${c.fila?.nombre ?? ''}`), [
    'upsert:Ferretería',
    'upsert:Ferretería Norte',
    'upsert:Fila B',
    'upsert:Fila C',
    'borrar:',
  ]);
});
