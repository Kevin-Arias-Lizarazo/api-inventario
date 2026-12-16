// @ts-check
// Emitter state store (S5/S6): persisted pause, retry-after-until, reason and resume cursor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { crearEstadoEmisor } from '../../src/modulos/sincronizacion-nube/estado.js';

const reloj = { ahoraIso: () => '2026-12-15T10:00:00.000Z' };
const DIR_MIGRACIONES_ESTADO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'nube-estado');

/** @param {(ruta: string) => void} fn */
const conRuta = (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'emisor-estado-'));
  try {
    fn(path.join(dir, 'nube', 'estado.db'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('state migrations live in api/drizzle/nube-estado and only create the state schema', () => {
  const archivo = path.join(DIR_MIGRACIONES_ESTADO, '0000_estado.sql');
  assert.ok(existsSync(archivo), `missing migration ${archivo}`);
  assert.match(readFileSync(archivo, 'utf8'), /CREATE TABLE estado_emisor/);
  conRuta((ruta) => {
    const estado = crearEstadoEmisor({ ruta, reloj });
    estado.cerrar();
    const cruda = new Database(ruta, { readonly: true });
    try {
      const versiones = /** @type {{ version: string }[]} */ (
        cruda.prepare('SELECT version FROM esquema_version ORDER BY version').all());
      assert.deepEqual(versiones.map((v) => v.version), ['0000_estado']);
      const tablas = /** @type {{ name: string }[]} */ (
        cruda.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).map((t) => t.name);
      assert.ok(tablas.includes('estado_emisor'));
      assert.ok(!tablas.includes('cambios'), 'the state database must not get the queue schema');
    } finally {
      cruda.close();
    }
  });
});

test('new state starts idle and guardar merges fields', () => {
  conRuta((ruta) => {
    const estado = crearEstadoEmisor({ ruta, reloj });
    try {
      assert.deepEqual(estado.leer(), {
        pausado: false,
        motivo: null,
        reintentarHasta: null,
        detalle: null,
        desdeSeq: null,
        actualizadoEn: null,
      });
      const guardado = estado.guardar({ motivo: 'limite', reintentarHasta: '2026-12-15T10:00:30.000Z' });
      assert.equal(guardado.motivo, 'limite');
      assert.equal(guardado.reintentarHasta, '2026-12-15T10:00:30.000Z');
      assert.equal(guardado.pausado, false);
      assert.equal(guardado.actualizadoEn, '2026-12-15T10:00:00.000Z');
      const conCursor = estado.guardar({ desdeSeq: 4 });
      assert.equal(conCursor.motivo, 'limite');
      assert.equal(conCursor.desdeSeq, 4);
    } finally {
      estado.cerrar();
    }
  });
});

test('pause state and detalle survive closing and reopening the store', () => {
  conRuta((ruta) => {
    const primera = crearEstadoEmisor({ ruta, reloj });
    let detalle;
    try {
      detalle = {
        esperado: { seq: 2, hashPrevio: 'b'.repeat(64) },
        local: {
          ultimoSeqConfirmado: 2, ultimoHash: 'a'.repeat(64), ultimoSeq: 4, loteDesdeSeq: 4, loteHastaSeq: 4,
        },
      };
      primera.guardar({ pausado: true, motivo: 'divergencia', detalle, desdeSeq: null });
    } finally {
      primera.cerrar();
    }
    const reabierta = crearEstadoEmisor({ ruta, reloj });
    try {
      const leido = reabierta.leer();
      assert.equal(leido.pausado, true);
      assert.equal(leido.motivo, 'divergencia');
      assert.deepEqual(leido.detalle, detalle);
    } finally {
      reabierta.cerrar();
    }
  });
});

test('guardar rejects an invalid state', () => {
  conRuta((ruta) => {
    const estado = crearEstadoEmisor({ ruta, reloj });
    try {
      // @ts-expect-error pausado must be boolean
      assert.throws(() => estado.guardar({ pausado: 'si' }), TypeError);
      assert.throws(() => estado.guardar({ desdeSeq: 0 }), TypeError);
    } finally {
      estado.cerrar();
    }
  });
});
