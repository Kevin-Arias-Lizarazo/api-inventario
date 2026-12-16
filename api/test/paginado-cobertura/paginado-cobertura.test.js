// @ts-check
// Contract of every GET .../paginado listing (ROADMAP Fase A.5): shape
// {contenido, pagina, tamano, total, totalPaginas}, pagina default 0, tamano default 50 capped
// at 100, totalPaginas = ceil(total / tamano) and contenido consistent with total on page 0.
// Each route is exercised through the real Express app (ruta() + Zod output schema) over a real
// SQLite database migrated with drizzle/principal and seeded with a few rows per listing table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iniciarApiPaginada } from './apoyo.js';

const CLAVES = ['contenido', 'pagina', 'tamano', 'total', 'totalPaginas'];
const TAMANO_POR_DEFECTO = 50;

/**
 * Every GET .../paginado route in src/modulos/*\/rutas.js: declaration site and the use case
 * that answers it. Inventario:45, :99, :117 and asignaciones:44 are shared registrars whose
 * routes expand per resource (four product kinds, three assignment kinds).
 * @type {{ ruta: string, origen: string, caso: string }[]}
 */
const INVENTARIO = [
  // inventario/rutas.js
  { ruta: '/api/herramientas/paginado', origen: 'inventario/rutas.js:150', caso: 'inventario.herramientas.paginar' },
  { ruta: '/api/materiales/paginado', origen: 'inventario/rutas.js:45', caso: 'inventario.materiales.paginar' },
  { ruta: '/api/consumibles/paginado', origen: 'inventario/rutas.js:45', caso: 'inventario.consumibles.paginar' },
  { ruta: '/api/epp/paginado', origen: 'inventario/rutas.js:45', caso: 'inventario.epp.paginar' },
  { ruta: '/api/herramientas/:id/movimientos/paginado', origen: 'inventario/rutas.js:99', caso: 'inventario.movimientos.HERRAMIENTA.paginarDeProducto' },
  { ruta: '/api/materiales/:id/movimientos/paginado', origen: 'inventario/rutas.js:99', caso: 'inventario.movimientos.MATERIAL.paginarDeProducto' },
  { ruta: '/api/consumibles/:id/movimientos/paginado', origen: 'inventario/rutas.js:99', caso: 'inventario.movimientos.CONSUMIBLE.paginarDeProducto' },
  { ruta: '/api/epp/:id/movimientos/paginado', origen: 'inventario/rutas.js:99', caso: 'inventario.movimientos.EPP.paginarDeProducto' },
  { ruta: '/api/movimientos-herramientas/paginado', origen: 'inventario/rutas.js:117', caso: 'inventario.movimientos.HERRAMIENTA.paginarTodos' },
  { ruta: '/api/movimientos-materiales/paginado', origen: 'inventario/rutas.js:117', caso: 'inventario.movimientos.MATERIAL.paginarTodos' },
  { ruta: '/api/movimientos-consumibles/paginado', origen: 'inventario/rutas.js:117', caso: 'inventario.movimientos.CONSUMIBLE.paginarTodos' },
  { ruta: '/api/movimientos-epp/paginado', origen: 'inventario/rutas.js:117', caso: 'inventario.movimientos.EPP.paginarTodos' },
  // asignaciones/rutas.js
  { ruta: '/api/asignaciones-herramientas/paginado', origen: 'asignaciones/rutas.js:44', caso: 'asignaciones.herramientas.paginar' },
  { ruta: '/api/asignaciones-materiales/paginado', origen: 'asignaciones/rutas.js:44', caso: 'asignaciones.materiales.paginar' },
  { ruta: '/api/asignaciones-consumibles/paginado', origen: 'asignaciones/rutas.js:44', caso: 'asignaciones.consumibles.paginar' },
  // entregas/rutas.js
  { ruta: '/api/entregas-epp/paginado', origen: 'entregas/rutas.js:39', caso: 'entregas.epp.paginar' },
  { ruta: '/api/entregas-ropa/paginado', origen: 'entregas/rutas.js:71', caso: 'entregas.ropa.paginar' },
  // catalogos-prestaciones/rutas.js
  { ruta: '/api/tipos-contrato/paginado', origen: 'catalogos-prestaciones/rutas.js:28', caso: 'catalogos.tipos.paginar' },
  { ruta: '/api/prestaciones/paginado', origen: 'catalogos-prestaciones/rutas.js:60', caso: 'catalogos.prestaciones.paginar' },
  // one listing per resource module
  { ruta: '/api/compras/paginado', origen: 'compras/rutas.js:28', caso: 'compras.paginar' },
  { ruta: '/api/contratos/paginado', origen: 'contratos/rutas.js:25', caso: 'contratos.paginar' },
  { ruta: '/api/devoluciones/paginado', origen: 'devoluciones/rutas.js:24', caso: 'devoluciones.paginar' },
  { ruta: '/api/empleados/paginado', origen: 'empleados/rutas.js:23', caso: 'empleados.paginar' },
  { ruta: '/api/minutas/paginado', origen: 'minutas/rutas.js:42', caso: 'minutas.paginar' },
  { ruta: '/api/ordenes-compra/paginado', origen: 'ordenes-compra/rutas.js:21', caso: 'ordenesCompra.paginar' },
  { ruta: '/api/proveedores/paginado', origen: 'proveedores/rutas.js:20', caso: 'proveedores.paginar' },
  { ruta: '/api/proyectos/paginado', origen: 'proyectos/rutas.js:20', caso: 'proyectos.paginar' },
];

/** @param {any} cuerpo @param {string} mensaje */
const assertSobre = (cuerpo, mensaje) => {
  assert.deepEqual(Object.keys(cuerpo).sort(), [...CLAVES].sort(), `${mensaje}: claves del envelope`);
  assert.ok(Array.isArray(cuerpo.contenido), `${mensaje}: contenido es una lista`);
  for (const clave of ['pagina', 'tamano', 'total', 'totalPaginas']) {
    assert.ok(Number.isInteger(cuerpo[clave]), `${mensaje}: ${clave} es entero (${cuerpo[clave]})`);
  }
  assert.ok(cuerpo.tamano >= 1 && cuerpo.tamano <= 100, `${mensaje}: tamano entre 1 y 100 (${cuerpo.tamano})`);
  assert.ok(cuerpo.pagina >= 0, `${mensaje}: pagina >= 0 (${cuerpo.pagina})`);
  assert.ok(cuerpo.total >= 0, `${mensaje}: total >= 0 (${cuerpo.total})`);
  assert.equal(cuerpo.totalPaginas, Math.ceil(cuerpo.total / cuerpo.tamano), `${mensaje}: totalPaginas = ceil(total/tamano)`);
  assert.ok(cuerpo.contenido.length <= cuerpo.tamano, `${mensaje}: contenido no excede tamano`);
};

test('cobertura: toda ruta GET .../paginado del API está inventariada y cumple el contrato', async (t) => {
  const api = await iniciarApiPaginada();
  try {
    await t.test('el inventario cubre todas las rutas /paginado que la app registra', () => {
      const registradas = [...api.rutasPaginado].sort();
      const inventariadas = INVENTARIO.map((r) => r.ruta).sort();
      assert.equal(new Set(inventariadas).size, inventariadas.length, 'inventario sin rutas repetidas');
      assert.deepEqual(registradas, inventariadas, 'inventario vs rutas GET .../paginado registradas');
    });

    for (const { ruta, origen, caso } of INVENTARIO) {
      await t.test(`${ruta} (${origen} → ${caso})`, async () => {
        const base = ruta.replace(':id', '1');

        const porDefecto = await api.pedir(base);
        assert.equal(porDefecto.status, 200, `${base}: responde 200`);
        assertSobre(porDefecto.cuerpo, `${base} (por defecto)`);
        assert.equal(porDefecto.cuerpo.pagina, 0, `${base}: pagina por defecto 0`);
        assert.equal(porDefecto.cuerpo.tamano, TAMANO_POR_DEFECTO, `${base}: tamano por defecto ${TAMANO_POR_DEFECTO}`);
        const total = porDefecto.cuerpo.total;

        const pagina0 = await api.pedir(`${base}?pagina=0&tamano=2`);
        assert.equal(pagina0.status, 200, `${base}?tamano=2: responde 200`);
        assertSobre(pagina0.cuerpo, `${base}?tamano=2`);
        assert.equal(pagina0.cuerpo.tamano, 2, `${base}: tamano solicitado respetado`);
        assert.equal(pagina0.cuerpo.total, total, `${base}: total estable entre ventanas`);
        assert.equal(
          pagina0.cuerpo.contenido.length,
          Math.min(2, total),
          `${base}: contenido de la página 0 coherente con total`,
        );

        const tope = await api.pedir(`${base}?tamano=9999`);
        assert.equal(tope.status, 200, `${base}?tamano=9999: responde 200`);
        assertSobre(tope.cuerpo, `${base}?tamano=9999`);
        assert.equal(tope.cuerpo.tamano, 100, `${base}: tamano mayor a 100 se limita a 100`);
        assert.equal(
          tope.cuerpo.contenido.length,
          Math.min(100, total),
          `${base}: contenido coherente con total en página 0`,
        );

        const negativa = await api.pedir(`${base}?pagina=-5`);
        assert.equal(negativa.status, 200, `${base}?pagina=-5: responde 200`);
        assertSobre(negativa.cuerpo, `${base}?pagina=-5`);
        assert.equal(negativa.cuerpo.pagina, 0, `${base}: página negativa cae a 0`);
        assert.equal(negativa.cuerpo.total, total, `${base}: página negativa no altera el total`);

        const fuera = await api.pedir(`${base}?pagina=999&tamano=2`);
        assert.equal(fuera.status, 200, `${base}?pagina=999: responde 200`);
        assertSobre(fuera.cuerpo, `${base}?pagina=999`);
        assert.equal(fuera.cuerpo.contenido.length, 0, `${base}: página fuera de rango devuelve contenido vacío`);
        assert.equal(fuera.cuerpo.total, total, `${base}: página fuera de rango no altera el total`);
      });
    }
  } finally {
    await api.cerrar();
  }
});

// The two resources without a /paginado variant. Evidence for the ROADMAP annotation:
// - /api/usuarios answers a plain array: bounded administrative catalog (accounts, not volume).
// - /api/auditoria is already paginated in place (same envelope, default tamano 30, cap 100)
//   and offers a full JSONL stream at /api/auditoria/exportar for extraction.
test('sin variante /paginado: usuarios devuelve lista y auditoría pagina en su propia ruta', async (t) => {
  const api = await iniciarApiPaginada();
  try {
    await t.test('ninguna de las dos registra una ruta .../paginado', () => {
      for (const ruta of ['/api/usuarios/paginado', '/api/auditoria/paginado']) {
        assert.ok(!api.rutasPaginado.includes(ruta), `${ruta} no está registrada`);
      }
    });

    await t.test('/api/usuarios responde un arreglo, no el envelope paginado', async () => {
      const r = await api.pedir('/api/usuarios');
      assert.equal(r.status, 200);
      assert.ok(Array.isArray(r.cuerpo), 'arreglo de usuarios');
      assert.ok(!CLAVES.some((c) => Object.hasOwn(r.cuerpo[0] ?? {}, c)), 'ningún elemento trae el envelope');
    });

    await t.test('/api/auditoria ya pagina con el envelope, tamano por defecto 30 y tope 100', async () => {
      const porDefecto = await api.pedir('/api/auditoria');
      assert.equal(porDefecto.status, 200);
      assertSobre(porDefecto.cuerpo, '/api/auditoria');
      assert.equal(porDefecto.cuerpo.pagina, 0);
      assert.equal(porDefecto.cuerpo.tamano, 30, 'auditoría: tamano por defecto 30');

      const tope = await api.pedir('/api/auditoria?tamano=9999');
      assert.equal(tope.status, 200);
      assertSobre(tope.cuerpo, '/api/auditoria?tamano=9999');
      assert.equal(tope.cuerpo.tamano, 100, 'auditoría: tamano limitado a 100');
    });
  } finally {
    await api.cerrar();
  }
});
