// @ts-check
// Drizzle adapter for tool/material/consumable assignments plus the catalog lookups they need
// (employees, projects, tools, materials, consumables; by id and by scan code). Paged listings
// use the same whitelists as the Java *PersistenciaJpa adapters. Voided rows (C4) never leave
// this adapter, except where a function says so.
import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import {
  asignacionesHerramientas, asignacionesMateriales, asignacionesConsumibles,
  empleados, proyectos, herramientas, materiales, consumibles,
} from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('#plataforma/db/listados.js').ConfigListado} ConfigListado */
/** @typedef {import('./dominio.js').Empleado} Empleado */
/** @typedef {import('./dominio.js').Proyecto} Proyecto */
/** @typedef {import('./dominio.js').Herramienta} Herramienta */
/** @typedef {import('./dominio.js').Material} Material */
/** @typedef {import('./dominio.js').Consumible} Consumible */
/** @typedef {import('./dominio.js').AsignacionHerramienta} AsignacionHerramienta */
/** @typedef {import('./dominio.js').AsignacionMaterial} AsignacionMaterial */
/** @typedef {import('./dominio.js').AsignacionConsumible} AsignacionConsumible */

// ---- Catalog row mappers (Java Mapeador) ----

/** @param {typeof empleados.$inferSelect | null} f @returns {Empleado | null} */
const aEmpleado = (f) => (f ? {
  id: f.id, codigo: f.codigo, nombre: f.nombre, documento: f.documento, cargo: f.cargo, telefono: f.telefono,
  correo: f.correo, direccion: f.direccion, fechaIngreso: f.fechaIngreso, hojaVida: f.hojaVida, fotoUrl: f.fotoUrl,
} : null);

/** @param {typeof proyectos.$inferSelect | null} f @returns {Proyecto | null} */
const aProyecto = (f) => (f ? {
  id: f.id, codigo: f.codigo, nombre: f.nombre, cliente: f.cliente, ubicacion: f.ubicacion,
  descripcion: f.descripcion, fechaInicio: f.fechaInicio, fechaFin: f.fechaFin, estado: f.estado,
} : null);

/** @param {typeof herramientas.$inferSelect | null} f @returns {Herramienta | null} */
const aHerramienta = (f) => (f ? {
  id: f.id, nombre: f.nombre, marca: f.marca, codigo: f.codigo, descripcion: f.descripcion, fotoUrl: f.fotoUrl,
  cantidadTotal: f.cantidadTotal, cantidadDanada: f.cantidadDanada, cantidadPerdida: f.cantidadPerdida,
  ultimoCosto: f.ultimoCostoCentavos, stockMinimo: f.stockMinimo,
} : null);

/** @param {typeof materiales.$inferSelect | null} f @returns {Material | null} */
const aMaterial = (f) => (f ? {
  id: f.id, nombre: f.nombre, marca: f.marca, unidad: f.unidad, stock: f.stock, ultimoCosto: f.ultimoCostoCentavos,
  stockMinimo: f.stockMinimo, descripcion: f.descripcion, fotoUrl: f.fotoUrl,
} : null);

/** @param {typeof consumibles.$inferSelect | null} f @returns {Consumible | null} */
const aConsumible = (f) => (f ? {
  id: f.id, codigo: f.codigo, nombre: f.nombre, marca: f.marca, unidad: f.unidad, stock: f.stock,
  ultimoCosto: f.ultimoCostoCentavos, stockMinimo: f.stockMinimo, descripcion: f.descripcion, fotoUrl: f.fotoUrl,
} : null);

// ---- Paged listing whitelists (Java *PersistenciaJpa CAMPOS / BUSCABLES / ORDENABLES) ----

const ah = asignacionesHerramientas;
const am = asignacionesMateriales;
const ac = asignacionesConsumibles;

/** @type {ConfigListado} */
const LISTADO_HERRAMIENTAS = {
  campos: {
    herramientaId: { columna: ah.herramientaId, tipo: 'ID' },
    empleadoId: { columna: ah.empleadoId, tipo: 'ID' },
    fecha: { columna: ah.fecha, tipo: 'FECHA' },
    devuelta: { columna: ah.devuelta, tipo: 'BOOLEANO' },
  },
  buscables: [empleados.nombre, ah.lugar],
  ordenables: { id: ah.id, fecha: ah.fecha, devuelta: ah.devuelta, 'empleado.nombre': empleados.nombre },
  ordenPorDefecto: 'id',
  id: ah.id,
};

/** @type {ConfigListado} */
const LISTADO_MATERIALES = {
  campos: {
    materialId: { columna: am.materialId, tipo: 'ID' },
    proyectoId: { columna: am.proyectoId, tipo: 'ID' },
    fecha: { columna: am.fecha, tipo: 'FECHA' },
  },
  buscables: [am.observacion],
  ordenables: { id: am.id, fecha: am.fecha, 'proyecto.nombre': proyectos.nombre },
  ordenPorDefecto: 'id',
  id: am.id,
};

/** @type {ConfigListado} */
const LISTADO_CONSUMIBLES = {
  campos: {
    consumibleId: { columna: ac.consumibleId, tipo: 'ID' },
    proyectoId: { columna: ac.proyectoId, tipo: 'ID' },
    fecha: { columna: ac.fecha, tipo: 'FECHA' },
  },
  buscables: [ac.observacion],
  ordenables: { id: ac.id, fecha: ac.fecha, 'proyecto.nombre': proyectos.nombre },
  ordenPorDefecto: 'id',
  id: ac.id,
};

// ---- Tool assignments ----

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura */
const crearRepoHerramientas = (bd, captura) => {
  const vigente = isNull(ah.anuladoEn);
  const activa = and(eq(ah.devuelta, false), vigente);

  const consulta = () => bd.select({ a: ah, e: empleados, h: herramientas }).from(ah)
    .leftJoin(empleados, eq(ah.empleadoId, empleados.id))
    .leftJoin(herramientas, eq(ah.herramientaId, herramientas.id));

  /** @param {{ a: typeof ah.$inferSelect, e: any, h: any }} f @returns {AsignacionHerramienta} */
  const aDominio = ({ a, e, h }) => ({
    id: a.id, lugar: a.lugar, fecha: a.fecha, devuelta: a.devuelta, fechaDevolucion: a.fechaDevolucion,
    cantidad: a.cantidad, empleadoId: a.empleadoId, herramientaId: a.herramientaId,
    empleado: aEmpleado(e), herramienta: aHerramienta(h),
  });

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(ah.id, id), vigente)).get();
    return f ? aDominio(f) : null;
  };

  /** @param {import('./dominio.js').DatosAsignacionHerramienta} d */
  const aFila = (d) => ({
    lugar: d.lugar, fecha: d.fecha, devuelta: d.devuelta, fechaDevolucion: d.fechaDevolucion,
    cantidad: d.cantidad, empleadoId: d.empleadoId, herramientaId: d.herramientaId,
  });

  return {
    todos: () => consulta().where(vigente).orderBy(asc(ah.id)).all().map(aDominio),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_HERRAMIENTAS, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(ah).leftJoin(empleados, eq(ah.empleadoId, empleados.id)).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) => consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

    porId,

    /** @param {import('./dominio.js').DatosAsignacionHerramienta} d */
    insertar: (d) => {
      const f = bd.insert(ah).values(aFila(d)).returning().get();
      captura.registrar({ tabla: 'asignaciones_herramientas', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionHerramienta} */ (porId(f.id));
    },

    /** @param {number} id @param {import('./dominio.js').DatosAsignacionHerramienta} d */
    actualizar: (id, d) => {
      const f = bd.update(ah).set(aFila(d)).where(eq(ah.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_herramientas', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionHerramienta} */ (porId(id));
    },

    /** @param {number} id @param {import('./dominio.js').Anulacion} a */
    anular: (id, a) => {
      const f = bd.update(ah).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(ah.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_herramientas', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    /**
     * Java contarAsignacionesActivas: sum of quantities of not-returned rows (id <> excluir).
     * @param {number} herramientaId
     * @param {number | null} excluirId
     */
    activas: (herramientaId, excluirId) =>
      Number(bd.select({ n: sql`COALESCE(SUM(${ah.cantidad}), 0)` }).from(ah)
        .where(and(eq(ah.herramientaId, herramientaId), activa, ne(ah.id, excluirId ?? -1))).get()?.n ?? 0),

    /** Java activasParaDevolucion: open rows of the employee and tool, oldest first. @param {number} empleadoId @param {number} herramientaId */
    activasMasAntiguas: (empleadoId, herramientaId) =>
      consulta().where(and(eq(ah.empleadoId, empleadoId), eq(ah.herramientaId, herramientaId), activa)).orderBy(asc(ah.id)).all().map(aDominio),

    // ---- Used by other modules through main.js ----

    /** Java contarAsignacionesActivasPorHerramienta. @returns {Map<number, number>} */
    activasPorHerramienta: () => new Map(
      bd.select({ id: ah.herramientaId, n: sql`COALESCE(SUM(${ah.cantidad}), 0)` }).from(ah)
        .where(and(sql`${ah.herramientaId} IS NOT NULL`, activa)).groupBy(ah.herramientaId).all()
        .map((f) => /** @type {[number, number]} */ ([Number(f.id), Number(f.n)])),
    ),

    /** Java existsByHerramientaIdAndDevueltaFalse. @param {number} herramientaId */
    tieneActiva: (herramientaId) => !!bd.select({ id: ah.id }).from(ah).where(and(eq(ah.herramientaId, herramientaId), activa)).get(),

    /** Java desvincularHerramienta: every row of the tool (voided ones too) loses the link. @param {number} herramientaId */
    desvincular: (herramientaId) => {
      const filas = bd.update(ah).set({ herramientaId: null }).where(eq(ah.herramientaId, herramientaId)).returning().all();
      for (const f of filas) {
        captura.registrar({ tabla: 'asignaciones_herramientas', op: 'cambio', clave: { id: f.id }, fila: f });
      }
    },

    /** Employee equipment view (not voided, id order). @param {number} empleadoId */
    porEmpleado: (empleadoId) => consulta().where(and(eq(ah.empleadoId, empleadoId), vigente)).orderBy(asc(ah.id)).all().map(aDominio),

    /** Java existsByEmpleadoId: voided rows still count as references. @param {number} empleadoId */
    tieneEmpleado: (empleadoId) => !!bd.select({ id: ah.id }).from(ah).where(and(eq(ah.empleadoId, empleadoId), vigente)).get(),
  };
};

// ---- Material and consumable assignments (to projects) ----

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura */
const crearRepoMateriales = (bd, captura) => {
  const vigente = isNull(am.anuladoEn);
  const consulta = () => bd.select({ a: am, m: materiales, p: proyectos }).from(am)
    .leftJoin(materiales, eq(am.materialId, materiales.id))
    .leftJoin(proyectos, eq(am.proyectoId, proyectos.id));

  /** @param {{ a: typeof am.$inferSelect, m: any, p: any }} f @returns {AsignacionMaterial} */
  const aDominio = ({ a, m, p }) => ({
    id: a.id, cantidad: a.cantidad, fecha: a.fecha, observacion: a.observacion, movimientoId: a.movimientoId,
    materialId: a.materialId, proyectoId: a.proyectoId, costoUnitarioCentavos: a.costoUnitarioCentavos,
    material: aMaterial(m), proyecto: aProyecto(p),
  });

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(am.id, id), vigente)).get();
    return f ? aDominio(f) : null;
  };

  /** @param {import('./dominio.js').DatosAsignacionMaterial} d */
  const aFila = (d) => ({
    cantidad: d.cantidad, fecha: d.fecha, observacion: d.observacion, movimientoId: d.movimientoId,
    materialId: d.materialId, proyectoId: d.proyectoId,
    // Snapshot written only when given (undefined keeps the stored one).
    ...(d.costoUnitarioCentavos === undefined ? {} : { costoUnitarioCentavos: d.costoUnitarioCentavos }),
  });

  return {
    todos: () => consulta().where(vigente).orderBy(asc(am.id)).all().map(aDominio),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_MATERIALES, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(am).leftJoin(proyectos, eq(am.proyectoId, proyectos.id)).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) => consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

    porId,

    /** @param {import('./dominio.js').DatosAsignacionMaterial} d */
    insertar: (d) => {
      const f = bd.insert(am).values(aFila(d)).returning().get();
      captura.registrar({ tabla: 'asignaciones_materiales', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionMaterial} */ (porId(f.id));
    },

    /** @param {number} id @param {import('./dominio.js').DatosAsignacionMaterial} d */
    actualizar: (id, d) => {
      const f = bd.update(am).set(aFila(d)).where(eq(am.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_materiales', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionMaterial} */ (porId(id));
    },

    /** @param {number} id @param {import('./dominio.js').Anulacion} a */
    anular: (id, a) => {
      const f = bd.update(am).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(am.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_materiales', op: 'cambio', clave: { id: f.id }, fila: f });
    },
  };
};

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura */
const crearRepoConsumibles = (bd, captura) => {
  const vigente = isNull(ac.anuladoEn);
  const consulta = () => bd.select({ a: ac, c: consumibles, p: proyectos }).from(ac)
    .leftJoin(consumibles, eq(ac.consumibleId, consumibles.id))
    .leftJoin(proyectos, eq(ac.proyectoId, proyectos.id));

  /** @param {{ a: typeof ac.$inferSelect, c: any, p: any }} f @returns {AsignacionConsumible} */
  const aDominio = ({ a, c, p }) => ({
    id: a.id, cantidad: a.cantidad, fecha: a.fecha, observacion: a.observacion,
    consumibleId: a.consumibleId, proyectoId: a.proyectoId, costoUnitarioCentavos: a.costoUnitarioCentavos,
    consumible: aConsumible(c), proyecto: aProyecto(p),
  });

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(ac.id, id), vigente)).get();
    return f ? aDominio(f) : null;
  };

  /** @param {import('./dominio.js').DatosAsignacionConsumible} d */
  const aFila = (d) => ({
    cantidad: d.cantidad, fecha: d.fecha, observacion: d.observacion, consumibleId: d.consumibleId, proyectoId: d.proyectoId,
    // Snapshot written only when given (undefined keeps the stored one).
    ...(d.costoUnitarioCentavos === undefined ? {} : { costoUnitarioCentavos: d.costoUnitarioCentavos }),
  });

  return {
    todos: () => consulta().where(vigente).orderBy(asc(ac.id)).all().map(aDominio),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_CONSUMIBLES, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(ac).leftJoin(proyectos, eq(ac.proyectoId, proyectos.id)).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) => consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

    porId,

    /** @param {import('./dominio.js').DatosAsignacionConsumible} d */
    insertar: (d) => {
      const f = bd.insert(ac).values(aFila(d)).returning().get();
      captura.registrar({ tabla: 'asignaciones_consumibles', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionConsumible} */ (porId(f.id));
    },

    /** @param {number} id @param {import('./dominio.js').DatosAsignacionConsumible} d */
    actualizar: (id, d) => {
      const f = bd.update(ac).set(aFila(d)).where(eq(ac.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_consumibles', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {AsignacionConsumible} */ (porId(id));
    },

    /** @param {number} id @param {import('./dominio.js').Anulacion} a */
    anular: (id, a) => {
      const f = bd.update(ac).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(ac.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'asignaciones_consumibles', op: 'cambio', clave: { id: f.id }, fila: f });
    },
  };
};

// ---- Catalog lookups (Java *Persistencia.obtener / obtenerPorCodigo / existePorCodigo) ----

/**
 * @param {Bd} bd
 * @returns {import('./casos-de-uso.js').RepoCatalogos}
 */
const crearRepoCatalogos = (bd) => ({
  empleado: (id) => aEmpleado(bd.select().from(empleados).where(eq(empleados.id, id)).get() ?? null),
  empleadoPorCodigo: (codigo) => aEmpleado(bd.select().from(empleados).where(eq(empleados.codigo, codigo)).orderBy(asc(empleados.id)).get() ?? null),
  proyecto: (id) => aProyecto(bd.select().from(proyectos).where(eq(proyectos.id, id)).get() ?? null),
  proyectoPorCodigo: (codigo) => aProyecto(bd.select().from(proyectos).where(eq(proyectos.codigo, codigo)).orderBy(asc(proyectos.id)).get() ?? null),
  herramienta: (id) => aHerramienta(bd.select().from(herramientas).where(eq(herramientas.id, id)).get() ?? null),
  herramientaPorCodigo: (codigo) => aHerramienta(bd.select().from(herramientas).where(eq(herramientas.codigo, codigo)).orderBy(asc(herramientas.id)).get() ?? null),
  material: (id) => aMaterial(bd.select().from(materiales).where(eq(materiales.id, id)).get() ?? null),
  consumible: (id) => aConsumible(bd.select().from(consumibles).where(eq(consumibles.id, id)).get() ?? null),
  consumiblePorCodigo: (codigo) => aConsumible(bd.select().from(consumibles).where(eq(consumibles.codigo, codigo)).orderBy(asc(consumibles.id)).get() ?? null),
});

// ---- Factory ----

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura] */
export const crearRepositorioAsignaciones = (bd, captura = CAPTURA_NULA) => ({
  herramientas: crearRepoHerramientas(bd, captura),
  materiales: crearRepoMateriales(bd, captura),
  consumibles: crearRepoConsumibles(bd, captura),
  catalogos: crearRepoCatalogos(bd),
});

/** @typedef {ReturnType<typeof crearRepositorioAsignaciones>} RepositorioAsignacionesDrizzle */
