// @ts-check
// Project detail (materials with snapshot / estimated price, labour from minutas and the ACTIVO
// contract, other expenses, totals, date range) and the project expenses use cases (validations,
// categories, voiding) over an in-memory database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../src/plataforma/db/esquema/index.js';
import { migrar } from '../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../src/dependencias/reloj-sistema.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import { ErrorDominio } from '../src/nucleo/errores.js';
import { crearRepositorioDetalleProyecto } from '../src/modulos/detalle-proyecto/repositorio.js';
import { crearCasosDetalleProyecto } from '../src/modulos/detalle-proyecto/casos-de-uso.js';
import { aSalidaDetalle } from '../src/modulos/detalle-proyecto/esquemas.js';
import { crearRepositorioGastosProyecto } from '../src/modulos/gastos-proyecto/repositorio.js';
import { crearCasosGastosProyecto } from '../src/modulos/gastos-proyecto/casos-de-uso.js';
import { aComandoGasto, GastoEntrada } from '../src/modulos/gastos-proyecto/esquemas.js';
import {
  NOMBRE_DUPLICADO, PROYECTO_NO_ENCONTRADO, CATEGORIA_INACTIVA, MONTO_POSITIVO,
} from '../src/modulos/gastos-proyecto/dominio.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle', 'principal');

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = { actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 }, origen: { ip: null, requestId: null, ruta: null } };

/**
 * @param {() => unknown} fn
 * @param {string} mensaje
 * @param {string} [tipo]
 */
const lanza = (fn, mensaje, tipo = 'invalido') =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === tipo);

const preparar = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR, crearRelojSistema('America/Bogota'));
  sqlite.exec(`
    INSERT INTO proyectos (id, codigo, nombre, cliente, estado) VALUES (1, 'P1', 'Obra norte', 'ACME', 'ACTIVO'), (2, 'P2', 'Otra', NULL, 'ACTIVO');
    INSERT INTO proveedores (id, nombre) VALUES (1, 'Volquetas SA');
    INSERT INTO materiales (id, nombre, unidad, stock) VALUES (1, 'Cemento', 'bulto', 50);
    INSERT INTO consumibles (id, nombre, unidad, stock) VALUES (1, 'Pintura', 'galon', 10);
    INSERT OR REPLACE INTO costos_materiales (material_id, costo_promedio_centavos, actualizado_en) VALUES (1, 600000, 'x');
    INSERT OR REPLACE INTO costos_consumibles (consumible_id, costo_promedio_centavos, actualizado_en) VALUES (1, 25050, 'x');
    INSERT INTO asignaciones_materiales (id, cantidad, fecha, material_id, proyecto_id, costo_unitario_centavos) VALUES
      (1, 2, '2026-05-01', 1, 1, 500000),
      (2, 1, '2026-06-01', 1, 1, NULL),
      (3, 9, '2026-05-01', 1, 2, 500000);
    INSERT INTO asignaciones_materiales (id, cantidad, fecha, material_id, proyecto_id, costo_unitario_centavos, anulado_en) VALUES
      (4, 7, '2026-05-01', 1, 1, 500000, '2026-05-02T00:00:00Z');
    INSERT INTO asignaciones_consumibles (id, cantidad, fecha, consumible_id, proyecto_id) VALUES (1, 1.5, '2026-05-10', 1, 1);
    INSERT INTO empleados (id, nombre) VALUES (1, 'Ana'), (2, 'Luis');
    INSERT INTO contratos (id, fecha_inicio, estado, empleado_id, remuneracion_mensual_centavos) VALUES (1, '2026-01-01', 'ACTIVO', 1, 130000000);
    INSERT INTO contratos (id, fecha_inicio, estado, empleado_id, remuneracion_mensual_centavos, anulado_en) VALUES (2, '2026-01-01', 'ACTIVO', 2, 200000000, '2026-01-02');
    INSERT INTO minutas (hora, fecha, empleado_id, proyecto_id) VALUES
      ('07:00', '2026-05-01', 1, 1), ('13:00', '2026-05-01', 1, 1), ('07:00', '2026-05-02', 1, 1), ('07:00', '2026-06-01', 2, 1);
    INSERT INTO minutas (hora, fecha, empleado_id, proyecto_id, anulado_en) VALUES ('07:00', '2026-05-03', 1, 1, '2026-05-04');
  `);
  const bd = drizzle({ client: sqlite, schema: esquema });
  const detalle = crearCasosDetalleProyecto({ repo: crearRepositorioDetalleProyecto(bd), decimal: crearDecimal() });
  /** @type {string[]} */
  const publicados = [];
  const gastos = crearCasosGastosProyecto({
    repo: crearRepositorioGastosProyecto(bd),
    reloj: { ahoraIso: () => '2026-08-20T10:00:00Z' },
    transaccion: (fn) => sqlite.transaction(fn)(),
    auditor: { registrar: () => {} },
    notificador: { publicar: (r) => { publicados.push(r); } },
  });
  return { sqlite, detalle, gastos, publicados };
};

test('detalle: three blocks, estimated price, labour and totals', () => {
  const { detalle, gastos } = preparar();
  gastos.gastos.crear({ proyectoId: 1, fecha: '2026-05-15', categoriaId: 1, descripcion: 'Acarreo de arena', proveedorId: 1, montoCentavos: 200000 }, CTX);
  const d = detalle.obtener(1, {});
  assert.equal(d.proyecto.nombre, 'Obra norte');

  const porId = new Map(d.materiales.map((m) => [`${m.tipo}:${m.asignacionId}`, m]));
  assert.equal(d.materiales.length, 3);
  assert.deepEqual([porId.get('MATERIAL:1')?.precioUnitarioCentavos, porId.get('MATERIAL:1')?.subtotalCentavos, porId.get('MATERIAL:1')?.precioEstimado], [500000, 1000000, false]);
  assert.deepEqual([porId.get('MATERIAL:2')?.precioUnitarioCentavos, porId.get('MATERIAL:2')?.precioEstimado], [600000, true]);
  assert.deepEqual([porId.get('CONSUMIBLE:1')?.subtotalCentavos, porId.get('CONSUMIBLE:1')?.unidad], [37575, 'galon']);

  const ana = d.empleados.find((e) => e.empleadoId === 1);
  const luis = d.empleados.find((e) => e.empleadoId === 2);
  assert.deepEqual([ana?.diasAsignados, ana?.salarioMensualCentavos, ana?.costoEstimadoCentavos], [2, 130000000, 8666667]);
  assert.deepEqual([luis?.diasAsignados, luis?.salarioMensualCentavos, luis?.costoEstimadoCentavos], [1, null, null]);

  assert.equal(d.otrosGastos.length, 1);
  assert.deepEqual(d.otrosGastos[0].categoria, { id: 1, nombre: 'Acarreo' });
  assert.deepEqual(d.totales, { materialesCentavos: 1637575, manoDeObraCentavos: 8666667, otrosGastosCentavos: 200000, totalCentavos: 10504242 });

  const s = aSalidaDetalle(d);
  assert.deepEqual(s.totales, { materiales: 1637575, manoDeObra: 8666667, otrosGastos: 200000, total: 10504242 });
  assert.equal(s.otrosGastos[0].monto, 200000);
});

test('detalle: date range applies to the three blocks; unknown project 404; bad range 400', () => {
  const { detalle, gastos } = preparar();
  gastos.gastos.crear({ proyectoId: 1, fecha: '2026-05-15', categoriaId: 1, montoCentavos: 200000 }, CTX);
  gastos.gastos.crear({ proyectoId: 1, fecha: '2026-07-01', categoriaId: 2, montoCentavos: 999 }, CTX);
  const d = detalle.obtener(1, { fechaDesde: '2026-05-01', fechaHasta: '2026-05-31' });
  assert.deepEqual(d.materiales.map((m) => `${m.tipo}:${m.asignacionId}`).sort(), ['CONSUMIBLE:1', 'MATERIAL:1']);
  assert.deepEqual(d.empleados.map((e) => [e.empleadoId, e.diasAsignados]), [[1, 2]]);
  assert.deepEqual(d.otrosGastos.map((g) => g.montoCentavos), [200000]);
  assert.equal(d.totales.totalCentavos, 1037575 + 8666667 + 200000);
  lanza(() => detalle.obtener(99, {}), 'Proyecto no encontrado', 'no-encontrado');
  lanza(() => detalle.obtener(1, { fechaDesde: '2026-06-01', fechaHasta: '2026-05-01' }), 'La fecha desde no puede ser mayor que la fecha hasta');
});

test('gastos: validations, inactive category, voiding and SSE', () => {
  const { gastos, detalle, publicados } = preparar();
  const base = { proyectoId: 1, fecha: '2026-05-15', categoriaId: 1, montoCentavos: 100 };
  lanza(() => gastos.gastos.crear({ ...base, proyectoId: 99 }, CTX), PROYECTO_NO_ENCONTRADO, 'no-encontrado');
  lanza(() => gastos.gastos.crear({ ...base, fecha: ' ' }, CTX), 'La fecha es obligatoria');
  lanza(() => gastos.gastos.crear({ ...base, montoCentavos: 0 }, CTX), MONTO_POSITIVO);
  lanza(() => gastos.gastos.crear({ ...base, categoriaId: 999 }, CTX), 'Categoría no encontrada', 'no-encontrado');
  lanza(() => gastos.gastos.crear({ ...base, proveedorId: 77 }, CTX), 'Proveedor no encontrado', 'no-encontrado');

  const g = gastos.gastos.crear(base, CTX);
  gastos.categorias.desactivar(1, CTX);
  lanza(() => gastos.gastos.crear(base, CTX), CATEGORIA_INACTIVA);
  // Editing an expense that already had the (now inactive) category is allowed.
  const e = gastos.gastos.actualizar(g.id, { ...base, montoCentavos: 300 }, CTX);
  assert.equal(e.montoCentavos, 300);

  gastos.gastos.anular(g.id, CTX);
  assert.equal(gastos.gastos.porProyecto(1).length, 0);
  assert.equal(detalle.obtener(1, {}).totales.otrosGastosCentavos, 0);
  lanza(() => gastos.gastos.anular(g.id, CTX), 'Gasto no encontrado', 'no-encontrado');
  assert.ok(publicados.includes('gastos-proyecto'));
  assert.ok(publicados.includes('categorias-gasto'));
});

test('categorias: duplicate name 409 (case-insensitive), deactivate keeps the row', () => {
  const { gastos } = preparar();
  lanza(() => gastos.categorias.crear({ nombre: ' acarreo ' }, CTX), NOMBRE_DUPLICADO, 'conflicto');
  const c = gastos.categorias.crear({ nombre: 'Maquinaria' }, CTX);
  assert.equal(c.activo, true);
  lanza(() => gastos.categorias.actualizar(c.id, { nombre: 'Otro' }, CTX), NOMBRE_DUPLICADO, 'conflicto');
  gastos.categorias.desactivar(c.id, CTX);
  assert.equal(gastos.categorias.listar().find((x) => x.id === c.id)?.activo, false);
  lanza(() => gastos.categorias.crear({ nombre: '' }, CTX), 'El nombre es obligatorio');
});

test('esquemas: monto in integer cents (C5), nested references and unknown keys ignored', () => {
  const cmd = aComandoGasto(GastoEntrada.parse({
    id: 3, proyecto: { id: 1 }, fecha: '2026-05-15', categoria: { id: 2, nombre: 'x' }, monto: '150050', extra: true,
  }));
  assert.deepEqual(cmd, { proyectoId: 1, fecha: '2026-05-15', categoriaId: 2, descripcion: null, proveedorId: null, montoCentavos: 150050 });
});
