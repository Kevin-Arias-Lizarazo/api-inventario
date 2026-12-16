// @ts-check
// A.7 verification (ROADMAP Fase A.7), over HTTP:
// (a) GET /api/parametros-legales and /:id answer the documented shape (ParametroSalida).
// (b) GET /api/contratos, /:id and /:id/prestaciones answer the documented shape
//     (ContratoSalida, PrestacionesContratoSalida).
// (c) SNAPSHOT INVARIANCE criterion: editing a legal parameter leaves the stored snapshot
//     untouched, and a new calculation takes the new parameter.
// Plus the access rules A.7 states: ADMIN edits catalogs and parameters, LECTOR only reads
// (except the cost simulator), USUARIO and SUPERVISOR manage contracts.
// The stored-vs-recomputed split verified here lives in src/modulos/contratos/casos-de-uso.js
// (reemplazarSnapshot only runs on create, edit and calcular-prestaciones; the calculator reads
// catalogs.parametroVigente on every calculation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iniciarApiA7, TOKEN_A7 } from './apoyo.js';

/** ParametroSalida (src/modulos/catalogos-prestaciones/esquemas.js). */
const PARAMETRO_CLAVES = [
  'anio', 'auxilioTransporte', 'exencionParafiscalesTrabajadores', 'id', 'porcentajeArl', 'porcentajeCaja',
  'porcentajeIcbf', 'porcentajePension', 'porcentajeSalud', 'porcentajeSena', 'smlmv', 'umbralAuxilioTransporteSmmlv',
];
/** ContratoSalida (src/modulos/contratos/esquemas.js). */
const CONTRATO_CLAVES = [
  'empleado', 'estado', 'faseAprendizaje', 'fechaFin', 'fechaInicio', 'id', 'remuneracionMensual', 'tipoContrato',
];
const EMPLEADO_CLAVES = [
  'cargo', 'codigo', 'contratado', 'correo', 'direccion', 'documento', 'fechaIngreso', 'fotoUrl', 'hojaVida', 'id',
  'nombre', 'telefono',
];
const TIPO_CONTRATO_CLAVES = ['activo', 'categoria', 'codigo', 'descripcion', 'id', 'nombre'];
const CALCULADA_CLAVES = [
  'base', 'concepto', 'contratoId', 'fechaCalculo', 'id', 'obligatoria', 'porcentaje', 'quienPaga', 'tipo',
  'valorAnual', 'valorMensual',
];
const EXTRA_CLAVES = [
  'concepto', 'contratoId', 'fecha', 'id', 'observacion', 'tipo', 'valor', 'vigenciaDesde', 'vigenciaHasta',
];

/** @param {unknown} valor @returns {string[]} */
const claves = (valor) => Object.keys(/** @type {Record<string, unknown>} */ (valor)).sort();

/** @param {unknown} valor @param {string[]} esperadas @param {string} mensaje */
const assertClaves = (valor, esperadas, mensaje) => {
  assert.deepEqual(claves(valor), [...esperadas].sort(), mensaje);
};

/** @param {any} contrato @param {string} mensaje */
const assertContrato = (contrato, mensaje) => {
  assertClaves(contrato, CONTRATO_CLAVES, `${mensaje}: claves del contrato`);
  assert.ok(Number.isInteger(contrato.id), `${mensaje}: id entero`);
  if (contrato.empleado != null) assertClaves(contrato.empleado, EMPLEADO_CLAVES, `${mensaje}: claves del empleado`);
  if (contrato.tipoContrato != null) {
    assertClaves(contrato.tipoContrato, TIPO_CONTRATO_CLAVES, `${mensaje}: claves del tipo de contrato`);
  }
};

/** @param {any} linea @param {string} mensaje */
const assertCalculada = (linea, mensaje) => {
  assertClaves(linea, CALCULADA_CLAVES, `${mensaje}: claves de la línea calculada`);
  assert.match(linea.fechaCalculo, /^\d{4}-\d{2}-\d{2}$/, `${mensaje}: fechaCalculo es una fecha ISO local`);
};

/** @param {any} prestaciones @param {string} mensaje */
const assertPrestaciones = (prestaciones, mensaje) => {
  assert.deepEqual(claves(prestaciones), ['calculadas', 'extras', 'totalEmpleador'], `${mensaje}: claves del envelope`);
  assert.ok(Array.isArray(prestaciones.calculadas), `${mensaje}: calculadas es una lista`);
  assert.ok(Array.isArray(prestaciones.extras), `${mensaje}: extras es una lista`);
  assert.ok(Number.isInteger(prestaciones.totalEmpleador), `${mensaje}: totalEmpleador es entero (centavos)`);
  for (const linea of prestaciones.calculadas) assertCalculada(linea, mensaje);
  for (const extra of prestaciones.extras) assertClaves(extra, EXTRA_CLAVES, `${mensaje}: claves de la prestación extra`);
};

/** @param {any[]} calculadas @param {string} concepto */
const lineaDe = (calculadas, concepto) => {
  const linea = calculadas.find((l) => l.concepto === concepto);
  assert.ok(linea, `falta la línea ${concepto}`);
  return linea;
};

test('A.7 (a) GET /api/parametros-legales y /:id responden la forma documentada', async (t) => {
  const api = await iniciarApiA7();
  try {
    await t.test('la lista trae la forma de ParametroSalida y el seed 2026 en centavos', async () => {
      const r = await api.leer('/api/parametros-legales');
      assert.equal(r.status, 200);
      assert.ok(Array.isArray(r.cuerpo), 'arreglo de parámetros');
      assert.ok(r.cuerpo.length >= 1, 'al menos el parámetro del año en curso');
      for (const p of r.cuerpo) assertClaves(p, PARAMETRO_CLAVES, '/api/parametros-legales');

      const p2026 = r.cuerpo.find((/** @type {any} */ p) => p.anio === 2026);
      assert.ok(p2026, 'parámetro legal de 2026');
      assert.equal(p2026.smlmv, 152000000, 'smlmv en centavos (C5)');
      assert.equal(p2026.auxilioTransporte, 20000000, 'auxilio de transporte en centavos (C5)');
      assert.equal(p2026.porcentajeSalud, 8.5);
      assert.equal(p2026.porcentajePension, 12);
      assert.equal(p2026.porcentajeArl, 0.522);
      assert.equal(p2026.porcentajeCaja, 4);
      assert.equal(p2026.porcentajeSena, 2);
      assert.equal(p2026.porcentajeIcbf, 3);
      assert.equal(p2026.umbralAuxilioTransporteSmmlv, 2);
      assert.equal(p2026.exencionParafiscalesTrabajadores, false);
    });

    await t.test('GET /api/parametros-legales/:id devuelve la misma fila', async () => {
      const lista = await api.leer('/api/parametros-legales');
      const p2026 = lista.cuerpo.find((/** @type {any} */ p) => p.anio === 2026);
      const r = await api.leer(`/api/parametros-legales/${p2026.id}`);
      assert.equal(r.status, 200);
      assert.deepEqual(r.cuerpo, p2026);
    });

    await t.test('un id inexistente responde 404 con el mensaje del dominio', async () => {
      const r = await api.leer('/api/parametros-legales/9999');
      assert.equal(r.status, 404);
      assert.deepEqual(r.cuerpo, { mensaje: 'Parámetro legal no encontrado' });
    });
  } finally {
    await api.cerrar();
  }
});

test('A.7 (b) GET /api/contratos y sus prestaciones responden la forma documentada', async (t) => {
  const api = await iniciarApiA7();
  try {
    await t.test('la lista y el detalle de contratos traen la forma de ContratoSalida', async () => {
      const lista = await api.leer('/api/contratos');
      assert.equal(lista.status, 200);
      assert.ok(Array.isArray(lista.cuerpo), 'arreglo de contratos');
      assert.equal(lista.cuerpo.length, 3, 'contratos sembrados por el mundo de prueba');
      for (const c of lista.cuerpo) assertContrato(c, '/api/contratos');
      assert.equal(lista.cuerpo[0].tipoContrato, null, 'el contrato sembrado no tiene tipo');
      assert.equal(lista.cuerpo[0].remuneracionMensual, 130000000, 'remuneración en centavos (C5)');

      const detalle = await api.leer(`/api/contratos/${lista.cuerpo[0].id}`);
      assert.equal(detalle.status, 200);
      assert.deepEqual(detalle.cuerpo, lista.cuerpo[0]);
    });

    await t.test('GET /api/contratos/:id/prestaciones trae la forma de PrestacionesContratoSalida', async () => {
      const r = await api.leer('/api/contratos/1/prestaciones');
      assert.equal(r.status, 200);
      assertPrestaciones(r.cuerpo, '/api/contratos/1/prestaciones');
      assert.deepEqual(r.cuerpo.calculadas, [], 'sin cálculo previo no hay líneas');
      assert.deepEqual(r.cuerpo.extras, [], 'sin prestaciones extra');
      assert.equal(r.cuerpo.totalEmpleador, 0);
    });

    await t.test('un contrato inexistente responde 404', async () => {
      const r = await api.leer('/api/contratos/9999/prestaciones');
      assert.equal(r.status, 404);
      assert.deepEqual(r.cuerpo, { mensaje: 'Contrato no encontrado' });
    });
  } finally {
    await api.cerrar();
  }
});

test('A.7 (c) cambiar un parámetro no altera el snapshot previo, pero sí un recálculo', async (t) => {
  const api = await iniciarApiA7();
  try {
    const tipos = await api.leer('/api/tipos-contrato');
    assert.equal(tipos.status, 200);
    const laboral = tipos.cuerpo.find((/** @type {any} */ x) => x.codigo === 'LABORAL_INDEFINIDO');
    assert.ok(laboral, 'tipo LABORAL_INDEFINIDO en el catálogo');

    const creado = await api.escribir('POST', '/api/contratos', {
      fechaInicio: '2026-02-01',
      estado: 'ACTIVO',
      empleado: { id: 1 },
      tipoContrato: { id: laboral.id },
      remuneracionMensual: 130000000,
    });
    assert.equal(creado.status, 201, JSON.stringify(creado.cuerpo));
    assertContrato(creado.cuerpo, 'POST /api/contratos');
    const contratoId = creado.cuerpo.id;
    assert.deepEqual(creado.cuerpo.tipoContrato, laboral, 'el contrato referencia el tipo del catálogo');

    const inicial = await api.leer(`/api/contratos/${contratoId}/prestaciones`);
    assert.equal(inicial.status, 200);
    assertPrestaciones(inicial.cuerpo, 'snapshot inicial');
    assert.equal(inicial.cuerpo.calculadas.length, 12, 'un contrato laboral tiene 12 líneas');
    const saludInicial = lineaDe(inicial.cuerpo.calculadas, 'Salud');
    assert.equal(saludInicial.porcentaje, 8.5, 'Salud usa el parámetro vigente');
    assert.equal(saludInicial.valorMensual, 11050000, '130000000 x 8.5%');
    assert.equal(inicial.cuerpo.totalEmpleador, 96407600, 'total del empleador con 8.5%');

    const parametros = await api.leer('/api/parametros-legales');
    const p2026 = parametros.cuerpo.find((/** @type {any} */ p) => p.anio === 2026);
    assert.ok(p2026, 'parámetro 2026');

    // ---- (i) editar el parámetro legal (ADMIN) no toca el snapshot ya persistido ----
    const editado = await api.escribir('PUT', `/api/parametros-legales/${p2026.id}`, { ...p2026, porcentajeSalud: 10 });
    assert.equal(editado.status, 200, JSON.stringify(editado.cuerpo));
    assert.equal(editado.cuerpo.porcentajeSalud, 10, 'el parámetro quedó en 10%');
    const releido = await api.leer(`/api/parametros-legales/${p2026.id}`);
    assert.equal(releido.cuerpo.porcentajeSalud, 10, 'la escritura quedó persistida');

    const trasCambio = await api.leer(`/api/contratos/${contratoId}/prestaciones`);
    assert.equal(trasCambio.status, 200);
    assert.deepEqual(trasCambio.cuerpo, inicial.cuerpo, 'el snapshot previo queda idéntico (mismas filas y valores)');

    // ---- (ii) un recálculo sí refleja el parámetro nuevo ----
    const recalculado = await api.escribir('POST', `/api/contratos/${contratoId}/calcular-prestaciones`, {});
    assert.equal(recalculado.status, 200, JSON.stringify(recalculado.cuerpo));
    assertPrestaciones(recalculado.cuerpo, 'recálculo');
    assert.equal(recalculado.cuerpo.calculadas.length, 12, 'el recálculo conserva las 12 líneas');
    const saludNueva = lineaDe(recalculado.cuerpo.calculadas, 'Salud');
    assert.equal(saludNueva.porcentaje, 10, 'Salud usa el parámetro nuevo');
    assert.equal(saludNueva.valorMensual, 13000000, '130000000 x 10%');
    assert.equal(saludNueva.valorAnual, 156000000);
    const pensionNueva = lineaDe(recalculado.cuerpo.calculadas, 'Pensión');
    const pensionInicial = lineaDe(inicial.cuerpo.calculadas, 'Pensión');
    assert.deepEqual(
      { porcentaje: pensionNueva.porcentaje, valorMensual: pensionNueva.valorMensual, valorAnual: pensionNueva.valorAnual },
      { porcentaje: pensionInicial.porcentaje, valorMensual: pensionInicial.valorMensual, valorAnual: pensionInicial.valorAnual },
      'las líneas que no dependen del parámetro editado no cambian',
    );
    assert.equal(recalculado.cuerpo.totalEmpleador, 98357600, 'total con 10%: +1.950.000');
    assert.equal(
      recalculado.cuerpo.totalEmpleador,
      inicial.cuerpo.totalEmpleador + (saludNueva.valorMensual - saludInicial.valorMensual),
      'la diferencia del total es exactamente la de la línea de Salud',
    );

    const almacenado = await api.leer(`/api/contratos/${contratoId}/prestaciones`);
    assert.deepEqual(almacenado.cuerpo, recalculado.cuerpo, 'el recálculo reemplaza el snapshot persistido');

    await t.test('la prestación extra se persiste con la forma documentada y suma al total', async () => {
      const extra = await api.escribir('POST', `/api/contratos/${contratoId}/prestaciones`, {
        concepto: 'Viático', tipo: 'EVENTUAL', valor: 500000, fecha: '2026-03-15',
      });
      assert.equal(extra.status, 201, JSON.stringify(extra.cuerpo));
      assertClaves(extra.cuerpo, EXTRA_CLAVES, 'POST /api/contratos/:id/prestaciones');
      assert.equal(extra.cuerpo.concepto, 'Viático');
      assert.equal(extra.cuerpo.valor, 500000, 'valor en centavos (C5)');
      assert.equal(extra.cuerpo.contratoId, contratoId);

      const conExtra = await api.leer(`/api/contratos/${contratoId}/prestaciones`);
      assertPrestaciones(conExtra.cuerpo, 'prestaciones con extra');
      assert.deepEqual(conExtra.cuerpo.extras, [extra.cuerpo], 'la extra queda en el snapshot del contrato');
      assert.equal(conExtra.cuerpo.totalEmpleador, 98357600 + 500000, 'la extra suma al total del empleador');
    });
  } finally {
    await api.cerrar();
  }
});

test('A.7 seguridad: catálogos y parámetros los edita ADMIN; LECTOR solo lee; USUARIO y SUPERVISOR gestionan contratos', async (t) => {
  const api = await iniciarApiA7();
  try {
    const parametros = await api.leer('/api/parametros-legales');
    const p2026 = parametros.cuerpo.find((/** @type {any} */ p) => p.anio === 2026);
    assert.ok(p2026, 'parámetro 2026');

    await t.test('sin sesión no se leen catálogos ni contratos', async () => {
      for (const ruta of ['/api/parametros-legales', '/api/contratos']) {
        const r = await api.leer(ruta, '');
        assert.equal(r.status, 401, `${ruta}: 401 sin token`);
        assert.deepEqual(r.cuerpo, { mensaje: 'No autorizado' });
      }
    });

    await t.test('LECTOR lee catálogos y contratos, pero no escribe', async () => {
      assert.equal((await api.leer('/api/parametros-legales', TOKEN_A7.LECTOR)).status, 200);
      assert.equal((await api.leer('/api/contratos', TOKEN_A7.LECTOR)).status, 200);

      const editarParametro = await api.escribir('PUT', `/api/parametros-legales/${p2026.id}`, { ...p2026, porcentajeSalud: 9 }, TOKEN_A7.LECTOR);
      assert.equal(editarParametro.status, 403);
      assert.deepEqual(editarParametro.cuerpo, { mensaje: 'El rol LECTOR solo puede consultar información' });

      const crearContrato = await api.escribir('POST', '/api/contratos', {
        fechaInicio: '2026-02-01', estado: 'ACTIVO', empleado: { id: 1 }, tipoContrato: { id: 1 }, remuneracionMensual: 1000000,
      }, TOKEN_A7.LECTOR);
      assert.equal(crearContrato.status, 403);
      assert.deepEqual(crearContrato.cuerpo, { mensaje: 'El rol LECTOR solo puede consultar información' });

      const sinCambios = await api.leer(`/api/parametros-legales/${p2026.id}`);
      assert.equal(sinCambios.cuerpo.porcentajeSalud, 8.5, 'el rechazo no altera el parámetro');
      assert.equal((await api.leer('/api/contratos')).cuerpo.length, 3, 'el rechazo no crea contratos');
    });

    await t.test('LECTOR sí puede usar la calculadora de costo (permiteLector)', async () => {
      const r = await api.escribir('POST', '/api/simulador-costo/calcular', {
        salario: 200000000, conceptos: [{ codigo: 'SALUD', porcentaje: '8.5' }],
      }, TOKEN_A7.LECTOR);
      assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
      assert.deepEqual(claves(r.cuerpo), ['conceptos', 'salario', 'totalEmpleador']);
      assert.equal(r.cuerpo.conceptos[0].codigo, 'SALUD');
    });

    await t.test('USUARIO y SUPERVISOR gestionan contratos pero no editan catálogos ni parámetros', async () => {
      for (const [rol, token] of [['USUARIO', TOKEN_A7.USUARIO], ['SUPERVISOR', TOKEN_A7.SUPERVISOR]]) {
        const contrato = await api.escribir('POST', '/api/contratos', {
          fechaInicio: '2026-02-01', estado: 'ACTIVO', empleado: { id: 2 }, tipoContrato: { id: 1 }, remuneracionMensual: 130000000,
        }, token);
        assert.equal(contrato.status, 201, `${rol}: ${JSON.stringify(contrato.cuerpo)}`);

        const parametro = await api.escribir('PUT', `/api/parametros-legales/${p2026.id}`, { ...p2026, porcentajeSalud: 9 }, token);
        assert.equal(parametro.status, 403, `${rol} no edita parámetros`);
        assert.deepEqual(parametro.cuerpo, { mensaje: 'Acceso denegado' });

        const tipo = await api.escribir('POST', '/api/tipos-contrato', { nombre: `TIPO ${rol}`, codigo: `T_${rol}`, categoria: 'LABORAL' }, token);
        assert.equal(tipo.status, 403, `${rol} no crea tipos de contrato`);
        assert.deepEqual(tipo.cuerpo, { mensaje: 'Acceso denegado' });
      }
      assert.equal((await api.leer(`/api/parametros-legales/${p2026.id}`)).cuerpo.porcentajeSalud, 8.5, 'ningún rechazo tocó el parámetro');
    });
  } finally {
    await api.cerrar();
  }
});
