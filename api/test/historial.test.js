// @ts-check
// Unified assignment history over a real in-memory database (all migrations applied):
// UNION ALL across the four sources, filters, voided rows (C4), ordering and validation messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { consultaDesdeParams } from '../src/nucleo/paginacion.js';
import { ErrorDominio } from '../src/nucleo/errores.js';
import { crearRepositorioHistorial } from '../src/modulos/historial/repositorio.js';
import { crearCasosHistorial } from '../src/modulos/historial/casos-de-uso.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  const bd = drizzle({ client: sqlite, schema: esquema });

  sqlite.exec(`
    INSERT INTO empleados (id, nombre) VALUES (1, 'Ana'), (2, 'Beto');
    INSERT INTO proyectos (id, nombre) VALUES (1, 'Obra Norte');
    INSERT INTO herramientas (id, nombre, codigo) VALUES (1, 'Taladro', 'H-1');
    INSERT INTO materiales (id, nombre) VALUES (1, 'Cemento');
    INSERT INTO consumibles (id, nombre, codigo) VALUES (1, 'Pintura', 'C-1');
    INSERT INTO epp (id, nombre) VALUES (1, 'Casco');

    INSERT INTO asignaciones_herramientas (id, fecha, cantidad, lugar, devuelta, fecha_devolucion, empleado_id, herramienta_id)
      VALUES (1, '2026-03-01T08:00:00', 2, 'Bodega', 0, NULL, 1, 1),
             (2, '2026-03-05T09:00:00', 1, 'Obra', 1, '2026-03-06T10:00:00', 2, 1);
    INSERT INTO asignaciones_materiales (id, fecha, cantidad, observacion, material_id, proyecto_id)
      VALUES (1, '2026-03-02T10:00:00', 10, 'Losa', 1, 1);
    INSERT INTO asignaciones_consumibles (id, fecha, cantidad, observacion, consumible_id, proyecto_id, anulado_en, anulado_por, motivo_anulacion)
      VALUES (1, '2026-03-03', 2.5, NULL, 1, 1, NULL, NULL, NULL),
             (2, '2026-03-04T00:00:00', 1, NULL, 1, 1, '2026-03-04T12:00:00', 'admin', 'Error de digitación');
    INSERT INTO entregas_epp (id, fecha, observacion, fecha_vencimiento, empleado_id, epp_id)
      VALUES (1, '2026-03-04T15:00:00', 'Talla M', '2027-03-04', 1, 1);
  `);

  const casos = crearCasosHistorial({ repo: crearRepositorioHistorial(bd) });
  /** @param {Record<string, string>} [params] */
  const consultar = (params = {}) => casos.paginar(consultaDesdeParams(params));
  return { consultar };
};

/** @param {{ contenido: { tipo: string, id: number }[] }} p */
const claves = (p) => p.contenido.map((e) => `${e.tipo}:${e.id}`);

/** @param {() => unknown} fn @param {string} mensaje */
const lanza = (fn, mensaje) =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === 'invalido');

test('unions the four sources with normalized fields and derived state', () => {
  const { consultar } = preparar();
  const p = consultar();
  assert.equal(p.total, 5);
  assert.equal(p.pagina, 0);
  assert.equal(p.tamano, 50);
  assert.deepEqual(new Set(p.contenido.map((e) => e.tipo)), new Set(['HERRAMIENTA', 'MATERIAL', 'CONSUMIBLE', 'EPP']));

  const porClave = Object.fromEntries(p.contenido.map((e) => [`${e.tipo}:${e.id}`, e]));
  assert.equal(porClave['HERRAMIENTA:1'].estado, 'ACTIVA');
  assert.equal(porClave['HERRAMIENTA:1'].detalle, 'Bodega');
  assert.deepEqual(porClave['HERRAMIENTA:1'].producto, { id: 1, nombre: 'Taladro', codigo: 'H-1' });
  assert.deepEqual(porClave['HERRAMIENTA:1'].destinatario, { tipo: 'EMPLEADO', id: 1, nombre: 'Ana' });
  assert.equal(porClave['HERRAMIENTA:2'].estado, 'DEVUELTA');
  assert.equal(porClave['HERRAMIENTA:2'].fechaDevolucion, '2026-03-06T10:00:00');

  assert.equal(porClave['MATERIAL:1'].estado, 'ENTREGADA');
  assert.deepEqual(porClave['MATERIAL:1'].producto, { id: 1, nombre: 'Cemento', codigo: null });
  assert.deepEqual(porClave['MATERIAL:1'].destinatario, { tipo: 'PROYECTO', id: 1, nombre: 'Obra Norte' });

  assert.equal(porClave['CONSUMIBLE:1'].cantidad, 2.5);
  assert.equal(porClave['CONSUMIBLE:1'].producto?.codigo, 'C-1');

  assert.equal(porClave['EPP:1'].cantidad, 1);
  assert.equal(porClave['EPP:1'].estado, 'ENTREGADA');
  assert.equal(porClave['EPP:1'].fechaVencimiento, '2027-03-04');
  assert.equal(porClave['EPP:1'].detalle, 'Talla M');
});

test('default order is fecha desc, then id desc', () => {
  const { consultar } = preparar();
  assert.deepEqual(claves(consultar()), ['HERRAMIENTA:2', 'EPP:1', 'CONSUMIBLE:1', 'MATERIAL:1', 'HERRAMIENTA:1']);
});

test('explicit ordering by fecha asc and by product name', () => {
  const { consultar } = preparar();
  assert.deepEqual(
    claves(consultar({ orden: 'fecha', dir: 'asc' })),
    ['HERRAMIENTA:1', 'MATERIAL:1', 'CONSUMIBLE:1', 'EPP:1', 'HERRAMIENTA:2'],
  );
  assert.deepEqual(
    claves(consultar({ orden: 'producto.nombre', dir: 'asc' })),
    ['EPP:1', 'MATERIAL:1', 'CONSUMIBLE:1', 'HERRAMIENTA:1', 'HERRAMIENTA:2'],
  );
  // Same name and same id across sources: tipo asc breaks the tie.
  assert.deepEqual(
    claves(consultar({ orden: 'destinatario.nombre', dir: 'desc' })),
    ['CONSUMIBLE:1', 'MATERIAL:1', 'HERRAMIENTA:2', 'EPP:1', 'HERRAMIENTA:1'],
  );
  lanza(() => consultar({ orden: 'cantidad' }), 'Campo de orden no permitido: cantidad');
});

test('productoId requires tipo; with tipo it filters one product', () => {
  const { consultar } = preparar();
  lanza(() => consultar({ productoId: '1' }), 'El filtro productoId requiere tipo');
  assert.deepEqual(claves(consultar({ tipo: 'HERRAMIENTA', productoId: '1' })), ['HERRAMIENTA:2', 'HERRAMIENTA:1']);
  assert.deepEqual(claves(consultar({ tipo: 'EPP' })), ['EPP:1']);
  lanza(() => consultar({ tipo: 'ROPA' }), 'Tipo de historial no válido: ROPA');
});

test('date range is inclusive on the day part', () => {
  const { consultar } = preparar();
  assert.deepEqual(
    claves(consultar({ fechaDesde: '2026-03-02', fechaHasta: '2026-03-04' })),
    ['EPP:1', 'CONSUMIBLE:1', 'MATERIAL:1'],
  );
  assert.deepEqual(claves(consultar({ fechaDesde: '2026-03-05' })), ['HERRAMIENTA:2']);
  assert.deepEqual(claves(consultar({ fechaHasta: '2026-03-01' })), ['HERRAMIENTA:1']);
  lanza(() => consultar({ fechaDesde: '2026-03-05', fechaHasta: '2026-03-01' }), 'La fecha desde no puede ser posterior a la fecha hasta');
});

test('voided rows are excluded by default and included with incluirAnuladas', () => {
  const { consultar } = preparar();
  assert.ok(!claves(consultar()).includes('CONSUMIBLE:2'));
  const p = consultar({ incluirAnuladas: 'true' });
  assert.equal(p.total, 6);
  const anulada = p.contenido.find((e) => e.tipo === 'CONSUMIBLE' && e.id === 2);
  assert.equal(anulada?.estado, 'ANULADA');
  assert.equal(anulada?.motivoAnulacion, 'Error de digitación');
  assert.equal(consultar({ incluirAnuladas: 'false' }).total, 5);
});

test('recipient filters, free text and paging', () => {
  const { consultar } = preparar();
  assert.deepEqual(claves(consultar({ empleadoId: '1' })), ['EPP:1', 'HERRAMIENTA:1']);
  assert.deepEqual(claves(consultar({ proyectoId: '1' })), ['CONSUMIBLE:1', 'MATERIAL:1']);
  assert.deepEqual(claves(consultar({ q: 'OBRA' })), ['HERRAMIENTA:2', 'CONSUMIBLE:1', 'MATERIAL:1']);
  assert.deepEqual(claves(consultar({ q: 'h-1' })), ['HERRAMIENTA:2', 'HERRAMIENTA:1']);
  assert.equal(consultar({ q: '%' }).total, 0);

  const p = consultar({ tamano: '2', pagina: '1' });
  assert.equal(p.total, 5);
  assert.equal(p.totalPaginas, 3);
  assert.deepEqual(claves(p), ['CONSUMIBLE:1', 'MATERIAL:1']);
});

test('unknown filters and malformed values are rejected', () => {
  const { consultar } = preparar();
  lanza(() => consultar({ foo: '1' }), 'Campo de filtro desconocido: foo');
  lanza(() => consultar({ empleadoId: 'x' }), 'Valor no numérico en empleadoId: x');
  lanza(() => consultar({ incluirAnuladas: 'si' }), 'Valor booleano inválido en incluirAnuladas: si');
  lanza(() => consultar({ fechaDesde: '2026-13-01' }), 'Formato de fecha inválido en fechaDesde: 2026-13-01');
});
