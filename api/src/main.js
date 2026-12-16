// @ts-check
// Composition root: config -> dependencies -> databases + migrations -> platform services ->
// modules (use cases wired with their ports) -> routes -> HTTP server.
// Modules never import each other; cross-module needs are wired here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarConfig, posturaSeguridad, ErrorConfiguracion } from '#config/index.js';
import { crearDependencias } from '#dependencias/index.js';
import { abrirBasesDeDatos } from '#plataforma/db/conexion.js';
import { migrar } from '#plataforma/db/migrador.js';
import { crearTransaccion } from '#plataforma/db/transaccion.js';
import { prepararBaseDeDatos, eventosRestauracion, ErrorArranque } from '#plataforma/db/arranque.js';
import { asegurarTriggersAuditoria } from '#plataforma/db/integridad.js';
import { crearBitacora, CONTEXTO_SISTEMA } from '#plataforma/auditoria/bitacora.js';
import { crearLogAccesos } from '#plataforma/auditoria/log-accesos.js';
import { crearSesiones } from '#plataforma/seguridad/sesiones.js';
import { crearIntentosLogin } from '#plataforma/seguridad/intentos-login.js';
import { crearCsrf } from '#plataforma/seguridad/csrf.js';
import { crearLimites } from '#plataforma/seguridad/limites.js';
import { crearSecretoRecuperacion } from '#plataforma/seguridad/secreto-recuperacion.js';
import { crearTokenInstalacion } from '#plataforma/seguridad/token-instalacion.js';
import { resolverSecretoFirma } from '#plataforma/seguridad/secreto-firma.js';
import { crearUrlsFirmadas } from '#plataforma/archivos/urls-firmadas.js';
import { crearArchivos, registrarRutasArchivos } from '#plataforma/archivos/subidas.js';
import { prepararDirTemporal } from '#plataforma/archivos/temporales.js';
import { crearCambios, registrarRutasCambios } from '#plataforma/cambios/sse.js';
import { crearRegistroRutas } from '#plataforma/http/ruta.js';
import { crearApp } from '#plataforma/http/app.js';

import { crearRepositorioUsuarios } from '#modulos/usuarios/repositorio.js';
import { crearCasosUsuarios } from '#modulos/usuarios/casos-de-uso.js';
import { registrarRutasUsuarios } from '#modulos/usuarios/rutas.js';
import { crearCasosAuth } from '#modulos/auth/casos-de-uso.js';
import { registrarRutasAuth } from '#modulos/auth/rutas.js';
import { crearCasosInstalacion } from '#modulos/instalacion/casos-de-uso.js';
import { registrarRutasInstalacion } from '#modulos/instalacion/rutas.js';
import { crearRepositorioProveedores } from '#modulos/proveedores/repositorio.js';
import { crearCasosProveedores } from '#modulos/proveedores/casos-de-uso.js';
import { registrarRutasProveedores } from '#modulos/proveedores/rutas.js';
import { crearRepositorioAuditoria } from '#modulos/auditoria/repositorio.js';
import { crearCasosAuditoria } from '#modulos/auditoria/casos-de-uso.js';
import { registrarRutasAuditoria } from '#modulos/auditoria/rutas.js';
import { crearRepositorioProyectos } from '#modulos/proyectos/repositorio.js';
import { crearCasosProyectos } from '#modulos/proyectos/casos-de-uso.js';
import { registrarRutasProyectos } from '#modulos/proyectos/rutas.js';
import { crearRepositorioEmpleados } from '#modulos/empleados/repositorio.js';
import { crearCasosEmpleados } from '#modulos/empleados/casos-de-uso.js';
import { registrarRutasEmpleados } from '#modulos/empleados/rutas.js';
import { crearRepositorioInventario } from '#modulos/inventario/repositorio.js';
import { crearCasosInventario } from '#modulos/inventario/casos-de-uso.js';
import { registrarRutasInventario } from '#modulos/inventario/rutas.js';
import { crearRepositorioAsignaciones } from '#modulos/asignaciones/repositorio.js';
import { crearCasosAsignaciones } from '#modulos/asignaciones/casos-de-uso.js';
import { registrarRutasAsignaciones } from '#modulos/asignaciones/rutas.js';
import { crearRepositorioDevoluciones } from '#modulos/devoluciones/repositorio.js';
import { crearCasosDevoluciones } from '#modulos/devoluciones/casos-de-uso.js';
import { registrarRutasDevoluciones } from '#modulos/devoluciones/rutas.js';
import { crearRepositorioCompras } from '#modulos/compras/repositorio.js';
import { crearCasosCompras } from '#modulos/compras/casos-de-uso.js';
import { registrarRutasCompras } from '#modulos/compras/rutas.js';
import { crearRepositorioOrdenesCompra } from '#modulos/ordenes-compra/repositorio.js';
import { crearCasosOrdenesCompra } from '#modulos/ordenes-compra/casos-de-uso.js';
import { registrarRutasOrdenesCompra } from '#modulos/ordenes-compra/rutas.js';
import { crearRepositorioCatalogos } from '#modulos/catalogos-prestaciones/repositorio.js';
import { crearCasosCatalogos } from '#modulos/catalogos-prestaciones/casos-de-uso.js';
import { registrarRutasCatalogos } from '#modulos/catalogos-prestaciones/rutas.js';
import { crearRepositorioContratos } from '#modulos/contratos/repositorio.js';
import { crearCasosContratos } from '#modulos/contratos/casos-de-uso.js';
import { registrarRutasContratos } from '#modulos/contratos/rutas.js';
import { crearRepositorioMinutas } from '#modulos/minutas/repositorio.js';
import { crearCasosMinutas } from '#modulos/minutas/casos-de-uso.js';
import { registrarRutasMinutas } from '#modulos/minutas/rutas.js';
import { crearRepositorioEntregas } from '#modulos/entregas/repositorio.js';
import { crearCasosEntregas } from '#modulos/entregas/casos-de-uso.js';
import { registrarRutasEntregas } from '#modulos/entregas/rutas.js';
import { aplicarRestauracionPendiente } from '#plataforma/db/respaldo.js';
import { validarInspeccion } from '#modulos/respaldo/dominio.js';
import { crearRepositorioRespaldo } from '#modulos/respaldo/repositorio.js';
import { crearCasosRespaldo } from '#modulos/respaldo/casos-de-uso.js';
import { registrarRutasRespaldo } from '#modulos/respaldo/rutas.js';
import { crearCasosImportacion } from '#modulos/importacion/casos-de-uso.js';
import { registrarRutasImportacion } from '#modulos/importacion/rutas.js';
import { crearRepositorioReportes } from '#modulos/reportes/repositorio.js';
import { crearCasosReportes } from '#modulos/reportes/casos-de-uso.js';
import { registrarRutasReportes } from '#modulos/reportes/rutas.js';
import { crearRepositorioBusqueda } from '#modulos/busqueda/repositorio.js';
import { crearCasosBusqueda } from '#modulos/busqueda/casos-de-uso.js';
import { registrarRutasBusqueda } from '#modulos/busqueda/rutas.js';
import { crearRepositorioDashboard } from '#modulos/dashboard/repositorio.js';
import { crearCasosDashboard } from '#modulos/dashboard/casos-de-uso.js';
import { registrarRutasDashboard } from '#modulos/dashboard/rutas.js';
import { crearRepositorioHistorial } from '#modulos/historial/repositorio.js';
import { crearCasosHistorial } from '#modulos/historial/casos-de-uso.js';
import { registrarRutasHistorial } from '#modulos/historial/rutas.js';
import { crearRepositorioGastosProyecto } from '#modulos/gastos-proyecto/repositorio.js';
import { crearCasosGastosProyecto } from '#modulos/gastos-proyecto/casos-de-uso.js';
import { registrarRutasGastosProyecto } from '#modulos/gastos-proyecto/rutas.js';
import { crearRepositorioDetalleProyecto } from '#modulos/detalle-proyecto/repositorio.js';
import { crearCasosDetalleProyecto } from '#modulos/detalle-proyecto/casos-de-uso.js';
import { registrarRutasDetalleProyecto } from '#modulos/detalle-proyecto/rutas.js';
import { crearRepositorioSistema } from '#modulos/sistema/repositorio.js';
import { crearCasosSistema } from '#modulos/sistema/casos-de-uso.js';
import { registrarRutasSistema } from '#modulos/sistema/rutas.js';
import { crearColaNube } from '#modulos/sincronizacion-nube/cola.js';
import { crearEncadenarNube } from '#modulos/sincronizacion-nube/encadenador.js';
import { crearEstadoEmisor } from '#modulos/sincronizacion-nube/estado.js';
import { crearCustodiaNube } from '#modulos/sincronizacion-nube/custodia.js';
import { crearEmisorNube } from '#modulos/sincronizacion-nube/emisor.js';
import { crearProcesoEmisor } from '#modulos/sincronizacion-nube/proceso.js';
import { crearCasosSincronizacion } from '#modulos/sincronizacion-nube/casos-de-uso.js';
import { registrarRutasSincronizacion, registrarRutasConfiguracionNube } from '#modulos/sincronizacion-nube/rutas.js';
import { crearCasosConfiguracion } from '#modulos/sincronizacion-nube/casos-configuracion.js';
import { crearCargaInicial } from '#modulos/sincronizacion-nube/carga-inicial.js';
import { crearPuertoCapturaCola } from '#modulos/sincronizacion-nube/puerto-captura.js';
import { readFileSync } from 'node:fs';
import { explicarErrorArranque } from '#plataforma/diagnostico-arranque.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR_MIGRACIONES = path.join(RAIZ, 'drizzle', 'principal');
const UN_DIA_MS = 24 * 60 * 60 * 1000;

const iniciar = async () => {
  const config = cargarConfig(process.env);
  const deps = crearDependencias(config);
  const log = deps.registro;

  // ---- Signing key (C10): SECRETO_FIRMA, else the one persisted in DATA_DIR (generated once).
  // The pre-C10 DATA_DIR/.secreto-firma is read only when the canonical file is absent. ----
  const firma = await resolverSecretoFirma({
    archivo: config.archivoSecretoFirma,
    desdeEntorno: config.secretoFirmaEntorno,
    archivoAnterior: config.archivoSecretoFirmaAnterior,
    aleatorio: deps.aleatorio,
    registro: log,
  });

  // ---- Temp folder (C18): DATA_DIR/tmp, 0700, emptied before any request can use it ----
  const restos = await prepararDirTemporal(config.dirTemporal);
  if (restos) log.info({ dir: config.dirTemporal, restos }, 'temp folder emptied');

  // ---- Pending restore (Java RestauracionPendiente): inspect and swap the file BEFORE opening
  // the database. C03: the same inspection as the upload path, against the live schema (or the
  // migrations only when the live database cannot be opened); an invalid staging is renamed to
  // restaurar-pendiente.rechazado-*.db and rejected after the database is open. C04a: the last
  // seq/hash of the replaced audit chain is read before the swap. ----
  const marcaTiempo = deps.reloj.ahoraLocalIso().replace(/\D/g, '').slice(0, 14);
  const restauracion = await aplicarRestauracionPendiente({
    rutaBd: config.rutaBd,
    dirBackups: config.dirBackups,
    marcaTiempo,
    sha256Archivo: deps.resumen.sha256Archivo,
    registro: log,
    dirMigraciones: DIR_MIGRACIONES,
    sha256: deps.resumen.sha256,
    validar: validarInspeccion,
  });

  // ---- Databases and migrations: checked copy before pending migrations (C30); a restored
  // database that cannot be migrated is replaced by the previous one and startup goes on (C03) ----
  const principal = await prepararBaseDeDatos({
    restauracion,
    rutaBd: config.rutaBd,
    dirBackups: config.dirBackups,
    dirMigraciones: DIR_MIGRACIONES,
    marcaTiempo,
    abrir: () => abrirBasesDeDatos(config),
    reloj: deps.reloj,
    registro: log,
  });
  const { bases, reversion } = principal;
  const aplicadas = [
    ...principal.aplicadas,
    ...migrar(bases.sqliteSesiones, path.join(RAIZ, 'drizzle', 'sesiones'), deps.reloj),
  ];
  if (aplicadas.length) log.info({ aplicadas }, 'migrations applied');

  // ---- Platform services ----
  const bitacora = crearBitacora({ bd: bases.bd, resumen: deps.resumen, reloj: deps.reloj, aleatorio: deps.aleatorio });
  /** @type {import('#nucleo/puertos.js').Auditor} */
  const auditor = { registrar: bitacora.registrar };

  // C03: the append-only triggers of auditoria always carry their canonical SQL (also after a
  // restore); a repair and its audit event share one transaction.
  const reparados = asegurarTriggersAuditoria(bases.sqlite, (r) => bitacora.registrar(CONTEXTO_SISTEMA, {
    accion: 'sistema.triggers_auditoria',
    entidad: { tipo: 'auditoria', id: null },
    despues: { triggers: r },
    motivo: 'Triggers de solo inserción de auditoria recreados al arrancar',
  }));
  if (reparados.length) log.warn({ reparados }, 'Se recrearon los triggers de solo inserción de auditoria');

  const sesiones = crearSesiones({ bdSesiones: bases.bdSesiones, resumen: deps.resumen, aleatorio: deps.aleatorio, reloj: deps.reloj });
  const cambios = crearCambios({ registro: log, sesionVigente: (id) => sesiones.vigentePorId(id) });

  // SSE channel and the transaction port with its transactional notifier (C16): notifications
  // issued inside a transaction go out once per resource after the outermost commit, never on
  // rollback. Modules receive `notificador`, never the SSE channel itself.
  // Sync capture (S3): every local transaction's captured writes go to the pending-changes
  // queue, whether or not the cloud sync is enabled; the queue holds them until activation.
  const colaNube = crearColaNube({
    ruta: config.rutaColaNube,
    reloj: deps.reloj,
    encadenar: crearEncadenarNube({ resumen: deps.resumen }),
  });
  const estadoEmisor = crearEstadoEmisor({
    ruta: path.join(path.dirname(config.rutaColaNube), 'emisor-estado.db'),
    reloj: deps.reloj,
  });
  const { transaccion, notificador } = crearTransaccion({
    sqlite: bases.sqlite,
    publicar: cambios.publicar,
    captura: crearPuertoCapturaCola(colaNube),
  });

  // Recorded on the database that stays: the restored one (backup.restaurar, with the last
  // seq/hash of the replaced chain, C04a), the current one after a rejected staging
  // (backup.restauracion_rechazada), or, after a rollback, the previous one
  // (backup.restauracion_fallida, C03). Every session is revoked only after a swap that stays.
  for (const evento of eventosRestauracion(restauracion, reversion)) {
    transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, evento));
  }
  if (restauracion?.aplicada && !reversion) sesiones.bloquearTodas();
  if (aplicadas.length) {
    transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, {
      accion: 'sistema.migracion',
      despues: principal.copiaMigracion ? { copiaPrevia: principal.copiaMigracion } : undefined,
      motivo: aplicadas.join(', '),
    }));
  }
  const intentos = crearIntentosLogin({ bd: bases.bd, reloj: deps.reloj });
  const csrf = crearCsrf({ secreto: firma.secreto, resumen: deps.resumen, aleatorio: deps.aleatorio });
  const limites = crearLimites({ bdSesiones: bases.bdSesiones, globalPorMinuto: config.limiteGlobalPorMinuto, authPorMinuto: config.limiteAuthPorMinuto });
  const logAccesos = crearLogAccesos({ dirLogs: config.dirLogs, reloj: deps.reloj, registro: log, retencionDias: config.logRetencionDias });
  const urls = crearUrlsFirmadas({ secreto: firma.secreto, resumen: deps.resumen, reloj: deps.reloj });
  const archivos = crearArchivos({ dirUploads: config.dirUploads, aleatorio: deps.aleatorio, urls, bitacora, transaccion });
  const secreto = crearSecretoRecuperacion({
    archivo: config.archivoSecreto, desdeEntorno: config.secretoRecuperacionEntorno,
    hasher: deps.hasher, resumen: deps.resumen, aleatorio: deps.aleatorio,
  });
  const tokenInstalacion = crearTokenInstalacion({ archivo: config.archivoTokenInstalacion, aleatorio: deps.aleatorio, resumen: deps.resumen, registro: log });
  await secreto.migrarArchivo();

  /** @type {Promise<string> | null} */
  let ficticio = null;
  const hashFicticio = () => (ficticio ??= deps.hasher.hash(deps.aleatorio.token(16)));

  // ---- Modules ----
  const repoUsuarios = crearRepositorioUsuarios(bases.bd);

  const casosUsuarios = crearCasosUsuarios({
    usuarios: repoUsuarios,
    revocarSesiones: (id) => sesiones.bloquearPorUsuario(id),
    hashear: deps.hasher.hash,
    ahoraLocal: deps.reloj.ahoraLocalIso,
    transaccion, auditor,
    passwordMin: config.passwordMin,
  });

  const casosAuth = crearCasosAuth({
    usuarios: repoUsuarios,
    sesiones,
    intentos,
    hasher: deps.hasher,
    secreto,
    hashFicticio,
    ahora: deps.reloj.ahora,
    ahoraLocal: deps.reloj.ahoraLocalIso,
    transaccion, auditor,
    passwordMin: config.passwordMin,
  });

  // ---- Backup / restore (also used by the installation restore) ----
  const casosRespaldo = crearCasosRespaldo({
    repo: crearRepositorioRespaldo({
      sqlite: bases.sqlite,
      rutaBd: config.rutaBd,
      dirBackups: config.dirBackups,
      dirMigraciones: DIR_MIGRACIONES,
      dirUploads: config.dirUploads,
      dirTemporal: config.dirTemporal,
      dirUploadsBackups: config.dirUploadsBackups,
      zip: deps.zip,
      escritorZip: deps.escritorZip,
      resumen: deps.resumen,
      aleatorio: deps.aleatorio,
    }),
    ahoraLocal: deps.reloj.ahoraLocalIso,
    transaccion, auditor,
  });

  const casosInstalacion = crearCasosInstalacion({
    usuarios: repoUsuarios,
    hashear: deps.hasher.hash,
    enteroHasta: deps.aleatorio.enteroHasta,
    secreto: { generar: secreto.generar, desdeEntorno: config.secretoRecuperacionEntorno !== '' },
    token: tokenInstalacion,
    // Java InstalacionAplicacion calls backup.restaurar(db) directly (raw messages, no wrapping).
    restaurarBd: (ruta, ctx) => casosRespaldo.restaurar(ruta, ctx),
    extraerUploads: async (zip) => {
      await deps.zip.extraer(zip, config.dirUploads, { maxEntradas: 20_000, maxBytes: 2 * 1024 * 1024 * 1024, maxRazon: 200 });
    },
    revocarTodasLasSesiones: () => sesiones.bloquearTodas(),
    ahoraLocal: deps.reloj.ahoraLocalIso,
    transaccion, auditor,
    passwordMin: config.passwordMin,
  });

  // Purchasing documents (compras module) are read by proveedores and devoluciones through ports.
  const repoCompras = crearRepositorioCompras(bases.bd);

  // Supplier deletion guard (Java existsByProveedorId). C6: the legacy invoices live inside the
  // purchases now. Voided documents no longer count, so deleting every document of a supplier
  // still lets it be deleted (Java).
  const casosProveedores = crearCasosProveedores({
    repo: crearRepositorioProveedores(bases.bd, {
      tieneDocumentos: (id) => repoCompras.compras.tieneProveedor(id),
    }),
    transaccion, auditor, notificador,
  });

  // Schema introspection still used by the empleados and inventario repositories.
  const existeTabla = (/** @type {string} */ t) =>
    !!bases.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const existeColumna = (/** @type {string} */ t, /** @type {string} */ c) =>
    !!bases.sqlite.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(t, c);

  // Repositories of ported modules that other modules read through ports.
  const repoAsignaciones = crearRepositorioAsignaciones(bases.bd);
  const repoDevoluciones = crearRepositorioDevoluciones(bases.bd);
  const repoEmpleados = crearRepositorioEmpleados(bases.bd, { existeTabla, existeColumna });
  const repoProyectos = crearRepositorioProyectos(bases.bd);
  const repoContratos = crearRepositorioContratos(bases.bd);
  const repoMinutas = crearRepositorioMinutas(bases.bd);
  const repoEntregas = crearRepositorioEntregas(bases.bd);

  // Non-voided minutas and project expenses referencing a project block its deletion
  // (a voided row no longer exists in Java; expenses are new and would be left orphaned).
  const repoGastosProyecto = crearRepositorioGastosProyecto(bases.bd);
  const casosProyectos = crearCasosProyectos({
    repo: repoProyectos,
    tieneMinutas: repoMinutas.tieneProyecto,
    tieneGastos: (id) => repoGastosProyecto.gastos.porProyecto(id).length > 0,
    hoyLocal: deps.reloj.hoyLocal,
    transaccion, auditor, notificador,
  });

  // "Contratado" = an ACTIVO, non-voided contract; voided contracts do not block deleting the employee.
  /** @type {import('#modulos/empleados/casos-de-uso.js').PuertoContratos} */
  const contratosEmpleado = {
    empleadosContratados: repoContratos.empleadosContratados,
    empleadoContratado: repoContratos.empleadoContratado,
    tieneContratos: repoContratos.tieneContratos,
  };

  // Equipment view: non-voided deliveries only.
  /** @type {import('#modulos/empleados/casos-de-uso.js').PuertoEquipamiento} */
  const equipamientoEmpleado = {
    entregasEpp: repoEntregas.epp.porEmpleado,
    entregasRopa: repoEntregas.ropa.porEmpleado,
    asignacionesHerramientas: (id) => repoAsignaciones.herramientas.porEmpleado(id).map((a) => ({
      id: a.id, lugar: a.lugar, fecha: a.fecha, devuelta: a.devuelta, fechaDevolucion: a.fechaDevolucion, cantidad: a.cantidad,
      herramienta: a.herramienta ? { ...a.herramienta, cantidadAsignada: null, cantidadDisponible: null } : null,
    })),
  };

  // Deletion guard: non-voided minutas, deliveries and tool assignments (a voided row never blocks, as in Java where it no longer exists).
  const casosEmpleados = crearCasosEmpleados({
    repo: repoEmpleados,
    contratos: contratosEmpleado,
    referencias: {
      tieneReferencias: (id) =>
        repoMinutas.tieneEmpleado(id) || repoEntregas.ropa.tieneEmpleado(id) || repoEntregas.epp.tieneEmpleado(id)
        || repoAsignaciones.herramientas.tieneEmpleado(id),
    },
    equipamiento: equipamientoEmpleado,
    firmador: urls,
    transaccion, auditor, notificador,
  });

  // ---- Inventory: cross-module ports ----
  // Tool assignments, purchase returns and PPE deliveries come from their real repositories.
  // Voided rows do not count.
  const repoAsigHerramientas = repoAsignaciones.herramientas;

  /** @type {import('#modulos/inventario/casos-de-uso.js').PuertoAsignacionesHerramientas} */
  const asignacionesHerramientas = {
    activasPorHerramienta: repoAsigHerramientas.activasPorHerramienta,
    activas: (id) => repoAsigHerramientas.activas(id, null),
    tieneActiva: repoAsigHerramientas.tieneActiva,
    desvincular: repoAsigHerramientas.desvincular,
    paginar: repoAsigHerramientas.paginar,
  };

  /** @type {import('#modulos/inventario/casos-de-uso.js').PuertoDevoluciones} */
  const devolucionesInventario = { tieneProducto: repoDevoluciones.tieneProducto };

  /** @type {import('#modulos/inventario/casos-de-uso.js').PuertoEntregasEpp} */
  const entregasEppInventario = {
    tieneEpp: repoEntregas.epp.tieneEpp,
    conVencimiento: () => repoEntregas.epp.conVencimiento().map((e) => ({
      id: e.id,
      fechaVencimiento: e.fechaVencimiento,
      epp: e.epp == null ? null : { nombre: e.epp.nombre },
      empleado: e.empleado == null ? null : { nombre: e.empleado.nombre },
    })),
  };

  const casosInventario = crearCasosInventario({
    repo: crearRepositorioInventario(bases.bd, { existeTabla, existeColumna }),
    asignaciones: asignacionesHerramientas,
    devoluciones: devolucionesInventario,
    entregasEpp: entregasEppInventario,
    // Weighted average replay: unit prices of the "Compra #id" ingresos (non-voided purchases).
    preciosCompra: { lineasDeProducto: repoCompras.compras.lineasDeProducto },
    decimal: deps.decimal,
    reloj: { ahoraIso: deps.reloj.ahoraIso, hoyLocal: deps.reloj.hoyLocal },
    firmador: urls,
    transaccion, auditor, notificador,
  });

  // ---- Administration: CSV import, PDF reports, global search, dashboard ----
  // Import rows go through the regular creation use cases (validation, audit, SSE) inside one
  // outer transaction, each row in its own savepoint; their SSE notifications are buffered and
  // published once per resource after the outer commit (C16).
  const casosImportacion = crearCasosImportacion({
    leerCsv: (texto) => deps.csv.leerConLineas(texto, { delimitador: ',' }),
    creadores: {
      proveedor: (cmd, ctx) => casosProveedores.crear(cmd, ctx),
      material: (cmd, ctx) => casosInventario.materiales.crear(cmd, ctx),
      consumible: (cmd, ctx) => casosInventario.consumibles.crear(cmd, ctx),
      epp: (cmd, ctx) => casosInventario.epp.crear(cmd, ctx),
    },
    sha256: deps.resumen.sha256,
    transaccion, auditor,
  });

  const casosReportes = crearCasosReportes({
    repo: crearRepositorioReportes(bases.bd),
    alertasReposicion: () => casosInventario.alertas.reposicion(),
    pdf: deps.pdf,
    decimal: deps.decimal,
  });

  const casosBusqueda = crearCasosBusqueda({ repo: crearRepositorioBusqueda(bases.bd) });

  const casosDashboard = crearCasosDashboard({
    repo: crearRepositorioDashboard(bases.bd),
    contarAlertasReposicion: () => casosInventario.alertas.reposicion().length,
    contarVencimientosEpp: (dias) => casosInventario.alertas.vencimientoEpp(dias).length,
    decimal: deps.decimal,
  });

  // ---- Personnel: benefit catalogs, contracts (+ simulator), minutas and deliveries ----
  const casosCatalogos = crearCasosCatalogos({
    repo: crearRepositorioCatalogos(bases.bd),
    reloj: { hoyLocal: deps.reloj.hoyLocal },
    transaccion, auditor, notificador,
  });

  /** @param {number} id */
  const empleadoExiste = (id) => repoEmpleados.porId(id) != null;

  const casosContratos = crearCasosContratos({
    repo: repoContratos,
    empleados: { existe: empleadoExiste },
    catalogos: {
      tipoPorId: casosCatalogos.consultas.tipoPorId,
      lineasMatriz: casosCatalogos.consultas.lineasMatriz,
      parametroVigente: casosCatalogos.consultas.parametroVigente,
    },
    decimal: deps.decimal,
    reloj: { ahoraIso: deps.reloj.ahoraIso, hoyLocal: deps.reloj.hoyLocal },
    firmador: urls,
    transaccion, auditor, notificador,
  });

  const casosMinutas = crearCasosMinutas({
    repo: repoMinutas,
    empleados: {
      porId: (id) => {
        const e = repoEmpleados.porId(id);
        return e == null ? null : { id: e.id, nombre: e.nombre };
      },
      todos: () => repoEmpleados.todos().map((e) => ({ id: e.id, nombre: e.nombre })),
    },
    proyectos: { existe: (id) => repoProyectos.porId(id) != null },
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    reloj: { ahoraIso: deps.reloj.ahoraIso },
    firmador: urls,
    transaccion, auditor, notificador,
  });

  // PPE deliveries move stock only through the inventory movement ports.
  const casosEntregas = crearCasosEntregas({
    repo: repoEntregas,
    empleados: { existe: empleadoExiste },
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    stock: {
      registrarMovimientoEnTx: casosInventario.stock.registrarMovimientoEnTx,
      anularConEtiquetaEnTx: casosInventario.stock.anularConEtiquetaEnTx,
    },
    reloj: { ahoraIso: deps.reloj.ahoraIso, hoyLocal: deps.reloj.hoyLocal },
    firmador: urls,
    transaccion, auditor, notificador,
  });

  // ---- Assignments and scans: stock through the inventory movement ports ----
  const casosAsignaciones = crearCasosAsignaciones({
    repo: repoAsignaciones,
    contratos: { empleadoContratado: repoContratos.empleadoContratado },
    stock: casosInventario.stock,
    inventario: {
      registrarMovimiento: (tipo, productoId, d, ctx) => casosInventario.movimientos[tipo].registrar(productoId, d, ctx),
      crearHerramientaConCodigo: (cmd, ctx) => casosInventario.herramientas.crearConCodigo(cmd, ctx),
      crearConsumibleConCodigo: (cmd, ctx) => casosInventario.consumibles.crearConCodigo(cmd, ctx),
    },
    // Cost snapshot of material/consumable assignments (weighted average at assignment time).
    costos: { costoPromedioCentavos: casosInventario.costos.costoPromedioCentavos },
    decimal: deps.decimal,
    reloj: { ahoraIso: deps.reloj.ahoraIso, hoyLocal: deps.reloj.hoyLocal },
    firmador: urls,
    transaccion, auditor, notificador,
  });

  // ---- Purchase returns: the purchase (non-voided) comes from the compras repository ----
  /** @type {import('#modulos/devoluciones/casos-de-uso.js').PuertoCompras} */
  const comprasDevoluciones = {
    obtener: (id) => {
      const compra = repoCompras.compras.porId(id);
      return compra == null ? null : {
        id: compra.id,
        lineas: compra.lineas.map((l) => ({ tipo: l.tipo, productoId: l.productoId, cantidad: l.cantidad })),
      };
    },
  };

  const casosDevoluciones = crearCasosDevoluciones({
    repo: repoDevoluciones,
    compras: comprasDevoluciones,
    inventario: {
      // Java DevolucionAplicacion.stockActual (obtener throws the inventory 404 messages).
      disponible: (tipo, id) => {
        switch (tipo) {
          case 'HERRAMIENTA': return casosInventario.herramientas.obtener(id).cantidadDisponible ?? 0;
          case 'MATERIAL': return casosInventario.materiales.obtener(id).stock ?? 0;
          case 'CONSUMIBLE': return Math.trunc(casosInventario.consumibles.obtener(id).stock ?? 0);
          default: return casosInventario.epp.obtener(id).stock ?? 0;
        }
      },
      registrarMovimientoEnTx: casosInventario.stock.registrarMovimientoEnTx,
      anularConEtiquetaEnTx: casosInventario.stock.anularConEtiquetaEnTx,
    },
    reloj: { ahoraIso: deps.reloj.ahoraIso },
    transaccion, auditor, notificador,
  });

  // ---- Purchases (= supplier invoices, C6) and their payments: stock and last cost through the inventory ports ----
  const casosCompras = crearCasosCompras({
    repo: repoCompras,
    devoluciones: { tienePorCompra: repoDevoluciones.tienePorCompra },
    inventario: {
      // Java validarProductos: herramientas/epps/consumibles/materiales.obtener (404 messages).
      verificarProducto: (tipo, id) => {
        switch (tipo) {
          case 'HERRAMIENTA': casosInventario.herramientas.obtener(id); return;
          case 'MATERIAL': casosInventario.materiales.obtener(id); return;
          case 'CONSUMIBLE': casosInventario.consumibles.obtener(id); return;
          default: casosInventario.epp.obtener(id);
        }
      },
      registrarMovimientoEnTx: casosInventario.stock.registrarMovimientoEnTx,
      anularConEtiquetaEnTx: casosInventario.stock.anularConEtiquetaEnTx,
      actualizarUltimoCostoEnTx: casosInventario.costos.actualizarUltimoCostoEnTx,
    },
    costos: { recalcularPromedioEnTx: casosInventario.costos.recalcularCostoPromedioEnTx },
    decimal: deps.decimal,
    reloj: { ahoraIso: deps.reloj.ahoraIso },
    transaccion, auditor, notificador,
  });

  const casosOrdenesCompra = crearCasosOrdenesCompra({
    repo: crearRepositorioOrdenesCompra(bases.bd),
    decimal: deps.decimal,
    reloj: { ahoraIso: deps.reloj.ahoraIso },
    transaccion, auditor, notificador,
  });

  // Read-only unified history of assignments and PPE deliveries.
  const casosHistorial = crearCasosHistorial({ repo: crearRepositorioHistorial(bases.bd) });

  // Project expenses (+ categories) and the read-only project detail (materials, labour, expenses).
  const casosGastosProyecto = crearCasosGastosProyecto({
    repo: repoGastosProyecto,
    reloj: { ahoraIso: deps.reloj.ahoraIso },
    transaccion, auditor, notificador,
  });
  const casosDetalleProyecto = crearCasosDetalleProyecto({ repo: crearRepositorioDetalleProyecto(bases.bd), decimal: deps.decimal });

  const casosAuditoria = crearCasosAuditoria({
    repo: crearRepositorioAuditoria(bases.bd),
    verificarCadena: bitacora.verificar,
    transaccion, auditor,
  });

  // ---- Routes ----
  const rutas = crearRegistroRutas({ csrf, registro: log, dirTemporal: config.dirTemporal });
  // Sync URL configuration routes exist ALWAYS: the operator must be able to set the cloud URL
  // (and learn that a restart is needed) before NUBE_URL/env ever makes the emitter block exist.
  registrarRutasConfiguracionNube(rutas.ruta, crearCasosConfiguracion({
    archivoUrl: config.archivoUrlNube,
    urlEntorno: config.nubeUrlEntorno,
    urlEfectiva: config.nubeUrl,
  }));
  registrarRutasArchivos(rutas.ruta, archivos);
  registrarRutasCambios(rutas.ruta, cambios, sesiones);
  // Cloud sync module (S6-S8): routes exist whenever the cloud base URL is configured, so the
  // operator can activate before enabling the 5 s emitter (NUBE_SYNC_HABILITADA).
  let procesoEmisor = null;
  if (config.nubeUrl && deps.clienteNube) {
    const emisorNube = crearEmisorNube({
      cola: colaNube,
      cliente: deps.clienteNube,
      estado: estadoEmisor,
      reloj: deps.reloj,
      registro: log,
    });
    const casosSincronizacion = crearCasosSincronizacion({
      cliente: deps.clienteNube,
      custodia: crearCustodiaNube({ archivoCredencial: config.archivoCredencialNube, aleatorio: deps.aleatorio }),
      cola: colaNube,
      estado: estadoEmisor,
      emisor: emisorNube,
      reloj: deps.reloj,
      cargaInicial: crearCargaInicial({ bd: bases.bd, cola: colaNube }),
    });
    procesoEmisor = crearProcesoEmisor({
      habilitada: config.nubeSyncHabilitada,
      emisor: emisorNube,
      estado: estadoEmisor,
      cliente: deps.clienteNube,
      reloj: deps.reloj,
      registro: log,
    });
    registrarRutasSincronizacion(rutas.ruta, casosSincronizacion);
  }
  registrarRutasAuth(rutas.ruta, casosAuth, csrf);
  registrarRutasUsuarios(rutas.ruta, casosUsuarios);
  registrarRutasInstalacion(rutas.ruta, casosInstalacion);
  registrarRutasProveedores(rutas.ruta, casosProveedores);
  registrarRutasAuditoria(rutas.ruta, casosAuditoria);
  registrarRutasProyectos(rutas.ruta, casosProyectos);
  registrarRutasEmpleados(rutas.ruta, casosEmpleados);
  registrarRutasInventario(rutas.ruta, casosInventario);
  registrarRutasAsignaciones(rutas.ruta, casosAsignaciones);
  registrarRutasDevoluciones(rutas.ruta, casosDevoluciones);
  registrarRutasCompras(rutas.ruta, casosCompras);
  registrarRutasOrdenesCompra(rutas.ruta, casosOrdenesCompra);
  registrarRutasCatalogos(rutas.ruta, casosCatalogos);
  registrarRutasContratos(rutas.ruta, casosContratos);
  registrarRutasMinutas(rutas.ruta, casosMinutas);
  registrarRutasEntregas(rutas.ruta, casosEntregas);
  registrarRutasRespaldo(rutas.ruta, casosRespaldo);
  registrarRutasImportacion(rutas.ruta, casosImportacion);
  registrarRutasReportes(rutas.ruta, casosReportes);
  registrarRutasBusqueda(rutas.ruta, casosBusqueda);
  registrarRutasDashboard(rutas.ruta, casosDashboard);
  registrarRutasHistorial(rutas.ruta, casosHistorial);
  registrarRutasGastosProyecto(rutas.ruta, casosGastosProyecto);
  registrarRutasDetalleProyecto(rutas.ruta, casosDetalleProyecto);

  // ---- Operator diagnostics (additive endpoint /api/sistema/estado) ----
  let proxySinConfigurar = false;
  const casosSistema = crearCasosSistema({
    repo: crearRepositorioSistema({ dirDatos: config.dirDatos, rutaBd: config.rutaBd, dirBackups: config.dirBackups }),
    version: String(JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version ?? 'desconocida'),
    iniciadoEn: deps.reloj.ahora(),
    ahora: deps.reloj.ahora,
    instalacionPendiente: () => casosInstalacion.pendiente(),
    // After a rollback (C03) the swap did not stay: report the failure, not "aplicada".
    ultimaRestauracion: reversion
      ? { aplicada: false, motivo: reversion.error }
      : restauracion ? { aplicada: restauracion.aplicada, motivo: restauracion.motivo } : null,
    // Posture only: never the key, the proxy addresses or the origins themselves.
    seguridad: () => ({ ...posturaSeguridad(config), proxySinConfigurar }),
  });
  registrarRutasSistema(rutas.ruta, casosSistema);

  const app = crearApp({
    config, deps, sesiones, limites, logAccesos, rutas,
    alProxySinConfigurar: () => { proxySinConfigurar = true; },
  });

  // ---- Startup and periodic tasks ----
  if (casosInstalacion.pendiente()) await tokenInstalacion.emitir(config.tokenInstalacionFijo);

  const mantenimiento = () => {
    try {
      const barridas = sesiones.barrer();
      if (barridas.length) {
        transaccion(() => bitacora.registrar(CONTEXTO_SISTEMA, { accion: 'sesiones.barrido', motivo: `Barrido diario: ${barridas.length} sesiones finalizadas` }));
      }
      intentos.purgar();
      limites.purgar();
      void logAccesos.purgar();
    } catch (err) {
      log.error({ err }, 'maintenance failed');
    }
  };
  mantenimiento();
  const temporizador = setInterval(mantenimiento, UN_DIA_MS);
  temporizador.unref();

  const servidor = app.listen(config.puerto, config.host, () => {
    log.info({ puerto: config.puerto, rutas: rutas.definiciones.length }, 'API listening');
  });
  servidor.on('error', (err) => {
    // Listen failures (port in use, permission) are emitted, not thrown: explain and exit.
    console.error(explicarErrorArranque(err));
    console.error(err);
    process.exit(1);
  });
  servidor.headersTimeout = 30_000;
  servidor.requestTimeout = 120_000;

  const detener = (/** @type {string} */ senal) => {
    log.info({ senal }, 'shutting down');
    clearInterval(temporizador);
    if (procesoEmisor) procesoEmisor.detener();
    cambios.cerrar();
    colaNube.cerrar();
    servidor.close(() => {
      bases.cerrar();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => detener('SIGTERM'));
  process.on('SIGINT', () => detener('SIGINT'));
};

iniciar().catch((err) => {
  // Config errors and migration failures abort startup. Configuration problems are for the
  // operator: only their Spanish message (no stack trace, no values).
  if (err instanceof ErrorConfiguracion) {
    console.error(err.message);
    process.exit(1);
  }
  // Startup problems (e.g. no safety copy before migrating, C30) are for the operator too.
  if (err instanceof ErrorArranque) {
    console.error(err.message);
    process.exit(1);
  }
  console.error(explicarErrorArranque(err));
  console.error(err);
  process.exit(1);
});
