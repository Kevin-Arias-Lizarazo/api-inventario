// @ts-check
// S3 capture: project expenses (categories and expenses) and purchase orders with their lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert } from './apoyo.js';
import { crearRepositorioGastosProyecto } from '../../src/modulos/gastos-proyecto/repositorio.js';
import { crearRepositorioOrdenesCompra } from '../../src/modulos/ordenes-compra/repositorio.js';
import { centavos } from '../../src/nucleo/tipos.js';

test('gastos de proyecto: category insert/update and expense insert/update/void are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioGastosProyecto(bd, { captura });

  const categoria = transaccion(() => repo.categorias.insertar({ nombre: 'Combustible', activo: true }));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'categorias_gasto', clave: { id: categoria.id }, valores: { nombre: 'Combustible', activo: true } });
  transaccion(() => repo.categorias.actualizar(categoria.id, { nombre: 'Combustible', activo: false }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'categorias_gasto', clave: { id: categoria.id }, valores: { activo: false } });

  const datos = { proyectoId: 1, fecha: '2026-12-15', categoriaId: categoria.id, descripcion: 'Gasolina', proveedorId: null, montoCentavos: centavos(5000) };
  const gasto = transaccion(() => repo.gastos.insertar(datos, '2026-12-15T10:00:00Z'));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'gastos_proyecto', clave: { id: gasto.id }, valores: { monto_centavos: 5000, creado_en: '2026-12-15T10:00:00Z' } });
  transaccion(() => repo.gastos.actualizar(gasto.id, { ...datos, montoCentavos: centavos(6000) }));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'gastos_proyecto', clave: { id: gasto.id }, valores: { monto_centavos: 6000 } });
  transaccion(() => repo.gastos.anular(gasto.id, { en: '2026-12-15T11:00:00Z', por: 'admin', motivo: 'duplicado' }));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'gastos_proyecto', clave: { id: gasto.id }, valores: { anulado_en: '2026-12-15T11:00:00Z', motivo_anulacion: 'duplicado' } });
});

test('órdenes de compra: the order and every line it writes, replaces or voids are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioOrdenesCompra(bd, { captura });
  const linea = { tipo: 'MATERIAL', productoId: 1, descripcion: 'Cemento', cantidad: 2, costoUnitario: 1000, subtotal: 2000 };

  const orden = transaccion(() => repo.insertar({ fecha: '2026-12-15', observacion: null, total: 2000, proveedorId: 1, lineas: [linea] }));
  assert.equal(cambios().length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'ordenes_compra', clave: { id: orden.id }, valores: { total_centavos: 2000 } });
  const lineaId = orden.lineas[0].id;
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'lineas_ordenes_compra', clave: { id: lineaId }, valores: { orden_id: orden.id, cantidad: 2 } });

  transaccion(() => repo.actualizar(orden.id, {
    fecha: '2026-12-15', observacion: null, total: 3000, proveedorId: 1,
    lineas: [{ ...linea, cantidad: 3, subtotal: 3000 }, { tipo: 'EPP', productoId: 2, descripcion: 'Casco', cantidad: 1, costoUnitario: 500, subtotal: 500 }],
  }));
  assert.equal(cambios().length, 6);
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'ordenes_compra', clave: { id: orden.id }, valores: { total_centavos: 3000 } });
  assert.deepEqual(cambios()[3], { tabla: 'lineas_ordenes_compra', op: 'borrar', clave: { id: lineaId } });
  const nuevas = /** @type {any[]} */ (sqlite.prepare('SELECT id FROM lineas_ordenes_compra WHERE orden_id = ? ORDER BY id').all(orden.id));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'lineas_ordenes_compra', clave: { id: nuevas[0].id }, valores: { cantidad: 3 } });
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'lineas_ordenes_compra', clave: { id: nuevas[1].id }, valores: { tipo: 'EPP', cantidad: 1 } });

  transaccion(() => repo.anular(orden.id, { en: '2026-12-15T12:00:00Z', por: 'admin', motivo: 'error' }));
  afirmarUpsert(sqlite, cambios()[6], { tabla: 'ordenes_compra', clave: { id: orden.id }, valores: { anulado_en: '2026-12-15T12:00:00Z' } });
});
