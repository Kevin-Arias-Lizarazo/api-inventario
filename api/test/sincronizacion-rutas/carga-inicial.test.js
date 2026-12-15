// @ts-check
// T2 (S1, S4): initial load from seq 1 after a successful activation enqueues the current state
// of the 45 TABLES_V1 tables in parent-before-child order, after pending events, without secrets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../../src/plataforma/db/esquema/index.js';
import { migrar } from '../../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { crearResumenNode, crearAleatorioNode } from '../../src/dependencias/cripto-node.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { crearEncadenarNube } from '../../src/modulos/sincronizacion-nube/encadenador.js';
import { crearCustodiaNube } from '../../src/modulos/sincronizacion-nube/custodia.js';
import { crearCasosSincronizacion } from '../../src/modulos/sincronizacion-nube/casos-de-uso.js';
import { crearCargaInicial, ORDEN_TABLAS_V1 } from '../../src/modulos/sincronizacion-nube/carga-inicial.js';
import { registrarRutasSincronizacion } from '../../src/modulos/sincronizacion-nube/rutas.js';
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import { pedir, porAccess } from './apoyo.js';

const DIR_PRINCIPAL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'principal',
);
const resumen = crearResumenNode();

const crearBd = () => {
  const sqlite = new Database(':memory:');
  migrar(sqlite, DIR_PRINCIPAL, crearRelojSistema('America/Bogota'));
  const bd = drizzle({ client: sqlite, schema: esquema });
  return { sqlite, bd };
};

const crearCola = (/** @type {string} */ dir) => {
  const reloj = { ahoraIso: () => '2026-12-15T10:00:00.000Z' };
  return crearColaNube({
    ruta: path.join(dir, 'nube', 'cola.db'),
    reloj,
    encadenar: crearEncadenarNube({ resumen }),
  });
};

const sembrarEstado = (/** @type {import('better-sqlite3').Database} */ sqlite) => {
  const root = sqlite.prepare(`INSERT INTO usuarios
    (username, password_hash, nombre, nivel_acceso, activo, fecha_creacion, ultimo_acceso)
    VALUES ('root', 'HASH-ROOT-SECRETO', 'Root', 'ROOT', 1, '2025-01-01', '2026-01-01')`).run();
  const rootId = Number(root.lastInsertRowid);
  sqlite.prepare("UPDATE niveles_acceso SET usuario_raiz_id = ? WHERE codigo = 'ROOT'").run(rootId);
  const admin = sqlite.prepare(`INSERT INTO usuarios
    (username, password_hash, nombre, nivel_acceso, activo, fecha_creacion, ultimo_acceso)
    VALUES ('ana', 'HASH-ADMIN-SECRETO', 'Ana', 'ADMIN', 1, '2025-01-02', '2026-01-02')`).run();
  const proveedor = sqlite.prepare("INSERT INTO proveedores (nombre) VALUES ('Ferretería')").run();
  const compra = sqlite.prepare(`INSERT INTO compras (fecha, proveedor_id, total_centavos, sin_precio)
    VALUES ('2026-01-01', ?, 1000, 0)`).run(Number(proveedor.lastInsertRowid));
  sqlite.prepare(`INSERT INTO lineas_compras (compra_id, tipo, producto_id, descripcion, cantidad, costo_unitario_centavos, subtotal_centavos)
    VALUES (?, 'MATERIAL', 1, 'Cemento', 1, 1000, 1000)`).run(Number(compra.lastInsertRowid));
  const herramienta = sqlite.prepare("INSERT INTO herramientas (nombre, cantidad_total) VALUES ('Taladro', 2)").run();
  sqlite.prepare(`INSERT INTO costos_herramientas (herramienta_id, costo_promedio_centavos, costo_base_centavos, actualizado_en)
    VALUES (?, 5000, 5000, '2026-01-01')`).run(Number(herramienta.lastInsertRowid));
  const proyecto = sqlite.prepare("INSERT INTO proyectos (codigo, nombre) VALUES ('P1', 'Obra')").run();
  sqlite.prepare(`INSERT INTO gastos_proyecto (proyecto_id, fecha, categoria_id, monto_centavos, creado_en)
    VALUES (?, '2026-01-02', 1, 200, '2026-01-02T10:00:00.000Z')`).run(Number(proyecto.lastInsertRowid));
  return {
    rootId,
    adminId: Number(admin.lastInsertRowid),
    proveedorId: Number(proveedor.lastInsertRowid),
    compraId: Number(compra.lastInsertRowid),
    herramientaId: Number(herramienta.lastInsertRowid),
    proyectoId: Number(proyecto.lastInsertRowid),
  };
};

test('initial load enqueues every row once in topological order without password_hash, ROOT rows or ultimo_acceso', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-carga-'));
  const { sqlite, bd } = crearBd();
  const cola = crearCola(dir);
  try {
    const ids = sembrarEstado(sqlite);
    const carga = crearCargaInicial({ bd, cola });
    const resumenCarga = carga.ejecutar();

    assert.equal(resumenCarga.tablas, 45);
    assert.equal(resumenCarga.filas, 95);
    const eventos = cola.pendientes();
    assert.equal(eventos.length, resumenCarga.eventos);
    assert.deepEqual(eventos.map((e) => e.seq), eventos.map((_, i) => i + 1));

    const cambios = eventos.flatMap((e) => e.cambios);
    assert.equal(cambios.every((c) => c.op === 'upsert'), true);
    const serializado = JSON.stringify(eventos);
    assert.equal(serializado.includes('password_hash'), false);
    assert.equal(serializado.includes('HASH-ROOT-SECRETO'), false);
    assert.equal(serializado.includes('HASH-ADMIN-SECRETO'), false);
    assert.equal(serializado.includes('ultimo_acceso'), false);

    const usuarios = cambios.filter((c) => c.tabla === 'usuarios');
    assert.deepEqual(usuarios.map((c) => c.clave.id), [ids.adminId]);
    assert.equal(usuarios.some((c) => c.clave.id === ids.rootId), false);
    assert.equal(/** @type {any} */ (usuarios[0].fila).username, 'ana');

    const niveles = cambios.filter((c) => c.tabla === 'niveles_acceso');
    assert.equal(niveles.length, 5);
    assert.equal(niveles.some((c) => /** @type {any} */ (c.fila).codigo === 'ROOT'), true);

    const claves = cambios.map((c) => `${c.tabla}:${JSON.stringify(c.clave)}`);
    assert.equal(new Set(claves).size, claves.length);

    /** @param {string} tabla */
    const posicion = (tabla) => {
      const cambio = cambios.find((c) => c.tabla === tabla);
      assert.ok(cambio, tabla);
      return cambios.indexOf(cambio);
    };
    const ordenTabla = new Map(ORDEN_TABLAS_V1.map((tabla, i) => [tabla, i]));
    const tablaDeCambio = (/** @type {any} */ c) => /** @type {number} */ (ordenTabla.get(c.tabla));
    for (let i = 1; i < cambios.length; i++) {
      assert.ok(tablaDeCambio(cambios[i - 1]) <= tablaDeCambio(cambios[i]), 'table order is topological');
    }
    assert.ok(posicion('proveedores') < posicion('compras'));
    assert.ok(posicion('compras') < posicion('lineas_compras'));
    assert.ok(posicion('herramientas') < posicion('costos_herramientas'));
    assert.ok(posicion('proyectos') < posicion('gastos_proyecto'));
    assert.ok(posicion('usuarios') < posicion('niveles_acceso'));
  } finally {
    cola.cerrar();
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('initial load chunks a large table into events of at most 500 rows', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-carga-chunks-'));
  const { sqlite, bd } = crearBd();
  const cola = crearCola(dir);
  try {
    const insertar = sqlite.prepare('INSERT INTO proveedores (nombre) VALUES (?)');
    sqlite.transaction(() => {
      for (let i = 1; i <= 1201; i++) insertar.run(`Proveedor ${i}`);
    })();
    const resumenCarga = crearCargaInicial({ bd, cola }).ejecutar();
    const eventosProveedores = cola.pendientes().filter((e) => e.cambios.some((c) => c.tabla === 'proveedores'));
    assert.deepEqual(eventosProveedores.map((e) => e.cambios.length), [500, 500, 201]);
    assert.equal(eventosProveedores.every((e) => e.cambios.every((c) => c.tabla === 'proveedores')), true);
    const ids = eventosProveedores.flatMap((e) => e.cambios.map((c) => c.clave.id));
    assert.equal(ids.length, 1201);
    assert.equal(new Set(ids).size, 1201);
    assert.equal(resumenCarga.filas, 1201 + 87);
  } finally {
    cola.cerrar();
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const crearContextoActivacion = async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sync-carga-act-'));
  const { sqlite, bd } = crearBd();
  const cola = crearCola(dir);
  const custodia = crearCustodiaNube({
    archivoCredencial: path.join(dir, 'nube-credencial'),
    aleatorio: crearAleatorioNode(),
  });
  /** @type {import('../../src/dependencias/contratos.js').ResultadoActivacion} */
  let respuesta = {
    tipo: 'activada', estado: 201, instalacionId: 'inst-1', credencial: 'credencial-secreta-1',
  };
  let llamadas = 0;
  const cliente = /** @type {import('../../src/dependencias/contratos.js').ClienteNube} */ ({
    enviarLote: async () => { throw new Error('no usado'); },
    leerEstado: async () => { throw new Error('no usado'); },
    notificarDivergencia: async () => { throw new Error('no usado'); },
    activarInstalacion: async () => {
      llamadas++;
      return respuesta;
    },
  });
  const cargaInicial = crearCargaInicial({ bd, cola });
  const casos = crearCasosSincronizacion(/** @type {any} */ ({
    cliente,
    custodia,
    cola,
    estado: {},
    emisor: {},
    reloj: { ahora: () => new Date('2026-12-15T10:00:00.000Z') },
    cargaInicial,
  }));
  const app = await iniciarAppPrueba({
    sesiones: { porAccess },
    registrar: (ruta) => registrarRutasSincronizacion(ruta, casos),
  });
  return {
    dir,
    sqlite,
    bd,
    cola,
    app,
    llamadas: () => llamadas,
    setRespuesta: (/** @type {import('../../src/dependencias/contratos.js').ResultadoActivacion} */ r) => { respuesta = r; },
    cerrar: async () => {
      await app.cerrar();
      cola.cerrar();
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

test('activation 201 enqueues the initial load after pending events and a 409 active does not reload', async () => {
  const ctx = await crearContextoActivacion();
  try {
    const ids = sembrarEstado(ctx.sqlite);
    const previo = ctx.cola.registrar({
      cambios: [{ tabla: 'proveedores', op: 'upsert', clave: { id: 999 }, fila: { id: 999, nombre: 'Previo' } }],
    });
    const r = await pedir(ctx.app, {
      metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin', csrf: true,
      cuerpo: { token: 'token-bueno', etiqueta: 'Servidor local' },
    });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json, { instalacionId: 'inst-1' });
    assert.equal(r.texto.includes('credencial-secreta-1'), false);

    const trasActivacion = ctx.cola.pendientes();
    assert.ok(trasActivacion.length > 1);
    assert.equal(trasActivacion[0].seq, previo.seq);
    assert.equal(trasActivacion[0].hash, previo.hash);
    assert.deepEqual(trasActivacion[0].cambios, previo.cambios);
    assert.equal(trasActivacion.slice(1).every((e) => e.seq > previo.seq), true);
    const iniciales = trasActivacion.slice(1).flatMap((e) => e.cambios);
    assert.equal(iniciales.every((c) => c.op === 'upsert'), true);
    assert.equal(iniciales.some((c) => c.tabla === 'proveedores' && c.clave.id === 999), false);
    assert.equal(iniciales.some((c) => c.tabla === 'usuarios' && c.clave.id === ids.adminId), true);
    assert.equal(iniciales.some((c) => c.clave.id === ids.rootId && c.tabla === 'usuarios'), false);

    const cantidadAntes = trasActivacion.length;
    const segundo = await pedir(ctx.app, {
      metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin', csrf: true,
      cuerpo: { token: 'otro-token', etiqueta: 'Otra' },
    });
    assert.equal(segundo.status, 409);
    assert.deepEqual(segundo.json, { mensaje: 'La instalación ya está activada en la nube' });
    assert.equal(ctx.llamadas(), 1);
    assert.equal(ctx.cola.pendientes().length, cantidadAntes);
  } finally {
    await ctx.cerrar();
  }
});

test('rejected activation enqueues nothing (cloud conflict and invalid token)', async () => {
  for (const respuesta of [
    { tipo: 'conflicto', estado: 409, mensaje: 'Cambio de instalación no habilitado' },
    { tipo: 'no-autorizado', estado: 401, mensaje: 'Token de arranque invalido' },
  ]) {
    const ctx = await crearContextoActivacion();
    try {
      sembrarEstado(ctx.sqlite);
      ctx.setRespuesta(/** @type {any} */ (respuesta));
      const r = await pedir(ctx.app, {
        metodo: 'POST', ruta: '/api/activacion/instalacion', token: 'admin', csrf: true,
        cuerpo: { token: 'token-malo', etiqueta: 'Servidor local' },
      });
      assert.equal(r.status, respuesta.tipo === 'conflicto' ? 409 : 400);
      assert.equal(ctx.cola.pendientes().length, 0);
    } finally {
      await ctx.cerrar();
    }
  }
});
