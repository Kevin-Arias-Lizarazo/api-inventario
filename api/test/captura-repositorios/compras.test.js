// @ts-check
// S3 capture: purchases with their lines (replaced on edit) and payments (voided, never deleted).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert, afirmarBorrar } from './apoyo.js';
import { crearRepositorioCompras } from '../../src/modulos/compras/repositorio.js';
import { centavos } from '../../src/nucleo/tipos.js';

test('compras: the purchase, its replaced lines and its voided payments are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioCompras(bd, { captura });
  const linea = { tipo: 'MATERIAL', productoId: 1, descripcion: 'Cemento', cantidad: 1, costoUnitarioCentavos: centavos(1000), subtotalCentavos: centavos(1000) };

  const compra = transaccion(() => repo.compras.insertar({
    fecha: '2026-12-15', observacion: null, proveedorId: 1, numeroFactura: 'F-1',
    totalCentavos: centavos(1000), sinPrecio: false, lineas: [linea],
  }));
  assert.equal(cambios().length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'compras', clave: { id: compra.id }, valores: { numero_factura: 'F-1', total_centavos: 1000 } });
  const lineaId = compra.lineas[0].id;
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'lineas_compras', clave: { id: lineaId }, valores: { compra_id: compra.id, cantidad: 1 } });

  transaccion(() => repo.compras.actualizar(compra.id, {
    fecha: '2026-12-15', observacion: null, proveedorId: 1, numeroFactura: 'F-1',
    totalCentavos: centavos(2000), sinPrecio: false, lineas: [{ ...linea, cantidad: 2, subtotalCentavos: centavos(2000) }],
  }));
  assert.equal(cambios().length, 5);
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'compras', clave: { id: compra.id }, valores: { total_centavos: 2000 } });
  afirmarBorrar(cambios()[3], { tabla: 'lineas_compras', clave: { id: lineaId } });
  const nuevaLinea = /** @type {{ id: number }} */ (sqlite.prepare('SELECT id FROM lineas_compras WHERE compra_id = ?').get(compra.id));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'lineas_compras', clave: { id: nuevaLinea.id }, valores: { cantidad: 2, subtotal_centavos: 2000 } });

  const pago = transaccion(() => repo.pagos.insertar({ compraId: compra.id, fecha: '2026-12-15', montoCentavos: centavos(500), observacion: null }));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'pagos_compra', clave: { id: pago.id }, valores: { compra_id: compra.id, monto_centavos: 500 } });
  transaccion(() => repo.pagos.anular(pago.id, { en: '2026-12-15T13:00:00Z', por: 'admin', motivo: 'error' }));
  afirmarUpsert(sqlite, cambios()[6], { tabla: 'pagos_compra', clave: { id: pago.id }, valores: { anulado_en: '2026-12-15T13:00:00Z' } });

  transaccion(() => repo.compras.anular(compra.id, { en: '2026-12-15T14:00:00Z', por: 'admin', motivo: 'error' }));
  afirmarUpsert(sqlite, cambios()[7], { tabla: 'compras', clave: { id: compra.id }, valores: { anulado_en: '2026-12-15T14:00:00Z' } });
});
