// @ts-check
// World for the /paginado coverage contract test: one in-memory SQLite database migrated with
// the production migrations and seeded with a few rows per listing table, the real repositories
// and use cases of every module that owns a listing, and the real Express app (crearApp) with
// those module routes registered. Mirrors the wiring of src/main.js without touching disk.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../../src/plataforma/db/esquema/index.js';
import { migrar } from '../../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { crearDecimal } from '../../src/dependencias/decimal-decimaljs.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { crearUrlsFirmadas } from '../../src/plataforma/archivos/urls-firmadas.js';
import { iniciarAppPrueba } from '../apoyo/app-prueba.js';
import { crearRepositorioProveedores } from '../../src/modulos/proveedores/repositorio.js';
import { crearCasosProveedores } from '../../src/modulos/proveedores/casos-de-uso.js';
import { registrarRutasProveedores } from '../../src/modulos/proveedores/rutas.js';
import { crearRepositorioProyectos } from '../../src/modulos/proyectos/repositorio.js';
import { crearCasosProyectos } from '../../src/modulos/proyectos/casos-de-uso.js';
import { registrarRutasProyectos } from '../../src/modulos/proyectos/rutas.js';
import { crearRepositorioEmpleados } from '../../src/modulos/empleados/repositorio.js';
import { crearCasosEmpleados } from '../../src/modulos/empleados/casos-de-uso.js';
import { registrarRutasEmpleados } from '../../src/modulos/empleados/rutas.js';
import { crearRepositorioInventario } from '../../src/modulos/inventario/repositorio.js';
import { crearCasosInventario } from '../../src/modulos/inventario/casos-de-uso.js';
import { registrarRutasInventario } from '../../src/modulos/inventario/rutas.js';
import { crearRepositorioAsignaciones } from '../../src/modulos/asignaciones/repositorio.js';
import { crearCasosAsignaciones } from '../../src/modulos/asignaciones/casos-de-uso.js';
import { registrarRutasAsignaciones } from '../../src/modulos/asignaciones/rutas.js';
import { crearRepositorioDevoluciones } from '../../src/modulos/devoluciones/repositorio.js';
import { crearCasosDevoluciones } from '../../src/modulos/devoluciones/casos-de-uso.js';
import { registrarRutasDevoluciones } from '../../src/modulos/devoluciones/rutas.js';
import { crearRepositorioCompras } from '../../src/modulos/compras/repositorio.js';
import { crearCasosCompras } from '../../src/modulos/compras/casos-de-uso.js';
import { registrarRutasCompras } from '../../src/modulos/compras/rutas.js';
import { crearRepositorioOrdenesCompra } from '../../src/modulos/ordenes-compra/repositorio.js';
import { crearCasosOrdenesCompra } from '../../src/modulos/ordenes-compra/casos-de-uso.js';
import { registrarRutasOrdenesCompra } from '../../src/modulos/ordenes-compra/rutas.js';
import { crearRepositorioCatalogos } from '../../src/modulos/catalogos-prestaciones/repositorio.js';
import { crearCasosCatalogos } from '../../src/modulos/catalogos-prestaciones/casos-de-uso.js';
import { registrarRutasCatalogos } from '../../src/modulos/catalogos-prestaciones/rutas.js';
import { crearRepositorioContratos } from '../../src/modulos/contratos/repositorio.js';
import { crearCasosContratos } from '../../src/modulos/contratos/casos-de-uso.js';
import { registrarRutasContratos } from '../../src/modulos/contratos/rutas.js';
import { crearRepositorioMinutas } from '../../src/modulos/minutas/repositorio.js';
import { crearCasosMinutas } from '../../src/modulos/minutas/casos-de-uso.js';
import { registrarRutasMinutas } from '../../src/modulos/minutas/rutas.js';
import { crearRepositorioEntregas } from '../../src/modulos/entregas/repositorio.js';
import { crearCasosEntregas } from '../../src/modulos/entregas/casos-de-uso.js';
import { registrarRutasEntregas } from '../../src/modulos/entregas/rutas.js';
import { crearRepositorioUsuarios } from '../../src/modulos/usuarios/repositorio.js';
import { crearCasosUsuarios } from '../../src/modulos/usuarios/casos-de-uso.js';
import { registrarRutasUsuarios } from '../../src/modulos/usuarios/rutas.js';
import { crearRepositorioAuditoria } from '../../src/modulos/auditoria/repositorio.js';
import { crearCasosAuditoria } from '../../src/modulos/auditoria/casos-de-uso.js';
import { registrarRutasAuditoria } from '../../src/modulos/auditoria/rutas.js';

export const DIR_MIGRACIONES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'drizzle', 'principal',
);

export const TOKEN_PRUEBA = 'token-paginado-prueba';

/**
 * Session resolved for TOKEN_PRUEBA: ADMIN so ADMIN-only listings answer too.
 * @type {import('../../src/plataforma/seguridad/sesiones.js').Sesion}
 */
export const SESION_ADMIN = {
  id: 1,
  usuarioId: 1,
  username: 'admin',
  nivel: 'ADMIN',
  accessVence: '2099-01-01T00:00:00.000Z',
  fechaCreacion: '2026-01-01T00:00:00.000Z',
  fechaFin: '2099-01-01T00:00:00.000Z',
  bloqueada: false,
};

const SECRETO_FIRMA = 'k9TqW2mZr7Lx4Pv8Hc3Nb6Yd1Fs5Gj0Ae';

const SEMILLA = `
  INSERT INTO proveedores (id, nombre) VALUES (1, 'Proveedor 1'), (2, 'Proveedor 2'), (3, 'Proveedor 3');
  INSERT INTO proyectos (id, codigo, nombre, estado) VALUES
    (1, 'P1', 'Proyecto 1', 'ACTIVO'), (2, 'P2', 'Proyecto 2', 'ACTIVO'), (3, 'P3', 'Proyecto 3', 'ACTIVO');
  INSERT INTO empleados (id, codigo, nombre, cargo) VALUES
    (1, 'E1', 'Empleado 1', 'Oficial'), (2, 'E2', 'Empleado 2', 'Oficial'), (3, 'E3', 'Empleado 3', 'Oficial');
  INSERT INTO herramientas (id, nombre, cantidad_total) VALUES
    (1, 'Herramienta 1', 5), (2, 'Herramienta 2', 5), (3, 'Herramienta 3', 5);
  INSERT INTO materiales (id, nombre, unidad, stock) VALUES
    (1, 'Material 1', 'bulto', 10), (2, 'Material 2', 'bulto', 10), (3, 'Material 3', 'bulto', 10);
  INSERT INTO consumibles (id, nombre, unidad, stock) VALUES
    (1, 'Consumible 1', 'unidad', 10), (2, 'Consumible 2', 'unidad', 10), (3, 'Consumible 3', 'unidad', 10);
  INSERT INTO epp (id, nombre, stock) VALUES (1, 'EPP 1', 10), (2, 'EPP 2', 10), (3, 'EPP 3', 10);
  INSERT INTO movimientos_herramientas (tipo, cantidad, fecha, herramienta_id) VALUES
    ('INGRESO', 1, '2026-01-01', 1), ('INGRESO', 1, '2026-01-02', 1), ('INGRESO', 1, '2026-01-03', 1), ('INGRESO', 1, '2026-01-04', 2);
  INSERT INTO movimientos_materiales (tipo, cantidad, fecha, material_id) VALUES
    ('INGRESO', 1, '2026-01-01', 1), ('INGRESO', 1, '2026-01-02', 1), ('INGRESO', 1, '2026-01-03', 1), ('INGRESO', 1, '2026-01-04', 2);
  INSERT INTO movimientos_consumibles (tipo, cantidad, fecha, consumible_id) VALUES
    ('INGRESO', 1, '2026-01-01', 1), ('INGRESO', 1, '2026-01-02', 1), ('INGRESO', 1, '2026-01-03', 1), ('INGRESO', 1, '2026-01-04', 2);
  INSERT INTO movimientos_epp (tipo, cantidad, fecha, epp_id) VALUES
    ('INGRESO', 1, '2026-01-01', 1), ('INGRESO', 1, '2026-01-02', 1), ('INGRESO', 1, '2026-01-03', 1), ('INGRESO', 1, '2026-01-04', 2);
  INSERT INTO asignaciones_herramientas (lugar, fecha, devuelta, cantidad, empleado_id, herramienta_id) VALUES
    ('Obra 1', '2026-02-01', 0, 1, 1, 1), ('Obra 1', '2026-02-02', 0, 1, 1, 1), ('Obra 2', '2026-02-03', 0, 1, 2, 2);
  INSERT INTO asignaciones_materiales (cantidad, fecha, material_id, proyecto_id) VALUES
    (1, '2026-02-01', 1, 1), (1, '2026-02-02', 1, 1), (1, '2026-02-03', 1, 2);
  INSERT INTO asignaciones_consumibles (cantidad, fecha, consumible_id, proyecto_id) VALUES
    (1, '2026-02-01', 1, 1), (1, '2026-02-02', 1, 1), (1, '2026-02-03', 1, 2);
  INSERT INTO compras (fecha, proveedor_id) VALUES ('2026-03-01', 1), ('2026-03-02', 1), ('2026-03-03', 2);
  INSERT INTO devoluciones (fecha, compra_id) VALUES ('2026-03-05', 1), ('2026-03-06', 1), ('2026-03-07', 2);
  INSERT INTO ordenes_compra (fecha, total_centavos, proveedor_id) VALUES
    ('2026-03-01', 100, 1), ('2026-03-02', 100, 1), ('2026-03-03', 100, 2);
  INSERT INTO contratos (fecha_inicio, estado, empleado_id, remuneracion_mensual_centavos) VALUES
    ('2026-01-01', 'ACTIVO', 1, 130000000), ('2026-01-01', 'ACTIVO', 2, 130000000), ('2026-01-01', 'ACTIVO', 3, 130000000);
  INSERT INTO minutas (hora, fecha, empleado_id, proyecto_id) VALUES
    ('07:00', '2026-05-01', 1, 1), ('07:00', '2026-05-02', 1, 1), ('07:00', '2026-05-03', 1, 1);
  INSERT INTO entregas_epp (fecha, empleado_id, epp_id) VALUES ('2026-04-01', 1, 1), ('2026-04-02', 1, 1), ('2026-04-03', 2, 2);
  INSERT INTO entregas_ropa (fecha, empleado_id) VALUES ('2026-04-01', 1), ('2026-04-02', 1), ('2026-04-03', 2);
  INSERT INTO usuarios (id, username, password_hash, nombre, nivel_acceso, activo, fecha_creacion) VALUES
    (1, 'admin', 'h', 'Admin', 'ADMIN', 1, '2026-01-01T00:00:00Z'),
    (2, 'lector', 'h', 'Lector', 'LECTOR', 1, '2026-01-01T00:00:00Z');
  INSERT INTO auditoria (id, fecha, actor_username, actor_nivel, accion, cambios, resultado, hash_previo, hash) VALUES
    ('a1', '2026-01-01T10:00:00.000Z', 'admin', 'ADMIN', 'proveedores.crear', '[]', 'OK', 'h0', 'h1'),
    ('a2', '2026-01-01T10:00:01.000Z', 'admin', 'ADMIN', 'proveedores.editar', '[]', 'OK', 'h1', 'h2'),
    ('a3', '2026-01-01T10:00:02.000Z', 'admin', 'ADMIN', 'proyectos.crear', '[]', 'OK', 'h2', 'h3');
`;

/** @param {import('better-sqlite3').Database} sqlite */
const crearCatalogo = (sqlite) => ({
  existeTabla: (/** @type {string} */ t) =>
    !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t),
  existeColumna: (/** @type {string} */ t, /** @type {string} */ c) =>
    !!sqlite.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(t, c),
});

/**
 * Builds the database, the use cases of every module with a listing and the stub ports that
 * only the write paths would use.
 */
export const crearMundoPaginado = () => {
  const sqlite = new Database(':memory:');
  const reloj = crearRelojSistema('America/Bogota');
  migrar(sqlite, DIR_MIGRACIONES, reloj);
  sqlite.exec(SEMILLA);
  const bd = drizzle({ client: sqlite, schema: esquema });
  const catalogo = crearCatalogo(sqlite);

  /** @type {import('../../src/nucleo/puertos.js').Transaccion} */
  const transaccion = (fn) => sqlite.transaction(fn)();
  /** @type {import('../../src/nucleo/puertos.js').Auditor} */
  const auditor = { registrar: () => ({}) };
  /** @type {import('../../src/nucleo/puertos.js').Notificador} */
  const notificador = { publicar: () => {} };
  const decimal = crearDecimal();
  const firmador = crearUrlsFirmadas({ secreto: SECRETO_FIRMA, resumen: crearResumenNode(), reloj });
  const ahoraIso = { ahoraIso: reloj.ahoraIso, hoyLocal: reloj.hoyLocal };
  const horaLocal = { hoyLocal: reloj.hoyLocal };

  // Repositories of ported modules that other modules read through ports (src/main.js).
  const repoCompras = crearRepositorioCompras(bd);
  const repoAsignaciones = crearRepositorioAsignaciones(bd);
  const repoDevoluciones = crearRepositorioDevoluciones(bd);
  const repoEmpleados = crearRepositorioEmpleados(bd, catalogo);
  const repoProyectos = crearRepositorioProyectos(bd);
  const repoContratos = crearRepositorioContratos(bd);
  const repoMinutas = crearRepositorioMinutas(bd);
  const repoEntregas = crearRepositorioEntregas(bd);
  const repoInventario = crearRepositorioInventario(bd, catalogo);

  const casosProveedores = crearCasosProveedores({
    repo: crearRepositorioProveedores(bd, { tieneDocumentos: () => false }),
    transaccion, auditor, notificador,
  });

  const casosProyectos = crearCasosProyectos({
    repo: repoProyectos,
    tieneMinutas: repoMinutas.tieneProyecto,
    tieneGastos: () => false,
    hoyLocal: reloj.hoyLocal,
    transaccion, auditor, notificador,
  });

  const casosEmpleados = crearCasosEmpleados({
    repo: repoEmpleados,
    contratos: {
      empleadosContratados: repoContratos.empleadosContratados,
      empleadoContratado: repoContratos.empleadoContratado,
      tieneContratos: repoContratos.tieneContratos,
    },
    referencias: { tieneReferencias: () => false },
    equipamiento: /** @type {any} */ ({}),
    firmador,
    transaccion, auditor, notificador,
  });

  const casosInventario = crearCasosInventario({
    repo: repoInventario,
    asignaciones: {
      activasPorHerramienta: repoAsignaciones.herramientas.activasPorHerramienta,
      activas: (id) => repoAsignaciones.herramientas.activas(id, null),
      tieneActiva: repoAsignaciones.herramientas.tieneActiva,
      desvincular: repoAsignaciones.herramientas.desvincular,
      paginar: repoAsignaciones.herramientas.paginar,
    },
    devoluciones: { tieneProducto: repoDevoluciones.tieneProducto },
    entregasEpp: { tieneEpp: repoEntregas.epp.tieneEpp, conVencimiento: () => [] },
    preciosCompra: { lineasDeProducto: repoCompras.compras.lineasDeProducto },
    decimal,
    reloj: ahoraIso,
    firmador,
    transaccion, auditor, notificador,
  });

  const casosAsignaciones = crearCasosAsignaciones({
    repo: repoAsignaciones,
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    stock: casosInventario.stock,
    inventario: /** @type {any} */ ({}),
    costos: { costoPromedioCentavos: casosInventario.costos.costoPromedioCentavos },
    decimal,
    reloj: ahoraIso,
    firmador,
    transaccion, auditor, notificador,
  });

  const casosDevoluciones = crearCasosDevoluciones({
    repo: repoDevoluciones,
    compras: { obtener: () => null },
    inventario: /** @type {any} */ ({}),
    reloj: ahoraIso,
    transaccion, auditor, notificador,
  });

  const casosCompras = crearCasosCompras({
    repo: repoCompras,
    devoluciones: { tienePorCompra: repoDevoluciones.tienePorCompra },
    inventario: /** @type {any} */ ({}),
    costos: { recalcularPromedioEnTx: casosInventario.costos.recalcularCostoPromedioEnTx },
    decimal,
    reloj: ahoraIso,
    transaccion, auditor, notificador,
  });

  const casosOrdenesCompra = crearCasosOrdenesCompra({
    repo: crearRepositorioOrdenesCompra(bd),
    decimal,
    reloj: ahoraIso,
    transaccion, auditor, notificador,
  });

  const casosCatalogos = crearCasosCatalogos({
    repo: crearRepositorioCatalogos(bd),
    reloj: horaLocal,
    transaccion, auditor, notificador,
  });

  const casosContratos = crearCasosContratos({
    repo: repoContratos,
    empleados: { existe: (/** @type {number} */ id) => repoEmpleados.porId(id) != null },
    catalogos: {
      tipoPorId: casosCatalogos.consultas.tipoPorId,
      lineasMatriz: casosCatalogos.consultas.lineasMatriz,
      parametroVigente: casosCatalogos.consultas.parametroVigente,
    },
    decimal,
    reloj: ahoraIso,
    firmador,
    transaccion, auditor, notificador,
  });

  const casosMinutas = crearCasosMinutas({
    repo: repoMinutas,
    empleados: {
      porId: (/** @type {number} */ id) => {
        const e = repoEmpleados.porId(id);
        return e == null ? null : { id: e.id, nombre: e.nombre };
      },
      todos: () => repoEmpleados.todos().map((e) => ({ id: e.id, nombre: e.nombre })),
    },
    proyectos: { existe: (/** @type {number} */ id) => repoProyectos.porId(id) != null },
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    reloj: ahoraIso,
    firmador,
    transaccion, auditor, notificador,
  });

  const casosEntregas = crearCasosEntregas({
    repo: repoEntregas,
    empleados: { existe: (/** @type {number} */ id) => repoEmpleados.porId(id) != null },
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    stock: casosInventario.stock,
    reloj: ahoraIso,
    firmador,
    transaccion, auditor, notificador,
  });

  const casosUsuarios = crearCasosUsuarios({
    usuarios: crearRepositorioUsuarios(bd),
    revocarSesiones: () => {},
    hashear: async () => 'h',
    ahoraLocal: reloj.ahoraLocalIso,
    transaccion, auditor,
    passwordMin: 8,
  });

  const casosAuditoria = crearCasosAuditoria({
    repo: crearRepositorioAuditoria(bd),
    verificarCadena: () => ({ valida: true, total: 0, primerRoto: null, ultimoHash: '' }),
    transaccion, auditor,
  });

  return {
    sqlite,
    casos: {
      proveedores: casosProveedores,
      proyectos: casosProyectos,
      empleados: casosEmpleados,
      inventario: casosInventario,
      asignaciones: casosAsignaciones,
      devoluciones: casosDevoluciones,
      compras: casosCompras,
      ordenesCompra: casosOrdenesCompra,
      catalogos: casosCatalogos,
      contratos: casosContratos,
      minutas: casosMinutas,
      entregas: casosEntregas,
      usuarios: casosUsuarios,
      auditoria: casosAuditoria,
    },
    cerrar: () => sqlite.close(),
  };
};

/** @typedef {ReturnType<typeof crearMundoPaginado>['casos']} CasosPaginados */

/**
 * Registers the routes of every module in the world on the given ruta() registrar.
 * @param {import('../../src/plataforma/http/ruta.js').Ruta} ruta
 * @param {CasosPaginados} casos
 */
export const registrarModulos = (ruta, casos) => {
  registrarRutasProveedores(ruta, casos.proveedores);
  registrarRutasProyectos(ruta, casos.proyectos);
  registrarRutasEmpleados(ruta, casos.empleados);
  registrarRutasInventario(ruta, casos.inventario);
  registrarRutasAsignaciones(ruta, casos.asignaciones);
  registrarRutasDevoluciones(ruta, casos.devoluciones);
  registrarRutasCompras(ruta, casos.compras);
  registrarRutasOrdenesCompra(ruta, casos.ordenesCompra);
  registrarRutasCatalogos(ruta, casos.catalogos);
  registrarRutasContratos(ruta, casos.contratos);
  registrarRutasMinutas(ruta, casos.minutas);
  registrarRutasEntregas(ruta, casos.entregas);
  registrarRutasUsuarios(ruta, casos.usuarios);
  registrarRutasAuditoria(ruta, casos.auditoria);
};

/**
 * Starts the real app with those modules registered and lists every GET .../paginado route it
 * actually exposes, so the test never hardcodes a route the app does not answer.
 */
export const iniciarApiPaginada = async () => {
  const mundo = crearMundoPaginado();
  /** @type {string[]} */
  const rutasPaginado = [];
  const app = await iniciarAppPrueba({
    sesiones: { porAccess: (/** @type {string} */ token) => (token === TOKEN_PRUEBA ? SESION_ADMIN : null) },
    registrar: (ruta) => {
      /** @type {import('../../src/plataforma/http/ruta.js').Ruta} */
      const envolver = (def) => {
        if (def.metodo === 'GET' && def.path.endsWith('/paginado')) rutasPaginado.push(def.path);
        ruta(def);
      };
      registrarModulos(envolver, mundo.casos);
    },
  });
  return {
    url: app.url,
    rutasPaginado,
    /** @param {string} ruta */
    pedir: async (ruta) => {
      const res = await fetch(`${app.url}${ruta}`, { headers: { Authorization: `Bearer ${TOKEN_PRUEBA}` } });
      return { status: res.status, cuerpo: /** @type {any} */ (await res.json()) };
    },
    cerrar: async () => {
      await app.cerrar();
      mundo.cerrar();
    },
  };
};
