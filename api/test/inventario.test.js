// @ts-check
// Inventory rules (pure domain) and the cases ported from Java HerramientaAplicacionTest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDominio } from '../src/nucleo/errores.js';
import {
  validarMovimiento, nuevoStockEntero, nuevoTotalHerramienta, disponible, ocupadas, conDisponibilidad,
  validarCantidadTotal, validarAjuste, normalizarLinea, etiquetaAjuste, ordenarPorFechaDesc,
  bajoMinimo, ordenarAlertasReposicion, diasRestantes, diaEpoca, ventanaVencimiento, compararIgnorandoMayusculas,
  tipoOpuesto, signo,
} from '../src/modulos/inventario/dominio.js';
import { crearCasosInventario } from '../src/modulos/inventario/casos-de-uso.js';

/**
 * @param {() => unknown} fn
 * @param {string} mensaje
 * @param {string} [tipo]
 */
const lanza = (fn, mensaje, tipo = 'invalido') =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === tipo);

const herramienta = (/** @type {Partial<import('../src/modulos/inventario/dominio.js').Herramienta>} */ h = {}) => ({
  id: 1, nombre: 'Taladro', marca: null, codigo: 'H1', descripcion: null, fotoUrl: null,
  cantidadTotal: 5, cantidadDanada: 1, cantidadPerdida: 1, ultimoCosto: null, stockMinimo: null, ...h,
});

test('validarMovimiento: quantity, precision (consumables) and type, in Java order', () => {
  lanza(() => validarMovimiento({ tipo: 'X', cantidad: 0, fecha: null, observacion: null }), 'La cantidad debe ser mayor a cero');
  lanza(() => validarMovimiento({ tipo: 'X', cantidad: 2, fecha: null, observacion: null }), 'El tipo debe ser INGRESO o EGRESO');
  lanza(() => validarMovimiento({ tipo: 'X', cantidad: 1.25, fecha: null, observacion: null }, () => false), 'La cantidad admite máximo un decimal');
  assert.doesNotThrow(() => validarMovimiento({ tipo: 'EGRESO', cantidad: 1.5, fecha: null, observacion: null }, () => true));
});

test('stock rules: materials cannot go negative; tools cannot drop below units in use', () => {
  assert.equal(nuevoStockEntero(10, -10), 0);
  lanza(() => nuevoStockEntero(3, -4), 'Stock insuficiente para realizar el egreso');
  const h = herramienta();
  assert.equal(ocupadas(h, 2), 4);
  assert.equal(disponible(h, 2), 1);
  assert.deepEqual(conDisponibilidad(h, 2).cantidadDisponible, 1);
  assert.equal(nuevoTotalHerramienta(h, 2, -1), 4);
  lanza(() => nuevoTotalHerramienta(h, 2, -2), 'No se puede egresar: quedarían menos unidades que las en uso/dañadas/perdidas');
  lanza(() => validarCantidadTotal(0), 'La cantidad total debe ser mayor a cero');
  assert.equal(signo('INGRESO'), 1);
  assert.equal(signo('OTRO'), -1);
  assert.equal(tipoOpuesto('INGRESO'), 'EGRESO');
});

test('validarAjuste keeps Java order and "null" in messages', () => {
  lanza(() => validarAjuste({ fecha: ' ' }), 'La fecha es obligatoria');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: null }), 'Motivo no válido: null');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: 'CONTEO', lineas: [] }), 'Debe agregar al menos una línea');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: 'CONTEO', lineas: [{ tipoProducto: 'X' }] }), 'Tipo de producto no válido: X');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: 'CONTEO', lineas: [{ tipoProducto: 'EPP' }] }), 'Seleccione un producto válido');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: 'CONTEO', lineas: [{ tipoProducto: 'EPP', productoId: 1, cantidadDisponible: -1 }] }),
    'La cantidad disponible no puede ser negativa');
  lanza(() => validarAjuste({ fecha: '2026-08-15', motivo: 'MERMA', lineas: [{ tipoProducto: 'EPP', productoId: 1, cantidad: 2, tipoMovimiento: 'Y' }] }),
    'Tipo de movimiento no válido: Y');
});

test('normalizarLinea turns a target quantity into a movement', () => {
  const base = { tipoMovimiento: null, tipoProducto: 'MATERIAL', productoId: 1, descripcion: null, cantidad: null, cantidadDisponible: 8 };
  assert.deepEqual(normalizarLinea(base, 13), { ...base, tipoMovimiento: 'EGRESO', cantidad: 5 });
  assert.deepEqual(normalizarLinea(base, 3), { ...base, tipoMovimiento: 'INGRESO', cantidad: 5 });
  lanza(() => normalizarLinea(base, 8), 'La cantidad disponible ya coincide con el inventario actual');
  assert.equal(etiquetaAjuste(7), 'Ajuste #7');
});

test('ordenarPorFechaDesc is stable and puts null dates last', () => {
  const r = ordenarPorFechaDesc([
    { id: 1, fecha: '2026-08-12' }, { id: 2, fecha: null }, { id: 3, fecha: '2026-08-15' }, { id: 4, fecha: '2026-08-12' },
  ]);
  assert.deepEqual(r.map((x) => x.id), [3, 1, 4, 2]);
});

test('alerts: minimum, ordering and expiry window', () => {
  assert.equal(bajoMinimo(5, 5), true);
  assert.equal(bajoMinimo(0, 0), false);
  assert.equal(bajoMinimo(0, null), false);
  const orden = ordenarAlertasReposicion([
    { tipo: 'MATERIAL', productoId: 1, nombre: 'b', marca: null, stock: 0, stockMinimo: 1 },
    { tipo: 'EPP', productoId: 2, nombre: null, marca: null, stock: 0, stockMinimo: 1 },
    { tipo: 'EPP', productoId: 3, nombre: 'Arnés', marca: null, stock: 0, stockMinimo: 1 },
  ]);
  assert.deepEqual(orden.map((a) => a.productoId), [3, 2, 1]);
  assert.ok(compararIgnorandoMayusculas('abc', 'ABD') < 0);
  assert.equal(diaEpoca('2026-02-30'), null);
  assert.equal(diasRestantes('2026-11-10', '2026-10-31', 30), 10);
  assert.equal(diasRestantes('2026-10-30', '2026-10-31', 30), null);
  assert.equal(diasRestantes('2026-12-31', '2026-10-31', 30), null);
  assert.equal(ventanaVencimiento(-1), 30);
});

// ---- Java HerramientaAplicacionTest ----

/** @param {{ existeCodigo?: boolean, existe?: boolean }} [o] */
const casosConFakes = (o = {}) => {
  /** @type {any[]} */
  const insertadas = [];
  /** @type {any[]} */
  const consultas = [];
  const h = herramienta({ id: 42 });
  const repo = /** @type {any} */ ({
    movimientos: {},
    herramientas: {
      porId: (/** @type {number} */ id) => (o.existe === false ? null : { ...h, id }),
      existeNombre: () => false,
      existeCodigo: () => o.existeCodigo === true,
      insertar: (/** @type {any} */ d) => {
        const fila = { id: 500, ...d };
        insertadas.push(fila);
        return fila;
      },
    },
  });
  const casos = crearCasosInventario({
    repo,
    asignaciones: {
      activasPorHerramienta: () => new Map(),
      activas: () => 0,
      tieneActiva: () => false,
      desvincular: () => {},
      paginar: (c) => {
        consultas.push(c);
        return { contenido: [], pagina: 0, tamano: 50, total: 0, totalPaginas: 0 };
      },
    },
    devoluciones: { tieneProducto: () => false },
    entregasEpp: { tieneEpp: () => false, conVencimiento: () => [] },
    preciosCompra: { lineasDeProducto: () => [] },
    decimal: /** @type {any} */ ({}),
    reloj: { ahoraIso: () => '2026-10-31T00:00:00.000Z', hoyLocal: () => '2026-10-31' },
    firmador: { firmar: (u) => u ?? null, normalizar: (u) => u ?? null },
    transaccion: (fn) => fn(),
    auditor: { registrar: () => {} },
    notificador: { publicar: () => {} },
  });
  return { casos, insertadas, consultas };
};

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = { actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 }, origen: { ip: null, requestId: null, ruta: null } };

test('crearConCodigo keeps the scanned code', () => {
  const { casos } = casosConFakes();
  const creada = casos.herramientas.crearConCodigo({ nombre: 'Martillo', codigo: 'H999', cantidadTotal: 1 }, CTX);
  assert.equal(creada.codigo, 'H999');
  assert.equal(creada.id, 500);
});

test('crearConCodigo rejects a code already in use (409)', () => {
  const { casos, insertadas } = casosConFakes({ existeCodigo: true });
  lanza(() => casos.herramientas.crearConCodigo({ nombre: 'Martillo', codigo: 'H1', cantidadTotal: 1 }, CTX), 'Ya existe un ítem con el código H1', 'conflicto');
  assert.equal(insertadas.length, 0);
});

test('assignments page rejects an unknown tool', () => {
  const { casos } = casosConFakes({ existe: false });
  const c = { pagina: 0, tamano: 50, q: null, orden: null, dir: null, filtros: {} };
  lanza(() => casos.herramientas.asignaciones(42, c), 'Herramienta no encontrada', 'no-encontrado');
});

test('assignments page forces herramientaId without mutating the query', () => {
  const { casos, consultas } = casosConFakes();
  const original = { pagina: 0, tamano: 50, q: null, orden: null, dir: null, filtros: { empleadoId: '7' } };
  casos.herramientas.asignaciones(42, original);
  assert.equal(consultas[0].filtros.herramientaId, '42');
  assert.equal(consultas[0].filtros.empleadoId, '7');
  assert.equal(/** @type {any} */ (original.filtros).herramientaId, undefined);
});
