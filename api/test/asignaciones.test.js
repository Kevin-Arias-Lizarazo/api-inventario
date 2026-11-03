// @ts-check
// Ports of Java AsignacionMaterialAplicacionTest and LoteEscaneoProcesadorTest over the use
// cases with fake ports, plus the pure rules of the assignments domain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDominio, noEncontrado } from '../src/nucleo/errores.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import { crearCasosAsignaciones } from '../src/modulos/asignaciones/casos-de-uso.js';
import { derivarCantidad, planFifo, sumaAbiertas, validarBloque, validarCreacionExpress } from '../src/modulos/asignaciones/dominio.js';

/** @typedef {import('../src/modulos/asignaciones/dominio.js').AsignacionHerramienta} AsignacionHerramienta */
/** @typedef {import('../src/modulos/asignaciones/dominio.js').AsignacionMaterial} AsignacionMaterial */
/** @typedef {import('../src/modulos/asignaciones/dominio.js').AsignacionConsumible} AsignacionConsumible */

/** @type {import('../src/nucleo/puertos.js').ContextoAuditoria} */
const CTX = { actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 }, origen: { ip: null, requestId: null, ruta: null } };

/**
 * @param {() => unknown} fn
 * @param {string} mensaje
 * @param {string} [tipo]
 */
const lanza = (fn, mensaje, tipo = 'invalido') =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.mensaje === mensaje && e.tipo === tipo);

// ---- Fixtures (same as the Java tests) ----

const empleado = { id: 7, codigo: 'E7', nombre: 'Ana', documento: null, cargo: null, telefono: null, correo: null, direccion: null, fechaIngreso: null, hojaVida: null, fotoUrl: null };
const proyecto = { id: 3, codigo: 'P3', nombre: 'Obra', cliente: null, ubicacion: null, descripcion: null, fechaInicio: null, fechaFin: null, estado: 'ACTIVO' };
const herramienta = { id: 42, codigo: 'H42', nombre: 'Pinza', marca: null, descripcion: null, fotoUrl: null, cantidadTotal: 5, cantidadDanada: 0, cantidadPerdida: 0, ultimoCosto: null, stockMinimo: null };
const consumible = { id: 9, codigo: 'C9', nombre: 'Pintura', marca: null, unidad: null, stock: 10, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null };

/** @param {number} id @param {number} stock */
const material = (id, stock) => ({ id, nombre: `Material ${id}`, marca: null, unidad: null, stock, ultimoCosto: null, stockMinimo: null, descripcion: null, fotoUrl: null });

/**
 * In-memory assignment table with auto ids starting at `desde`.
 * @template T
 * @param {number} desde
 */
const tabla = (desde) => {
  /** @type {Map<number, any>} */
  const filas = new Map();
  let siguiente = desde;
  /** @type {number[]} */
  const anuladas = [];
  return {
    filas,
    anuladas,
    todos: () => [...filas.values()],
    paginar: () => ({ contenido: [...filas.values()], pagina: 0, tamano: 50, total: filas.size, totalPaginas: 1 }),
    porId: (/** @type {number} */ id) => filas.get(id) ?? null,
    insertar: (/** @type {any} */ d) => {
      const f = { id: siguiente++, ...d };
      filas.set(f.id, f);
      return f;
    },
    actualizar: (/** @type {number} */ id, /** @type {any} */ d) => {
      const f = { ...filas.get(id), ...d, id };
      filas.set(id, f);
      return f;
    },
    anular: (/** @type {number} */ id) => {
      anuladas.push(id);
      filas.delete(id);
    },
  };
};

/**
 * Builds the use cases with fake ports. Every stock call is recorded.
 * @param {{
 *   materiales?: Record<number, ReturnType<typeof material>>,
 *   contratado?: boolean,
 *   activas?: number,
 *   abiertas?: Partial<AsignacionHerramienta>[],
 *   herramientas?: Record<string, typeof herramienta>,
 *   consumibles?: Record<string, typeof consumible>,
 *   movimientos?: number[],
 *   actualizarFalla?: boolean,
 *   anularFalla?: boolean,
 * }} [o]
 */
const montar = (o = {}) => {
  const herramientas = o.herramientas ?? { H42: herramienta };
  const consumibles = o.consumibles ?? { C9: consumible };
  const materiales = o.materiales ?? {};
  const ids = [...(o.movimientos ?? [55, 66])];
  const llamadas = {
    /** @type {{ tipo: string, productoId: number, d: any }[]} */ registrar: [],
    /** @type {{ tipo: string, id: number, d: any }[]} */ actualizar: [],
    /** @type {{ tipo: string, id: number }[]} */ anular: [],
    /** @type {{ tipo: string, productoId: number, etiqueta: string }[]} */ anularEtiqueta: [],
    /** @type {string[]} */ publicados: [],
  };

  const asigH = tabla(1);
  for (const a of o.abiertas ?? []) {
    asigH.filas.set(/** @type {number} */ (a.id), { lugar: '', fecha: null, devuelta: false, fechaDevolucion: null, empleadoId: 7, herramientaId: 42, empleado, herramienta, ...a });
  }
  const asigM = tabla(7);
  const asigC = tabla(1);

  const casos = crearCasosAsignaciones({
    repo: {
      herramientas: {
        ...asigH,
        activas: () => o.activas ?? 0,
        activasMasAntiguas: () => [...asigH.filas.values()].filter((a) => a.devuelta === false).sort((a, b) => a.id - b.id),
      },
      materiales: asigM,
      consumibles: asigC,
      catalogos: {
        empleado: (id) => (id === 7 ? empleado : null),
        empleadoPorCodigo: (c) => (c === 'E7' ? empleado : null),
        proyecto: (id) => (id === 9 || id === 3 ? proyecto : null),
        proyectoPorCodigo: (c) => (c === 'P3' ? proyecto : null),
        herramienta: (id) => Object.values(herramientas).find((h) => h.id === id) ?? null,
        herramientaPorCodigo: (c) => herramientas[c] ?? null,
        material: (id) => materiales[id] ?? null,
        consumible: (id) => Object.values(consumibles).find((c) => c.id === id) ?? null,
        consumiblePorCodigo: (c) => consumibles[c] ?? null,
      },
    },
    contratos: { empleadoContratado: () => o.contratado ?? true },
    stock: {
      registrarMovimientoEnTx: (tipo, productoId, d) => {
        llamadas.registrar.push({ tipo, productoId, d });
        return { id: /** @type {number} */ (ids.shift()) };
      },
      actualizarMovimientoEnTx: (tipo, id, d) => {
        llamadas.actualizar.push({ tipo, id, d });
        if (o.actualizarFalla) throw noEncontrado('Movimiento no encontrado');
        return { id };
      },
      anularMovimientoEnTx: (tipo, id) => {
        llamadas.anular.push({ tipo, id });
        if (o.anularFalla) throw noEncontrado('Movimiento no encontrado');
      },
      anularConEtiquetaEnTx: (tipo, productoId, etiqueta) => {
        llamadas.anularEtiqueta.push({ tipo, productoId, etiqueta });
        return 1;
      },
    },
    inventario: {
      registrarMovimiento: () => undefined,
      crearHerramientaConCodigo: (cmd) => ({ id: 100, codigo: cmd.codigo }),
      crearConsumibleConCodigo: (cmd) => ({ id: 101, codigo: cmd.codigo }),
    },
    // Average cost snapshot: 1234 cents for material 1, unknown for everything else.
    costos: { costoPromedioCentavos: (tipo, id) => (tipo === 'MATERIAL' && id === 1 ? 1234 : null) },
    decimal: crearDecimal(),
    reloj: { ahoraIso: () => '2026-10-31T00:00:00.000Z', hoyLocal: () => '2026-10-31' },
    firmador: { firmar: (u) => u ?? null, normalizar: (u) => u ?? null },
    transaccion: (fn) => fn(),
    auditor: { registrar: () => {} },
    notificador: { publicar: (r) => { llamadas.publicados.push(r); } },
  });
  return { casos, llamadas, asigH, asigM, asigC };
};

/**
 * Java asignacion(materialId, proyectoId, cantidad) of the test.
 * @param {number | null} materialId
 * @param {number | null} proyectoId
 * @param {number | null} cantidad
 */
const cmdMaterial = (materialId, proyectoId, cantidad) => ({ productoId: materialId, proyectoId, cantidad, fecha: '2026-09-06', observacion: null });

/**
 * Stored assignment 7 linked (or not) to a movement.
 * @param {ReturnType<typeof tabla>} t
 * @param {number} materialId
 * @param {number} cantidad
 * @param {number | null} movimientoId
 */
const sembrarMaterial = (t, materialId, cantidad, movimientoId) => {
  t.filas.set(7, { id: 7, cantidad, fecha: null, observacion: null, movimientoId, materialId, proyectoId: 9, material: material(materialId, 0), proyecto });
};

// ==== AsignacionMaterialAplicacionTest ====

test('material crear: EGRESO "Asignación #id" and stores movimientoId', () => {
  const { casos, llamadas } = montar({ materiales: { 1: material(1, 10) } });
  const creada = casos.materiales.crear(cmdMaterial(1, 9, 3), CTX);
  assert.equal(creada.id, 7);
  assert.equal(creada.movimientoId, 55);
  assert.equal(llamadas.registrar.length, 1);
  const { tipo, productoId, d } = llamadas.registrar[0];
  assert.deepEqual([tipo, productoId, d.tipo, d.cantidad, d.observacion], ['MATERIAL', 1, 'EGRESO', 3, 'Asignación #7']);
  // Java: the assignment publishes asignaciones-materiales; materiales/movimientos-materiales came from the movement use case.
  assert.deepEqual(llamadas.publicados, ['asignaciones-materiales', 'materiales', 'movimientos-materiales']);
});

test('material: the average cost snapshot is taken on create, kept on edit, retaken when the material changes', () => {
  const { casos, asigM } = montar({ materiales: { 1: material(1, 10), 2: material(2, 10) } });
  const creada = casos.materiales.crear(cmdMaterial(1, 9, 3), CTX);
  assert.equal(asigM.filas.get(creada.id).costoUnitarioCentavos, 1234);
  casos.materiales.actualizar(creada.id, cmdMaterial(1, 9, 4), CTX);
  assert.equal(asigM.filas.get(creada.id).costoUnitarioCentavos, 1234);
  casos.materiales.actualizar(creada.id, cmdMaterial(2, 9, 4), CTX);
  assert.equal(asigM.filas.get(creada.id).costoUnitarioCentavos, null);
});

test('material crear rejects null or zero quantity without touching stock', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 10) } });
  lanza(() => casos.materiales.crear(cmdMaterial(1, 9, null), CTX), 'La cantidad debe ser mayor a cero');
  lanza(() => casos.materiales.crear(cmdMaterial(1, 9, 0), CTX), 'La cantidad debe ser mayor a cero');
  assert.equal(llamadas.registrar.length, 0);
  assert.equal(asigM.filas.size, 0);
});

test('material crear rejects insufficient stock without persisting', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 2) } });
  lanza(() => casos.materiales.crear(cmdMaterial(1, 9, 5), CTX), 'Stock insuficiente para realizar el egreso');
  assert.equal(llamadas.registrar.length, 0);
  assert.equal(asigM.filas.size, 0);
});

test('material crear: missing project, missing material, unknown material', () => {
  const { casos } = montar({ materiales: { 1: material(1, 10) } });
  lanza(() => casos.materiales.crear(cmdMaterial(1, null, 3), CTX), 'Debe seleccionar un proyecto');
  lanza(() => casos.materiales.crear(cmdMaterial(null, 9, 3), CTX), 'Debe seleccionar un material');
  lanza(() => casos.materiales.crear(cmdMaterial(999, 9, 3), CTX), 'Material no encontrado');
});

test('material actualizar, same material: edits the linked movement', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 7) } });
  sembrarMaterial(asigM, 1, 3, 55);
  const guardada = casos.materiales.actualizar(7, cmdMaterial(1, 9, 5), CTX);
  assert.equal(guardada.cantidad, 5);
  assert.equal(guardada.movimientoId, 55);
  assert.equal(llamadas.actualizar.length, 1);
  assert.deepEqual([llamadas.actualizar[0].id, llamadas.actualizar[0].d.tipo, llamadas.actualizar[0].d.cantidad, llamadas.actualizar[0].d.observacion], [55, 'EGRESO', 5, 'Asignación #7']);
  assert.equal(llamadas.registrar.length, 0);
  assert.ok(llamadas.publicados.includes('asignaciones-materiales'));
});

test('material actualizar, same material without movement: registers a full EGRESO', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 7) } });
  sembrarMaterial(asigM, 1, 3, null);
  const guardada = casos.materiales.actualizar(7, cmdMaterial(1, 9, 5), CTX);
  assert.equal(guardada.movimientoId, 55);
  assert.equal(llamadas.registrar.length, 1);
});

test('material actualizar, lost movement: self-repairs with a full EGRESO', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 7) }, movimientos: [66], actualizarFalla: true });
  sembrarMaterial(asigM, 1, 3, 55);
  const guardada = casos.materiales.actualizar(7, cmdMaterial(1, 9, 5), CTX);
  assert.equal(guardada.movimientoId, 66);
  assert.equal(llamadas.registrar.length, 1);
});

test('material actualizar, swap: new EGRESO first, then the old one is voided', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 0), 2: material(2, 10) }, movimientos: [66] });
  sembrarMaterial(asigM, 1, 3, 55);
  const guardada = casos.materiales.actualizar(7, cmdMaterial(2, 9, 4), CTX);
  assert.deepEqual([llamadas.registrar[0].productoId, llamadas.registrar[0].d.observacion], [2, 'Asignación #7']);
  assert.deepEqual(llamadas.anular, [{ tipo: 'MATERIAL', id: 55 }]);
  assert.equal(guardada.movimientoId, 66);
});

test('material actualizar, swap with the old movement lost: only registers', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 0), 2: material(2, 10) }, movimientos: [66], anularFalla: true });
  sembrarMaterial(asigM, 1, 3, 55);
  const guardada = casos.materiales.actualizar(7, cmdMaterial(2, 9, 4), CTX);
  assert.equal(guardada.movimientoId, 66);
  assert.equal(llamadas.anular.length, 1);
  assert.equal(llamadas.registrar.length, 1);
});

test('material anular (C4): voids the movement once and the assignment', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 0) } });
  sembrarMaterial(asigM, 1, 3, 55);
  casos.materiales.anular(7, CTX);
  assert.deepEqual(llamadas.anular, [{ tipo: 'MATERIAL', id: 55 }]);
  assert.deepEqual(asigM.anuladas, [7]);
  assert.equal(llamadas.registrar.length, 0);
  assert.ok(llamadas.publicados.includes('asignaciones-materiales'));
});

test('material anular without movement: no stock change', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 0) } });
  sembrarMaterial(asigM, 1, 3, null);
  casos.materiales.anular(7, CTX);
  assert.equal(llamadas.anular.length, 0);
  assert.deepEqual(asigM.anuladas, [7]);
});

test('material anular with the movement lost: proceeds without double restore', () => {
  const { casos, llamadas, asigM } = montar({ materiales: { 1: material(1, 0) }, anularFalla: true });
  sembrarMaterial(asigM, 1, 3, 55);
  casos.materiales.anular(7, CTX);
  assert.equal(llamadas.anular.length, 1);
  assert.deepEqual(asigM.anuladas, [7]);
});

test('material anular of an unknown assignment is a 404', () => {
  const { casos } = montar();
  lanza(() => casos.materiales.anular(99, CTX), 'Asignación no encontrada', 'no-encontrado');
});

// ==== LoteEscaneoProcesadorTest ====

/**
 * @param {'ASIGNACION' | 'DEVOLUCION'} tipo
 * @param {string} destino
 * @param {...{ codigo: string, cantidad: string | number, asignaciones?: { id: number, cantidad: string | number }[] }} items
 */
const lote = (tipo, destino, ...items) => ({
  tipo, destinoCodigo: destino, items: items.map((i) => ({ codigo: i.codigo, cantidad: i.cantidad, asignaciones: i.asignaciones ?? null })),
});

test('lote ASIGNACION: duplicates merge into one assignment (2+1=3)', () => {
  const { casos, llamadas, asigH } = montar();
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'H42', cantidad: '2' }, { codigo: 'H42', cantidad: '1' })], CTX);
  assert.equal(r.ok, true);
  assert.equal(r.registrosCreados, 1);
  assert.equal(r.mensaje, 'Lote procesado correctamente (1 registro(s))');
  assert.deepEqual([...asigH.filas.values()].map((a) => a.cantidad), [3]);
  assert.ok(llamadas.publicados.includes('asignaciones-herramientas'));
});

test('lote ASIGNACION to a project: consumable assignment + EGRESO', () => {
  const { casos, llamadas, asigC } = montar();
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'P3', { codigo: 'C9', cantidad: '4' })], CTX);
  assert.equal(r.ok, true);
  assert.equal(r.registrosCreados, 1);
  assert.equal(asigC.filas.size, 1);
  assert.deepEqual([llamadas.registrar[0].tipo, llamadas.registrar[0].d.tipo, llamadas.registrar[0].d.cantidad], ['CONSUMIBLE', 'EGRESO', 4]);
  assert.ok(llamadas.publicados.includes('asignaciones-consumibles'));
});

test('lote: crossed item type is rejected before the existence check', () => {
  const { casos } = montar();
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'C9', cantidad: '1' })], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.registrosCreados, 0);
  assert.equal(r.mensaje, 'Lote rechazado');
  assert.equal(r.errores[0].motivo, 'TIPO_CRUZADO');
});

test('lote: employee without an active contract', () => {
  const { casos } = montar({ contratado: false });
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'H42', cantidad: '1' })], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, 'CONTRATO_INACTIVO');
});

test('lote: no available units', () => {
  const { casos } = montar({ activas: 5 });
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'H42', cantidad: '1' })], CTX);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores[0], { codigo: 'H42', motivo: 'SIN_DISPONIBILIDAD', mensaje: 'No hay unidades disponibles de Pinza' });
});

test('lote: an unregistered item blocks the whole lot as pending', () => {
  const { casos, asigH } = montar();
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'H999', cantidad: '1' }, { codigo: 'H42', cantidad: '1' })], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.registrosCreados, 0);
  assert.equal(r.mensaje, 'Lote pendiente de acomodar (1 ítem(s) no registrado(s))');
  assert.deepEqual(r.pendientes[0], { codigo: 'H999', motivo: 'ITEM_NO_REGISTRADO', mensaje: 'Ítem no registrado: H999' });
  assert.equal(asigH.filas.size, 0);
});

test('lote: unregistered destination', () => {
  const { casos } = montar();
  const [r] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E999', { codigo: 'H42', cantidad: '1' })], CTX);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores[0], { codigo: 'E999', motivo: 'DESTINO_NO_REGISTRADO', mensaje: 'Destino no encontrado: E999' });
});

test('lote: empty lot is rejected; no lots at all is a 400', () => {
  const { casos } = montar();
  const [r] = casos.escaneos.procesarLotes([{ tipo: 'ASIGNACION', destinoCodigo: 'E7', items: [] }], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.mensaje, 'El lote no tiene ítems');
  lanza(() => casos.escaneos.procesarLotes([], CTX), 'No hay lotes para procesar');
});

test('lote DEVOLUCION FIFO: returning 2 closes the oldest row only', () => {
  const { casos, asigH } = montar({ abiertas: [{ id: 1, cantidad: 2 }, { id: 2, cantidad: 1 }] });
  const [r] = casos.escaneos.procesarLotes([lote('DEVOLUCION', 'E7', { codigo: 'H42', cantidad: '2' })], CTX);
  assert.equal(r.ok, true);
  assert.equal(r.registrosCreados, 1);
  assert.deepEqual([asigH.filas.get(1).cantidad, asigH.filas.get(1).devuelta, asigH.filas.get(1).fechaDevolucion], [0, true, '2026-10-31']);
  assert.deepEqual([asigH.filas.get(2).cantidad, asigH.filas.get(2).devuelta], [1, false]);
});

test('lote DEVOLUCION: more than assigned is rejected', () => {
  const { casos } = montar({ abiertas: [] });
  const [r] = casos.escaneos.procesarLotes([lote('DEVOLUCION', 'E7', { codigo: 'H42', cantidad: '5' })], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, 'EXCESO_DEVOLUCION');
});

test('lote DEVOLUCION: explicit distribution must add up to the scanned quantity', () => {
  const { casos, asigH } = montar({ abiertas: [{ id: 1, cantidad: 2 }] });
  const [r] = casos.escaneos.procesarLotes([lote('DEVOLUCION', 'E7', { codigo: 'H42', cantidad: '3', asignaciones: [{ id: 1, cantidad: '2' }] })], CTX);
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, 'ASIGNACION_REMAP_INVALIDA');
  assert.equal(asigH.filas.get(1).cantidad, 2);
  const [ok] = casos.escaneos.procesarLotes([lote('DEVOLUCION', 'E7', { codigo: 'H42', cantidad: '2', asignaciones: [{ id: 1, cantidad: '2' }] })], CTX);
  assert.equal(ok.ok, true);
  assert.deepEqual([asigH.filas.get(1).cantidad, asigH.filas.get(1).devuelta], [0, true]);
});

test('lote: consumables accept one decimal, tools must be integers', () => {
  const { casos } = montar();
  const [c] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'P3', { codigo: 'C9', cantidad: '1.25' })], CTX);
  assert.deepEqual(c.errores[0], { codigo: 'C9', motivo: 'CANTIDAD_INVALIDA', mensaje: 'La cantidad admite máximo un decimal' });
  const [h] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'E7', { codigo: 'H42', cantidad: '1.5' })], CTX);
  assert.equal(h.errores[0].mensaje, 'La cantidad de herramientas debe ser un entero');
  const [ok] = casos.escaneos.procesarLotes([lote('ASIGNACION', 'P3', { codigo: 'C9', cantidad: 1.5 })], CTX);
  assert.equal(ok.ok, true);
});

// ==== Simple blocks and pure rules ====

test('blocks: each block is independent; failures become per-block results', () => {
  const { casos } = montar();
  const r = casos.escaneos.procesarBloques([
    { operacion: 'AH', destinoCodigo: 'E7', items: [{ codigo: 'H42', cantidad: 2 }] },
    { operacion: 'AH', destinoCodigo: 'E999', items: [{ codigo: 'H42', cantidad: 1 }] },
    { operacion: 'AC', destinoCodigo: 'E7', items: [{ codigo: 'C9', cantidad: 1 }] },
  ], CTX);
  assert.deepEqual(r.map((x) => [x.ok, x.registrosCreados, x.mensaje]), [
    [true, 2, 'Procesado correctamente (2 registro(s))'],
    [false, 0, 'Empleado no encontrado'],
    [false, 0, 'Código inválido: "E7"'],
  ]);
  lanza(() => casos.escaneos.procesarBloques([], CTX), 'No hay bloques para procesar');
});

test('validarBloque keeps the Java order and messages', () => {
  lanza(() => validarBloque({ operacion: 'XX', destinoCodigo: 'E1', items: [] }), 'Código de operación inválido');
  lanza(() => validarBloque({ operacion: 'AH', destinoCodigo: 'E1', items: [] }), 'El bloque no tiene ítems');
  lanza(() => validarBloque({ operacion: 'AH', destinoCodigo: ' ', items: [{ codigo: 'H1', cantidad: 1 }] }), 'Falta el código de destino');
  lanza(() => validarBloque({ operacion: 'AH', destinoCodigo: 'E1', items: [{ codigo: 'H1', cantidad: 0 }] }), 'Ítem con código o cantidad inválida');
  lanza(() => validarBloque({ operacion: 'AC', destinoCodigo: 'P1', items: [{ codigo: 'H1', cantidad: 1 }] }), 'Código inválido: "H1"');
  assert.equal(validarBloque({ operacion: 'DH', destinoCodigo: 'E1', items: [{ codigo: 'H1', cantidad: 1 }] }), 'DH');
});

test('derivarCantidad, FIFO plan and open sum', () => {
  assert.equal(derivarCantidad(null, true), -1);
  assert.equal(derivarCantidad(0, false), 1);
  assert.equal(derivarCantidad(-1, false), -1);
  assert.equal(sumaAbiertas([{ id: 1, cantidad: 2 }, { id: 2, cantidad: null }, { id: 3, cantidad: 1 }]), 3);
  assert.deepEqual(planFifo([{ id: 1, cantidad: 2 }, { id: 2, cantidad: 0 }, { id: 3, cantidad: 2 }], 3), [
    { id: 1, cantidad: 0, cerrada: true },
    { id: 3, cantidad: 1, cerrada: false },
  ]);
});

test('express creation validation (Java order and messages)', () => {
  const base = { tipo: /** @type {const} */ ('HERRAMIENTA'), codigo: 'H5', nombre: 'Llave', marca: 'Stanley', unidad: null, cantidadTotal: 1 };
  lanza(() => validarCreacionExpress({ ...base, tipo: null }), 'El tipo es obligatorio');
  lanza(() => validarCreacionExpress({ ...base, codigo: 'X1' }), 'Formato de código inválido: X1');
  lanza(() => validarCreacionExpress({ ...base, marca: ' ' }), 'La marca es obligatoria');
  lanza(() => validarCreacionExpress({ ...base, codigo: 'C5' }), 'Código de herramienta inválido: debe empezar con H');
  lanza(() => validarCreacionExpress({ ...base, cantidadTotal: 0 }), 'La cantidad total debe ser mayor a cero');
  lanza(() => validarCreacionExpress({ ...base, tipo: 'CONSUMIBLE', codigo: 'C5' }), 'La unidad es obligatoria');
});
