// @ts-check
// S3 capture: inventory catalogs, stock movements, adjustments and weighted-average costs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert, afirmarBorrar } from './apoyo.js';
import { crearRepositorioInventario } from '../../src/modulos/inventario/repositorio.js';

const CATALOGO = { existeTabla: () => true, existeColumna: () => true };
const ANULACION = { en: '2026-12-15T10:00:00Z', por: 'admin', motivo: 'error' };

test('inventario: catalog inserts, updates and deletes are captured for every product table', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioInventario(bd, CATALOGO, { captura });

  const material = transaccion(() => repo.materiales.insertar({
    nombre: 'Cemento', marca: null, unidad: null, stock: 0, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null,
  }));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'materiales', clave: { id: material.id }, valores: { nombre: 'Cemento', stock: 0 } });
  transaccion(() => repo.materiales.actualizar(material.id, {
    nombre: 'Cemento gris', marca: null, unidad: null, stock: 0, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null,
  }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'materiales', clave: { id: material.id }, valores: { nombre: 'Cemento gris' } });

  const herramienta = transaccion(() => repo.herramientas.insertar({
    nombre: 'Taladro', marca: null, codigo: 'H1', descripcion: null, fotoUrl: null,
    cantidadTotal: 1, cantidadDanada: 0, cantidadPerdida: 0, ultimoCosto: null, stockMinimo: null,
  }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'herramientas', clave: { id: herramienta.id }, valores: { nombre: 'Taladro', codigo: 'H1' } });
  const consumible = transaccion(() => repo.consumibles.insertar({
    codigo: 'C1', nombre: 'Silicón', marca: null, unidad: null, stock: 0, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null,
  }));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'consumibles', clave: { id: consumible.id }, valores: { nombre: 'Silicón', codigo: 'C1' } });
  const epp = transaccion(() => repo.epp.insertar({
    nombre: 'Casco', marca: null, descripcion: null, stock: 0, ultimoCosto: null, stockMinimo: null, fechaVencimiento: null, fotoUrl: null,
  }));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'epp', clave: { id: epp.id }, valores: { nombre: 'Casco' } });

  transaccion(() => repo.epp.eliminar(epp.id));
  afirmarBorrar(cambios()[5], { tabla: 'epp', clave: { id: epp.id } });
});

test('inventario: movement inserts, edits, voids and mass voids are captured with the product key', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioInventario(bd, CATALOGO, { captura });
  const d = { tipo: 'INGRESO', cantidad: 10, fecha: '2026-12-15', observacion: 'Compra' };

  const primero = transaccion(() => repo.movimientos.MATERIAL.insertar(1, d, null));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'movimientos_materiales', clave: { id: primero.id }, valores: { material_id: 1, cantidad: 10, tipo: 'INGRESO' } });
  transaccion(() => repo.movimientos.MATERIAL.actualizar(primero.id, { ...d, cantidad: 12 }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'movimientos_materiales', clave: { id: primero.id }, valores: { cantidad: 12 } });
  transaccion(() => repo.movimientos.MATERIAL.anular(primero.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'movimientos_materiales', clave: { id: primero.id }, valores: { anulado_en: ANULACION.en } });

  const otro = transaccion(() => repo.movimientos.EPP.insertar(2, { ...d, cantidad: 3 }, null));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'movimientos_epp', clave: { id: otro.id }, valores: { epp_id: 2, cantidad: 3 } });
  const segundo = transaccion(() => repo.movimientos.EPP.insertar(2, { ...d, cantidad: 4 }, null));
  const anulados = transaccion(() => repo.movimientos.EPP.anularPorProducto(2, ANULACION));
  assert.equal(anulados, 2);
  assert.equal(cambios().length, 7);
  const enMasa = cambios().slice(5);
  assert.deepEqual(enMasa.map((c) => c.clave.id).sort(), [otro.id, segundo.id].sort());
  for (const cambio of enMasa) {
    const id = Number(cambio.clave.id);
    afirmarUpsert(sqlite, cambio, { tabla: 'movimientos_epp', clave: { id }, valores: { anulado_en: ANULACION.en } });
  }
});

test('inventario: adjustments capture the header, every line and the void', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioInventario(bd, CATALOGO, { captura });
  const ajuste = transaccion(() => repo.ajustes.insertar({
    fecha: '2026-12-15', observacion: null, motivo: 'CONTEO',
    lineas: [{ tipoMovimiento: 'INGRESO', tipoProducto: 'MATERIAL', productoId: 1, descripcion: null, cantidad: 5, cantidadDisponible: 5 }],
  }));
  assert.equal(cambios().length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'ajustes', clave: { id: ajuste.id }, valores: { motivo: 'CONTEO' } });
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'lineas_ajustes', clave: { id: ajuste.lineas[0].id }, valores: { ajuste_id: ajuste.id, cantidad: 5, cantidad_disponible: 5 } });
  transaccion(() => repo.ajustes.anular(ajuste.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'ajustes', clave: { id: ajuste.id }, valores: { anulado_en: ANULACION.en } });
});

test('inventario: cost rows are captured with the product column as key and the base kept on updates', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioInventario(bd, CATALOGO, { captura });
  const material = transaccion(() => repo.materiales.insertar({
    nombre: 'Cemento', marca: null, unidad: null, stock: 0, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null,
  }));
  transaccion(() => repo.costos.guardar('MATERIAL', material.id, 500000, '2026-12-15T10:00:00Z', 400000));
  afirmarUpsert(sqlite, cambios()[1], {
    tabla: 'costos_materiales',
    clave: { material_id: material.id },
    valores: { costo_promedio_centavos: 500000, costo_base_centavos: 400000 },
  });
  transaccion(() => repo.costos.guardar('MATERIAL', material.id, 600000, '2026-12-16T10:00:00Z'));
  afirmarUpsert(sqlite, cambios()[2], {
    tabla: 'costos_materiales',
    clave: { material_id: material.id },
    valores: { costo_promedio_centavos: 600000, costo_base_centavos: 400000 },
  });
});
