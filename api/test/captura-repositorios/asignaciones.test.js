// @ts-check
// S3 capture: tool, material and consumable assignments, including the mass unlink of a tool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert } from './apoyo.js';
import { crearRepositorioAsignaciones } from '../../src/modulos/asignaciones/repositorio.js';

const ANULACION = { en: '2026-12-15T10:00:00Z', por: 'admin', motivo: 'error' };

test('asignaciones de herramientas: insert, update, void and the mass unlink are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioAsignaciones(bd, { captura });
  const datos = { lugar: 'Obra', fecha: '2026-12-15', devuelta: false, fechaDevolucion: null, cantidad: 1, empleadoId: 1, herramientaId: 5 };

  const primera = transaccion(() => repo.herramientas.insertar(datos));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'asignaciones_herramientas', clave: { id: primera.id }, valores: { herramienta_id: 5, cantidad: 1 } });
  transaccion(() => repo.herramientas.actualizar(primera.id, { ...datos, cantidad: 2 }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'asignaciones_herramientas', clave: { id: primera.id }, valores: { cantidad: 2 } });
  const segunda = transaccion(() => repo.herramientas.insertar({ ...datos, cantidad: 1 }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'asignaciones_herramientas', clave: { id: segunda.id }, valores: { herramienta_id: 5 } });

  transaccion(() => repo.herramientas.desvincular(5));
  assert.equal(cambios().length, 5);
  const desvinculadas = cambios().slice(3);
  assert.deepEqual(desvinculadas.map((c) => c.clave.id).sort(), [primera.id, segunda.id].sort());
  for (const cambio of desvinculadas) {
    afirmarUpsert(sqlite, cambio, {
      tabla: 'asignaciones_herramientas',
      clave: { id: Number(cambio.clave.id) },
      valores: { herramienta_id: null },
    });
  }

  transaccion(() => repo.herramientas.anular(primera.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'asignaciones_herramientas', clave: { id: primera.id }, valores: { anulado_en: ANULACION.en } });
});

test('asignaciones de materiales y consumibles: insert, update and void are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioAsignaciones(bd, { captura });

  const material = transaccion(() => repo.materiales.insertar({
    cantidad: 2, fecha: '2026-12-15', observacion: null, movimientoId: null, materialId: 4, proyectoId: 1,
  }));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'asignaciones_materiales', clave: { id: material.id }, valores: { material_id: 4, cantidad: 2 } });
  transaccion(() => repo.materiales.actualizar(material.id, {
    cantidad: 3, fecha: '2026-12-15', observacion: null, movimientoId: null, materialId: 4, proyectoId: 1,
  }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'asignaciones_materiales', clave: { id: material.id }, valores: { cantidad: 3 } });
  transaccion(() => repo.materiales.anular(material.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'asignaciones_materiales', clave: { id: material.id }, valores: { anulado_en: ANULACION.en } });

  const consumible = transaccion(() => repo.consumibles.insertar({
    cantidad: 1, fecha: '2026-12-15', observacion: null, consumibleId: 7, proyectoId: 1,
  }));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'asignaciones_consumibles', clave: { id: consumible.id }, valores: { consumible_id: 7, cantidad: 1 } });
  transaccion(() => repo.consumibles.actualizar(consumible.id, {
    cantidad: 2, fecha: '2026-12-15', observacion: null, consumibleId: 7, proyectoId: 1,
  }));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'asignaciones_consumibles', clave: { id: consumible.id }, valores: { cantidad: 2 } });
  transaccion(() => repo.consumibles.anular(consumible.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'asignaciones_consumibles', clave: { id: consumible.id }, valores: { anulado_en: ANULACION.en } });
});
