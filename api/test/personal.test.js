// @ts-check
// Benefits calculator and cost simulator: port of the Java reference suites
// CalculadoraPrestacionesTest and SimuladorCostoAplicacionTest. Values are compared as
// BigDecimal-like text. C5: money is integer cents, so every Java peso value (scale 2) appears
// here x100 with scale 0: the same value to the cent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDominio } from '../src/nucleo/errores.js';
import { crearDecimal } from '../src/dependencias/decimal-decimaljs.js';
import { calcularPrestaciones, aplicaCalculo, simularCosto } from '../src/modulos/contratos/dominio.js';
import { crearCasosContratos } from '../src/modulos/contratos/casos-de-uso.js';
import { elegirParametroVigente } from '../src/modulos/catalogos-prestaciones/dominio.js';

const d = crearDecimal();

/** @typedef {import('../src/modulos/contratos/dominio.js').LineaCalculo} LineaCalculo */
/** @typedef {import('../src/modulos/contratos/dominio.js').LineaCalculada} LineaCalculada */

// ---------------------------------------------------------------------------------------------
// CalculadoraPrestacionesTest
// ---------------------------------------------------------------------------------------------

const params = () => ({
  anio: 2026,
  smlmv: '152000000',
  auxilioTransporte: '20000000',
  porcentajeSalud: '8.5',
  porcentajePension: '12',
  porcentajeArl: '0.522',
  porcentajeCaja: '4',
  porcentajeSena: '2',
  porcentajeIcbf: '3',
});

/** @param {string} nombre @param {string | null} [categoria] */
const tipo = (nombre, categoria = null) => ({ nombre, categoria });

/**
 * Seed-equivalent matrix line (aplica = obligatoria = true).
 * @param {string} nombre @param {string} codigo @param {string} tipoP @param {string} quienPaga
 * @param {string | null} porcentaje @param {string | null} valorBase
 * @returns {LineaCalculo}
 */
const linea = (nombre, codigo, tipoP, quienPaga, porcentaje, valorBase) => ({
  nombre, codigo, tipo: tipoP, quienPaga, porcentaje, valorBase, aplica: true, obligatoria: true, porcentajeOverride: null,
});

const lineasLaboral = () => [
  linea('Salud', 'SALUD', 'LABORAL', 'EMPLEADOR', null, null),
  linea('Pensión', 'PENSION', 'LABORAL', 'EMPLEADOR', null, null),
  linea('ARL', 'ARL', 'LABORAL', 'EMPLEADOR', null, null),
  linea('Caja de Compensación', 'CAJA_COMPENSACION', 'LABORAL', 'EMPLEADOR', null, null),
  linea('SENA', 'SENA', 'LABORAL', 'EMPLEADOR', null, null),
  linea('ICBF', 'ICBF', 'LABORAL', 'EMPLEADOR', null, null),
  linea('Dotación', 'DOTACION', 'LABORAL', 'EMPLEADOR', null, '9000000'),
  linea('Auxilio de Transporte', 'AUXILIO_TRANSPORTE', 'LABORAL', 'EMPLEADOR', null, null),
  linea('Prima de Servicios', 'PRIMA_SERVICIOS', 'LABORAL', 'EMPLEADOR', '8.33', null),
  linea('Cesantías', 'CESANTIAS', 'LABORAL', 'EMPLEADOR', '8.33', null),
  linea('Intereses sobre Cesantías', 'INTERESES_CESANTIAS', 'LABORAL', 'EMPLEADOR', '1', null),
  linea('Vacaciones', 'VACACIONES', 'LABORAL', 'EMPLEADOR', '4.17', null),
];

const lineasAprendizaje = () => [
  linea('Salud (Aprendizaje)', 'SALUD_APRENDIZAJE', 'APRENDIZAJE', 'EMPLEADOR', null, null),
  linea('ARL (Aprendizaje)', 'ARL_APRENDIZAJE', 'APRENDIZAJE', 'EMPLEADOR', null, null),
];

const lineasPrestacionServicios = () => [
  linea('Salud (P.S.)', 'SALUD_PS', 'PRESTACION_SERVICIOS', 'EMPLEADOR', null, null),
  linea('Pensión (P.S.)', 'PENSION_PS', 'PRESTACION_SERVICIOS', 'EMPLEADOR', null, null),
  linea('ARL (P.S.)', 'ARL_PS', 'PRESTACION_SERVICIOS', 'EMPLEADOR', null, null),
];

const laboral = () => ({ tipoContrato: tipo('LABORAL_FIJO', 'LABORAL'), lineas: lineasLaboral(), parametros: params() });
const aprendizaje = () => ({ tipoContrato: tipo('APRENDIZAJE', 'APRENDIZAJE'), lineas: lineasAprendizaje(), parametros: params() });
const prestacionServicios = () => ({
  tipoContrato: tipo('PRESTACION_SERVICIOS', 'PRESTACION_SERVICIOS'), lineas: lineasPrestacionServicios(), parametros: params(),
});

/** @param {LineaCalculada[]} lineas @param {string} concepto */
const buscar = (lineas, concepto) => {
  const l = lineas.find((x) => x.concepto === concepto);
  assert.ok(l, `missing line ${concepto}`);
  return l;
};

test('Calculadora: laboral genera el conjunto completo (12 líneas)', () => {
  const lineas = calcularPrestaciones(laboral(), '100000000', null, d);
  for (const c of ['Prima de Servicios', 'Cesantías', 'Intereses sobre Cesantías', 'Vacaciones', 'Dotación',
    'Auxilio de Transporte', 'Salud', 'Pensión', 'ARL', 'Caja de Compensación', 'ICBF', 'SENA']) {
    assert.ok(lineas.some((l) => l.concepto === c), c);
  }
  assert.equal(lineas.length, 12);
});

test('Calculadora: laboral, valores porcentuales', () => {
  const lineas = calcularPrestaciones(laboral(), '100000000', null, d);
  const salud = buscar(lineas, 'Salud');
  assert.equal(salud.tipo, 'LABORAL');
  assert.equal(salud.quienPaga, 'EMPLEADOR');
  assert.equal(salud.base, '100000000');
  assert.equal(salud.porcentaje, '8.5');
  assert.equal(salud.valorMensual, '8500000');
  assert.equal(salud.valorAnual, '102000000');
  const pension = buscar(lineas, 'Pensión');
  assert.equal(pension.porcentaje, '12');
  assert.equal(pension.valorMensual, '12000000');
  const arl = buscar(lineas, 'ARL');
  assert.equal(arl.porcentaje, '0.522');
  assert.equal(arl.valorMensual, '522000');
  assert.equal(buscar(lineas, 'Prima de Servicios').valorMensual, '8330000');
  assert.equal(buscar(lineas, 'Cesantías').valorMensual, '8330000');
  assert.equal(buscar(lineas, 'Intereses sobre Cesantías').valorMensual, '1000000');
  assert.equal(buscar(lineas, 'Vacaciones').valorMensual, '4170000');
});

test('Calculadora: laboral, valores fijos', () => {
  const lineas = calcularPrestaciones(laboral(), '100000000', null, d);
  const dotacion = buscar(lineas, 'Dotación');
  assert.equal(dotacion.porcentaje, null);
  assert.equal(dotacion.valorMensual, '9000000');
  assert.equal(dotacion.valorAnual, '108000000');
  assert.equal(buscar(lineas, 'Auxilio de Transporte').valorMensual, '20000000');
});

test('Calculadora: prestación de servicios no genera líneas calculadas', () => {
  assert.equal(aplicaCalculo(tipo('PRESTACION_SERVICIOS')), true);
  assert.deepEqual(calcularPrestaciones(prestacionServicios(), '200000000', null, d), []);
});

test('Calculadora: prestación de servicios mantiene aplicaCalculo = true', () => {
  assert.equal(aplicaCalculo(tipo('PRESTACION_SERVICIOS')), true);
});

test('Calculadora: aprendizaje fase lectiva solo salud', () => {
  const lineas = calcularPrestaciones(aprendizaje(), '50000000', 'LECTIVA', d);
  assert.equal(lineas.length, 1);
  const salud = lineas[0];
  assert.equal(salud.concepto, 'Salud (Aprendizaje)');
  assert.equal(salud.quienPaga, 'EMPLEADOR');
  assert.equal(salud.base, '50000000');
  assert.equal(salud.valorMensual, '4250000');
  assert.ok(lineas.every((l) => l.concepto !== 'ARL (Aprendizaje)'));
});

test('Calculadora: aprendizaje fase práctica incluye ARL', () => {
  const lineas = calcularPrestaciones(aprendizaje(), '50000000', 'PRACTICA', d);
  assert.equal(lineas.length, 2);
  const arl = buscar(lineas, 'ARL (Aprendizaje)');
  assert.equal(arl.quienPaga, 'EMPLEADOR');
  assert.equal(arl.base, '50000000');
  assert.equal(arl.valorMensual, '261000');
});

test('Calculadora: PRACTICAS_LABORALES sigue la regla de aprendizaje', () => {
  const lineas = calcularPrestaciones(
    { tipoContrato: tipo('PRACTICAS_LABORALES'), lineas: lineasAprendizaje(), parametros: params() }, '50000000', 'PRACTICA', d);
  assert.equal(lineas.length, 2);
});

test('Calculadora: la columna categoria gana sobre un nombre no legacy', () => {
  const lab = calcularPrestaciones(
    { tipoContrato: tipo('NUEVO_TIPO_CATALOGO', 'LABORAL'), lineas: lineasLaboral(), parametros: params() }, '100000000', null, d);
  assert.equal(lab.length, 12);
  assert.ok(lab.some((l) => l.concepto === 'Prima de Servicios'));
  const aprend = calcularPrestaciones(
    { tipoContrato: tipo('NUEVO_TIPO_CATALOGO', 'APRENDIZAJE'), lineas: lineasAprendizaje(), parametros: params() }, '50000000', 'PRACTICA', d);
  assert.equal(aprend.length, 2);
  assert.equal(aprend[0].concepto, 'Salud (Aprendizaje)');
});

test('Calculadora: categoria nula cae al nombre legacy y al renombrado', () => {
  const con = (/** @type {string} */ n, /** @type {LineaCalculo[]} */ l) => ({ tipoContrato: tipo(n), lineas: l, parametros: params() });
  assert.equal(calcularPrestaciones(con('LABORAL_FIJO', lineasLaboral()), '100000000', null, d).length, 12);
  assert.equal(calcularPrestaciones(con('TERMINO_FIJO', lineasLaboral()), '100000000', null, d).length, 12);
  assert.equal(aplicaCalculo(tipo('PRACTICAS_LABORALES')), true);
  assert.equal(calcularPrestaciones(con('PRACTICAS_LABORALES', lineasAprendizaje()), '50000000', 'PRACTICA', d).length, 2);
});

test('Calculadora: aplica = false descarta la línea', () => {
  const lineas = lineasLaboral();
  const salud = lineas.find((l) => l.codigo === 'SALUD');
  assert.ok(salud);
  salud.aplica = false;
  const r = calcularPrestaciones({ tipoContrato: tipo('LABORAL_FIJO', 'LABORAL'), lineas, parametros: params() }, '100000000', null, d);
  assert.equal(r.length, 11);
  assert.ok(r.every((l) => l.concepto !== 'Salud'));
});

test('Calculadora: el override gana sobre el parámetro y el porcentaje', () => {
  const lineas = lineasLaboral();
  const salud = lineas.find((l) => l.codigo === 'SALUD');
  const prima = lineas.find((l) => l.codigo === 'PRIMA_SERVICIOS');
  assert.ok(salud && prima);
  salud.porcentajeOverride = '10';
  prima.porcentajeOverride = '9';
  const r = calcularPrestaciones({ tipoContrato: tipo('LABORAL_FIJO', 'LABORAL'), lineas, parametros: params() }, '100000000', null, d);
  assert.equal(buscar(r, 'Salud').porcentaje, '10');
  assert.equal(buscar(r, 'Salud').valorMensual, '10000000');
  assert.equal(buscar(r, 'Prima de Servicios').porcentaje, '9');
  assert.equal(buscar(r, 'Prima de Servicios').valorMensual, '9000000');
});

test('Calculadora: contexto simulado laboral usa el override sobre el parámetro', () => {
  const salud = { ...linea('Salud', 'SALUD', 'LABORAL', 'EMPLEADOR', null, null), porcentajeOverride: '8.5' };
  const r = calcularPrestaciones({ tipoContrato: tipo('SIMULACION', 'LABORAL'), lineas: [salud], parametros: params() }, '100000000', null, d);
  assert.equal(r.length, 1);
  assert.equal(r[0].concepto, 'Salud');
  assert.equal(r[0].tipo, 'LABORAL');
  assert.equal(r[0].porcentaje, '8.5');
  assert.equal(r[0].valorMensual, '8500000');
});

test('Calculadora: contexto simulado redondea HALF_UP sobre el salario (100000300 x 8.5% = 8500025.5 -> 8500026)', () => {
  const salud = { ...linea('Salud', 'SALUD', 'LABORAL', 'EMPLEADOR', null, null), porcentajeOverride: '8.5' };
  const r = calcularPrestaciones({ tipoContrato: tipo('SIMULACION', 'LABORAL'), lineas: [salud], parametros: params() }, '100000300', null, d);
  assert.equal(r[0].valorMensual, '8500026');
});

test('Calculadora: sin tipo no calcula', () => {
  assert.deepEqual(calcularPrestaciones(null, '100000000', null, d), []);
  assert.equal(aplicaCalculo(null), false);
});

test('Calculadora: contexto con tipo nulo no calcula', () => {
  assert.deepEqual(calcularPrestaciones({ tipoContrato: null, lineas: lineasLaboral(), parametros: params() }, '100000000', null, d), []);
});

test('Calculadora: orden congelado por codigo (D8), no por orden de la matriz', () => {
  const r = calcularPrestaciones(laboral(), '100000000', null, d).map((l) => l.concepto);
  assert.deepEqual(r, [
    'Prima de Servicios', 'Cesantías', 'Intereses sobre Cesantías', 'Vacaciones', 'Dotación', 'Auxilio de Transporte',
    'Salud', 'Pensión', 'ARL', 'Caja de Compensación', 'ICBF', 'SENA',
  ]);
});

// ---------------------------------------------------------------------------------------------
// SimuladorCostoAplicacionTest
// ---------------------------------------------------------------------------------------------

const parametrosSimulador = () => ({
  id: 1, anio: 2026, smlmv: 152000000, auxilioTransporte: null, porcentajeSalud: 8.5, porcentajePension: 12,
  porcentajeArl: 0.522, porcentajeCaja: 4, porcentajeSena: 2, porcentajeIcbf: 3,
  umbralAuxilioTransporteSmmlv: null, exencionParafiscalesTrabajadores: null,
});

// Same snapshot policy as the Java service with the mocked persistence (no row for the year).
const conParametros = () => elegirParametroVigente(null, [parametrosSimulador()]);
const sinParametros = () => elegirParametroVigente(null, []);

/** @param {string} codigo @param {string} porcentaje */
const concepto = (codigo, porcentaje) => ({ codigo, porcentaje });

/** @param {string} salario @param {...{ codigo: string, porcentaje: string }} conceptos */
const solicitud = (salario, ...conceptos) => ({ salario, conceptos });

const seisConceptos = () => solicitud('200000000',
  concepto('SALUD', '8.5'), concepto('PENSION', '12'), concepto('ARL', '0.522'),
  concepto('CAJA_COMPENSACION', '4'), concepto('ICBF', '3'), concepto('SENA', '2'));

/**
 * @param {import('../src/modulos/contratos/dominio.js').ResultadoSimulacion} r
 * @param {number} i @param {string} codigo @param {string} nombre @param {string} porcentaje @param {string} valor
 */
const assertLinea = (r, i, codigo, nombre, porcentaje, valor) => {
  const l = r.conceptos[i];
  assert.equal(l.codigo, codigo);
  assert.equal(l.concepto, nombre);
  assert.equal(l.porcentaje, porcentaje);
  assert.equal(l.valorMensual, valor);
  assert.equal(l.quienPaga, 'EMPLEADOR');
};

/** @param {() => unknown} fn @param {string} mensaje */
const lanza = (fn, mensaje) =>
  assert.throws(fn, (e) => e instanceof ErrorDominio && e.tipo === 'invalido' && e.mensaje.includes(mensaje));

test('Simulador: calcula las seis líneas en el orden del motor', () => {
  const r = simularCosto(seisConceptos(), conParametros, d);
  assert.equal(r.salario, '200000000');
  assert.equal(r.conceptos.length, 6);
  assertLinea(r, 0, 'SALUD', 'Salud', '8.5', '17000000');
  assertLinea(r, 1, 'PENSION', 'Pensión', '12', '24000000');
  assertLinea(r, 2, 'ARL', 'ARL', '0.522', '1044000');
  assertLinea(r, 3, 'CAJA_COMPENSACION', 'Caja de Compensación', '4', '8000000');
  assertLinea(r, 4, 'ICBF', 'ICBF', '3', '6000000');
  assertLinea(r, 5, 'SENA', 'SENA', '2', '4000000');
  assert.equal(r.totalEmpleador, '260044000');
});

test('Simulador: usa el porcentaje del solicitante en lugar del parámetro', () => {
  const r = simularCosto(solicitud('200000000',
    concepto('SALUD', '10'), concepto('PENSION', '12'), concepto('ARL', '0.522'),
    concepto('CAJA_COMPENSACION', '4'), concepto('ICBF', '3'), concepto('SENA', '2')), conParametros, d);
  assertLinea(r, 0, 'SALUD', 'Salud', '10', '20000000');
  assert.equal(r.totalEmpleador, '263044000');
});

test('Simulador: salario nulo es inválido', () => {
  lanza(() => simularCosto({ conceptos: [concepto('SALUD', '8.5')] }, conParametros, d), 'El salario debe ser mayor que cero');
});

test('Simulador: salario cero es inválido', () => {
  lanza(() => simularCosto(solicitud('0', concepto('SALUD', '8.5')), conParametros, d), 'El salario debe ser mayor que cero');
});

test('Simulador: sin conceptos es inválido', () => {
  lanza(() => simularCosto({ salario: '2000000', conceptos: null }, conParametros, d), 'Debe incluir al menos un concepto');
  lanza(() => simularCosto(solicitud('2000000'), conParametros, d), 'Debe incluir al menos un concepto');
});

test('Simulador: código no permitido es inválido', () => {
  lanza(() => simularCosto(solicitud('2000000', concepto('BONIFICACION', '8.5')), conParametros, d),
    'Código de concepto no permitido: BONIFICACION');
});

test('Simulador: código duplicado es inválido', () => {
  lanza(() => simularCosto(solicitud('2000000', concepto('SALUD', '8.5'), concepto('SALUD', '10')), conParametros, d),
    'El código de concepto está duplicado: SALUD');
});

test('Simulador: porcentaje fuera de rango es inválido', () => {
  lanza(() => simularCosto(solicitud('2000000', concepto('SALUD', '0')), conParametros, d),
    'El porcentaje del concepto SALUD debe estar entre 0 y 100');
  lanza(() => simularCosto(solicitud('2000000', concepto('SALUD', '101')), conParametros, d),
    'El porcentaje del concepto SALUD debe estar entre 0 y 100');
});

test('Simulador: sin parámetros legales es inválido', () => {
  lanza(() => simularCosto(seisConceptos(), sinParametros, d), 'No hay parámetros legales configurados para calcular prestaciones');
});

test('Simulador (caso de uso): JSON numérico, sin persistencia ni SSE', () => {
  /** @type {string[]} */
  const publicados = [];
  const casos = crearCasosContratos({
    repo: /** @type {any} */ ({}),
    empleados: { existe: () => true },
    catalogos: { tipoPorId: () => null, lineasMatriz: () => [], parametroVigente: conParametros },
    decimal: d,
    reloj: { ahoraIso: () => '2026-11-01T00:00:00.000Z', hoyLocal: () => '2026-11-01' },
    firmador: { firmar: (u) => u ?? null, normalizar: (u) => u ?? null },
    transaccion: (fn) => fn(),
    auditor: { registrar: () => { throw new Error('the simulator must not audit'); } },
    notificador: { publicar: (r) => { publicados.push(r); } },
  });
  const r = casos.simulador.calcular({
    salario: 200000000,
    conceptos: [{ codigo: 'SALUD', porcentaje: 8.5 }, { codigo: 'ARL', porcentaje: 0.522 }],
  });
  assert.deepEqual(r, {
    salario: 200000000,
    conceptos: [
      { codigo: 'SALUD', concepto: 'Salud', porcentaje: 8.5, valorMensual: 17000000, quienPaga: 'EMPLEADOR' },
      { codigo: 'ARL', concepto: 'ARL', porcentaje: 0.522, valorMensual: 1044000, quienPaga: 'EMPLEADOR' },
    ],
    totalEmpleador: 218044000,
  });
  assert.deepEqual(publicados, []);
});

// ---------------------------------------------------------------------------------------------
// Decimal port: Java HALF_UP with fixed scale
// ---------------------------------------------------------------------------------------------

test('Decimal: escalarMitadArriba y dividirMitadArriba replican BigDecimal HALF_UP', () => {
  assert.equal(d.escalarMitadArriba('0.125', 2), '0.13'); // HALF_EVEN would give 0.12
  assert.equal(d.escalarMitadArriba('-0.125', 2), '-0.13');
  assert.equal(d.escalarMitadArriba('1000000', 2), '1000000.00');
  assert.equal(d.escalarMitadArriba('1e21', 2), '1000000000000000000000.00');
  assert.equal(d.dividirMitadArriba('1', '8', 2), '0.13');
  assert.equal(d.dividirMitadArriba('8500025.5', '100', 2), '85000.26');
  assert.equal(d.dividirMitadArriba('2', '3', 2), '0.67');
  assert.equal(d.dividirMitadArriba('1', '3', 2), '0.33');
});
