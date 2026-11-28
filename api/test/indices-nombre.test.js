// @ts-check
// C19 (migration 0010): the case-insensitive name checks of the repositories
// (lower(nombre) = lower(?), with or without "id <> ?") are answered through the new expression
// indexes instead of a full table scan. The queries are built with Drizzle exactly as the
// repositories build them, and checked with EXPLAIN QUERY PLAN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { and, ne, sql } from 'drizzle-orm';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

// Table name -> Drizzle table. Every repository whose existeNombre uses lower(nombre) = lower(?).
const TABLAS = /** @type {[string, any][]} */ ([
  ['herramientas', esquema.herramientas],
  ['materiales', esquema.materiales],
  ['consumibles', esquema.consumibles],
  ['epp', esquema.epp],
  ['empleados', esquema.empleados],
  ['proyectos', esquema.proyectos],
  ['categorias_gasto', esquema.categoriasGasto],
]);

const preparar = () => {
  const sqlite = new Database(':memory:');
  const aplicadas = migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  assert.ok(aplicadas.includes('0010_indices_nombre'));
  return { sqlite, bd: drizzle({ client: sqlite, schema: esquema }) };
};

/** @param {import('better-sqlite3').Database} sqlite @param {{ sql: string, params: unknown[] }} q */
const plan = (sqlite, q) =>
  /** @type {{ detail: string }[]} */ (sqlite.prepare(`EXPLAIN QUERY PLAN ${q.sql}`).all(...q.params)).map((p) => p.detail).join(' | ');

test('0010 creates one non-unique lower(nombre) index per table', () => {
  const { sqlite } = preparar();
  for (const [tabla] of TABLAS) {
    const fila = /** @type {{ sql: string } | undefined} */ (
      sqlite.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?").get(`${tabla}_nombre_lower_idx`));
    assert.ok(fila, `${tabla}_nombre_lower_idx exists`);
    assert.match(fila.sql, /lower\(nombre\)/);
    assert.doesNotMatch(fila.sql, /UNIQUE/i);
  }
});

test('the uniqueness queries use the expression index (with and without excluded id)', () => {
  const { sqlite, bd } = preparar();
  for (const [tabla, t] of TABLAS) {
    const nombre = sql`lower(${t.nombre}) = lower(${'Cemento Gris'})`;
    const conExcluido = bd.select({ id: t.id }).from(t).where(and(nombre, ne(t.id, -1))).toSQL();
    const sinExcluido = bd.select({ id: t.id }).from(t).where(and(nombre, undefined)).toSQL();
    for (const q of [conExcluido, sinExcluido]) {
      const detalle = plan(sqlite, q);
      // "SEARCH <tabla> USING [COVERING ]INDEX <tabla>_nombre_lower_idx (<expr>=?)", never "SCAN <tabla>".
      assert.match(detalle, new RegExp(`USING (COVERING )?INDEX ${tabla}_nombre_lower_idx\\b`), `${tabla}: ${detalle}`);
    }
  }
});

test('names that differ only in case can coexist (the index is not unique) and are still found', () => {
  const { sqlite } = preparar();
  sqlite.exec("INSERT INTO materiales (nombre) VALUES ('Cemento'), ('CEMENTO')");
  const n = /** @type {{ n: number }} */ (sqlite.prepare('SELECT COUNT(*) AS n FROM materiales WHERE lower(nombre) = lower(?)').get('cemento')).n;
  assert.equal(n, 2);
});
