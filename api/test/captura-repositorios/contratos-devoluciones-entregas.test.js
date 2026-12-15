// @ts-check
// S3 capture: contracts (with their replaced snapshot and extras), purchase returns and PPE/clothing
// deliveries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert, afirmarBorrar } from './apoyo.js';
import { crearRepositorioContratos } from '../../src/modulos/contratos/repositorio.js';
import { crearRepositorioDevoluciones } from '../../src/modulos/devoluciones/repositorio.js';
import { crearRepositorioEntregas } from '../../src/modulos/entregas/repositorio.js';

const ANULACION = { en: '2026-12-15T10:00:00Z', por: 'admin', motivo: 'error' };

test('contratos: contract, replaced calculated snapshot, extras and voids are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioContratos(bd, { captura });
  const datos = {
    fechaInicio: '2026-01-01', fechaFin: null, estado: 'ACTIVO', empleadoId: 1,
    tipoContratoId: null, remuneracionMensual: 100000, faseAprendizaje: null,
  };

  const contrato = transaccion(() => repo.insertar(datos));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'contratos', clave: { id: contrato.id }, valores: { estado: 'ACTIVO', remuneracion_mensual_centavos: 100000 } });
  transaccion(() => repo.actualizar(contrato.id, { ...datos, estado: 'TERMINADO' }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'contratos', clave: { id: contrato.id }, valores: { estado: 'TERMINADO' } });

  const calculada = {
    contratoId: contrato.id, concepto: 'Cesantías', tipo: 'PRESTACION', quienPaga: 'EMPLEADOR',
    base: 100000, porcentaje: 8.33, valorMensual: 8330, valorAnual: 99960, obligatoria: true, fechaCalculo: '2026-12-15',
  };
  const [primera] = transaccion(() => repo.calculadas.reemplazar(contrato.id, [calculada]));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'contrato_prestacion_calculada', clave: { id: primera.id }, valores: { contrato_id: contrato.id, base_centavos: 100000, valor_mensual_centavos: 8330 } });

  const [segunda] = transaccion(() => repo.calculadas.reemplazar(contrato.id, [{ ...calculada, valorMensual: 9000 }]));
  assert.equal(cambios().length, 5);
  afirmarBorrar(cambios()[3], { tabla: 'contrato_prestacion_calculada', clave: { id: primera.id } });
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'contrato_prestacion_calculada', clave: { id: segunda.id }, valores: { valor_mensual_centavos: 9000 } });

  const extra = transaccion(() => repo.extras.insertar({
    contratoId: contrato.id, concepto: 'Bono', tipo: 'BONO', valor: 50000,
    fecha: '2026-12-15', vigenciaDesde: null, vigenciaHasta: null, observacion: null,
  }));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'contrato_prestacion_extra', clave: { id: extra.id }, valores: { contrato_id: contrato.id, valor_centavos: 50000 } });
  transaccion(() => repo.extras.anular(extra.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[6], { tabla: 'contrato_prestacion_extra', clave: { id: extra.id }, valores: { anulado_en: ANULACION.en } });

  transaccion(() => repo.anular(contrato.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[7], { tabla: 'contratos', clave: { id: contrato.id }, valores: { anulado_en: ANULACION.en } });
});

test('devoluciones: the return, its lines and the void are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioDevoluciones(bd, { captura });
  const devolucion = transaccion(() => repo.insertar({
    fecha: '2026-12-15', observacion: null, compraId: 1,
    lineas: [{ tipo: 'MATERIAL', productoId: 1, descripcion: 'Cemento', cantidad: 1 }],
  }));
  assert.equal(cambios().length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'devoluciones', clave: { id: devolucion.id }, valores: { compra_id: 1 } });
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'lineas_devoluciones', clave: { id: devolucion.lineas[0].id }, valores: { devolucion_id: devolucion.id, cantidad: 1 } });
  transaccion(() => repo.anular(devolucion.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'devoluciones', clave: { id: devolucion.id }, valores: { anulado_en: ANULACION.en } });
});

test('entregas: PPE and clothing deliveries capture insert, update and void', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioEntregas(bd, { captura });
  const epp = {
    fecha: '2026-12-15', observacion: null, fotoUrl: null, firmaUrl: null,
    fechaVencimiento: null, empleadoId: 1, eppId: 2,
  };
  const entregaEpp = transaccion(() => repo.epp.insertar(epp));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'entregas_epp', clave: { id: entregaEpp.id }, valores: { empleado_id: 1, epp_id: 2 } });
  transaccion(() => repo.epp.actualizar(entregaEpp.id, { ...epp, observacion: 'Entregado' }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'entregas_epp', clave: { id: entregaEpp.id }, valores: { observacion: 'Entregado' } });
  transaccion(() => repo.epp.anular(entregaEpp.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'entregas_epp', clave: { id: entregaEpp.id }, valores: { anulado_en: ANULACION.en } });

  const ropa = { fecha: '2026-12-15', fotoUrl: null, firmaUrl: null, observacion: null, empleadoId: 1 };
  const entregaRopa = transaccion(() => repo.ropa.insertar(ropa));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'entregas_ropa', clave: { id: entregaRopa.id }, valores: { empleado_id: 1 } });
  transaccion(() => repo.ropa.actualizar(entregaRopa.id, { ...ropa, observacion: 'Dotación' }));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'entregas_ropa', clave: { id: entregaRopa.id }, valores: { observacion: 'Dotación' } });
  transaccion(() => repo.ropa.anular(entregaRopa.id, ANULACION));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'entregas_ropa', clave: { id: entregaRopa.id }, valores: { anulado_en: ANULACION.en } });
});
