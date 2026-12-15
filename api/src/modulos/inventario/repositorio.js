// @ts-check
// Drizzle adapter for the inventory tables. Paged listings use the same whitelists as the Java
// *PersistenciaJpa adapters. Voided rows (C4) never leave this adapter: every read of movements
// and adjustments filters `anulado_en IS NULL`.
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  herramientas, materiales, consumibles, epp,
  movimientosHerramientas, movimientosMateriales, movimientosConsumibles, movimientosEpp,
  ajustes, lineasAjustes,
  costosHerramientas, costosMateriales, costosConsumibles, costosEpp,
} from '#plataforma/db/esquema/index.js';
import { paginar, validar } from '#plataforma/db/listados.js';
import { invalido } from '#nucleo/errores.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('#plataforma/db/listados.js').ConfigListado} ConfigListado */
/** @typedef {import('#nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */
/** @typedef {import('./dominio.js').Herramienta} Herramienta */
/** @typedef {import('./dominio.js').Material} Material */
/** @typedef {import('./dominio.js').Consumible} Consumible */
/** @typedef {import('./dominio.js').Epp} Epp */
/** @typedef {import('./dominio.js').Ajuste} Ajuste */
/** @typedef {import('./dominio.js').LineaAjuste} LineaAjuste */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */

/**
 * Schema introspection provided by main.js: asignaciones_herramientas belongs to a module not ported yet.
 * @typedef {{
 *   existeTabla: (tabla: string) => boolean,
 *   existeColumna: (tabla: string, columna: string) => boolean,
 * }} Catalogo
 */

// ---- Row <-> domain mappers ----

/** @param {typeof herramientas.$inferSelect} f @returns {Herramienta} */
const aHerramienta = (f) => ({
  id: f.id,
  nombre: f.nombre,
  marca: f.marca,
  codigo: f.codigo,
  descripcion: f.descripcion,
  fotoUrl: f.fotoUrl,
  cantidadTotal: f.cantidadTotal,
  cantidadDanada: f.cantidadDanada,
  cantidadPerdida: f.cantidadPerdida,
  ultimoCosto: f.ultimoCostoCentavos,
  stockMinimo: f.stockMinimo,
});

/** @param {import('./dominio.js').DatosHerramienta} d */
const filaHerramienta = (d) => ({
  nombre: d.nombre,
  marca: d.marca,
  codigo: d.codigo,
  descripcion: d.descripcion,
  fotoUrl: d.fotoUrl,
  cantidadTotal: d.cantidadTotal,
  cantidadDanada: d.cantidadDanada,
  cantidadPerdida: d.cantidadPerdida,
  ultimoCostoCentavos: d.ultimoCosto,
  stockMinimo: d.stockMinimo,
});

/** @param {typeof materiales.$inferSelect} f @returns {Material} */
const aMaterial = (f) => ({
  id: f.id,
  nombre: f.nombre,
  marca: f.marca,
  unidad: f.unidad,
  stock: f.stock,
  ultimoCosto: f.ultimoCostoCentavos,
  stockMinimo: f.stockMinimo,
  descripcion: f.descripcion,
  fotoUrl: f.fotoUrl,
});

/** @param {import('./dominio.js').DatosMaterial} d */
const filaMaterial = (d) => ({
  nombre: d.nombre,
  marca: d.marca,
  unidad: d.unidad,
  stock: d.stock,
  ultimoCostoCentavos: d.ultimoCosto,
  stockMinimo: d.stockMinimo,
  descripcion: d.descripcion,
  fotoUrl: d.fotoUrl,
});

/** @param {typeof consumibles.$inferSelect} f @returns {Consumible} */
const aConsumible = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  marca: f.marca,
  unidad: f.unidad,
  stock: f.stock,
  ultimoCosto: f.ultimoCostoCentavos,
  stockMinimo: f.stockMinimo,
  descripcion: f.descripcion,
  fotoUrl: f.fotoUrl,
});

/** @param {import('./dominio.js').DatosConsumible} d */
const filaConsumible = (d) => ({
  codigo: d.codigo,
  nombre: d.nombre,
  marca: d.marca,
  unidad: d.unidad,
  stock: d.stock,
  ultimoCostoCentavos: d.ultimoCosto,
  stockMinimo: d.stockMinimo,
  descripcion: d.descripcion,
  fotoUrl: d.fotoUrl,
});

/** @param {typeof epp.$inferSelect} f @returns {Epp} */
const aEpp = (f) => ({
  id: f.id,
  nombre: f.nombre,
  marca: f.marca,
  descripcion: f.descripcion,
  stock: f.stock,
  ultimoCosto: f.ultimoCostoCentavos,
  stockMinimo: f.stockMinimo,
  fechaVencimiento: f.fechaVencimiento,
  fotoUrl: f.fotoUrl,
});

/** @param {import('./dominio.js').DatosEpp} d */
const filaEpp = (d) => ({
  nombre: d.nombre,
  marca: d.marca,
  descripcion: d.descripcion,
  stock: d.stock,
  ultimoCostoCentavos: d.ultimoCosto,
  stockMinimo: d.stockMinimo,
  fechaVencimiento: d.fechaVencimiento,
  fotoUrl: d.fotoUrl,
});

// ---- Generic catalog repository ----

/**
 * @template P, D
 * @param {Bd} bd
 * @param {any} tabla Drizzle table with id/nombre/codigo columns
 * @param {(f: any) => P} aDominio
 * @param {(d: D) => Record<string, unknown>} aFila
 * @param {ConfigListado} listado
 * @param {string} tablaSql SQL name of `tabla`, as the cloud names it
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura
 * @returns {import('./casos-de-uso.js').RepoCatalogo<P, D> & {
 *   paginadoConBase: (c: ConsultaPaginada, base: import('drizzle-orm').SQL | undefined) => import('#nucleo/paginacion.js').Pagina<P>,
 * }}
 */
const crearRepoCatalogo = (bd, tabla, aDominio, aFila, listado, tablaSql, captura) => {
  /** @param {ConsultaPaginada} c @param {import('drizzle-orm').SQL | undefined} base */
  const paginado = (c, base) =>
    paginar(c, listado, {
      base,
      contar: (where) => bd.select({ n: count() }).from(tabla).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        bd.select().from(tabla).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    });

  return {
    todos: () => bd.select().from(tabla).orderBy(asc(tabla.id)).all().map(aDominio),

    paginar: (c) => paginado(c, undefined),

    porId: (id) => {
      const f = bd.select().from(tabla).where(eq(tabla.id, id)).get();
      return f ? aDominio(f) : null;
    },

    // Java contarPorNombre: lower(nombre) = lower(:nombre) and id <> :excluir (-1 when creating).
    existeNombre: (nombre, excluirId) =>
      !!bd.select({ id: tabla.id }).from(tabla)
        .where(and(sql`lower(${tabla.nombre}) = lower(${nombre})`, ne(tabla.id, excluirId ?? -1)))
        .get(),

    existeCodigo: (codigo) =>
      tabla.codigo ? !!bd.select({ id: tabla.id }).from(tabla).where(eq(tabla.codigo, codigo)).get() : false,

    insertar: (d) => {
      const f = bd.insert(tabla).values(aFila(d)).returning().get();
      captura.registrar({ tabla: tablaSql, op: 'alta', clave: { id: f.id }, fila: f });
      return aDominio(f);
    },

    actualizar: (id, d) => {
      const f = bd.update(tabla).set(aFila(d)).where(eq(tabla.id, id)).returning().get();
      if (f) captura.registrar({ tabla: tablaSql, op: 'cambio', clave: { id: f.id }, fila: f });
      return aDominio(f);
    },

    eliminar: (id) => {
      bd.delete(tabla).where(eq(tabla.id, id)).run();
      captura.registrar({ tabla: tablaSql, op: 'baja', clave: { id }, fila: null });
    },

    paginadoConBase: paginado,
  };
};

// ---- Paged listing whitelists (Java *PersistenciaJpa) ----

/** @type {ConfigListado} */
const LISTADO_HERRAMIENTAS = {
  campos: { marca: { columna: herramientas.marca, tipo: 'TEXTO_EXACTO' } },
  buscables: [herramientas.nombre, herramientas.codigo, herramientas.marca, herramientas.descripcion],
  ordenables: {
    id: herramientas.id,
    nombre: herramientas.nombre,
    codigo: herramientas.codigo,
    marca: herramientas.marca,
    cantidadTotal: herramientas.cantidadTotal,
    ultimoCosto: herramientas.ultimoCostoCentavos,
    stockMinimo: herramientas.stockMinimo,
  },
  ordenPorDefecto: 'id',
  id: herramientas.id,
};

/** @type {ConfigListado} */
const LISTADO_MATERIALES = {
  campos: {
    marca: { columna: materiales.marca, tipo: 'TEXTO_EXACTO' },
    unidad: { columna: materiales.unidad, tipo: 'TEXTO_EXACTO' },
  },
  buscables: [materiales.nombre, materiales.marca, materiales.descripcion],
  ordenables: {
    id: materiales.id,
    nombre: materiales.nombre,
    marca: materiales.marca,
    stock: materiales.stock,
    ultimoCosto: materiales.ultimoCostoCentavos,
    stockMinimo: materiales.stockMinimo,
  },
  ordenPorDefecto: 'id',
  id: materiales.id,
};

/** @type {ConfigListado} */
const LISTADO_CONSUMIBLES = {
  campos: {
    marca: { columna: consumibles.marca, tipo: 'TEXTO_EXACTO' },
    unidad: { columna: consumibles.unidad, tipo: 'TEXTO_EXACTO' },
  },
  buscables: [consumibles.codigo, consumibles.nombre, consumibles.marca, consumibles.descripcion],
  ordenables: {
    id: consumibles.id,
    codigo: consumibles.codigo,
    nombre: consumibles.nombre,
    marca: consumibles.marca,
    stock: consumibles.stock,
    ultimoCosto: consumibles.ultimoCostoCentavos,
    stockMinimo: consumibles.stockMinimo,
  },
  ordenPorDefecto: 'id',
  id: consumibles.id,
};

/** @type {ConfigListado} */
const LISTADO_EPP = {
  campos: { marca: { columna: epp.marca, tipo: 'TEXTO_EXACTO' } },
  buscables: [epp.nombre, epp.marca, epp.descripcion],
  ordenables: {
    id: epp.id,
    nombre: epp.nombre,
    marca: epp.marca,
    stock: epp.stock,
    ultimoCosto: epp.ultimoCostoCentavos,
    stockMinimo: epp.stockMinimo,
    fechaVencimiento: epp.fechaVencimiento,
  },
  ordenPorDefecto: 'id',
  id: epp.id,
};

/**
 * Java CAMPOS_MOVIMIENTOS / BUSCABLES_MOVIMIENTOS / ORDENABLES_MOVIMIENTOS (same for the four kinds).
 * fechaDesde/fechaHasta compare the raw value as text, like Java greaterThanOrEqualTo(fecha, v).
 * @param {any} tabla
 * @param {any} fk
 * @returns {ConfigListado}
 */
const listadoMovimientos = (tabla, fk) => ({
  campos: {
    recursoId: { columna: fk, tipo: 'ID' },
    tipo: { columna: tabla.tipo, tipo: 'TEXTO_EXACTO' },
    fechaDesde: { tipo: 'FECHA', predicado: (v) => sql`${tabla.fecha} >= ${v}` },
    fechaHasta: { tipo: 'FECHA', predicado: (v) => sql`${tabla.fecha} <= ${v}` },
  },
  buscables: [tabla.observacion],
  ordenables: { id: tabla.id, fecha: tabla.fecha, tipo: tabla.tipo, cantidad: tabla.cantidad },
  id: tabla.id,
  movimientos: true,
  fechaMovimiento: tabla.fecha,
});

// ---- Tools: `estado` filter (Java HerramientaPersistenciaJpa.filtroEstado) ----

const ESTADOS_HERRAMIENTA = ['asignadas', 'disponibles', 'danadas', 'perdidas'];

/**
 * Units currently assigned (sum of signed quantities of not-returned, not-voided assignments).
 * @param {Catalogo} catalogo
 */
const asignadasSql = (catalogo) => {
  if (!catalogo.existeTabla('asignaciones_herramientas')) return sql`0`;
  return catalogo.existeColumna('asignaciones_herramientas', 'anulado_en')
    ? sql`(SELECT COALESCE(SUM(a.cantidad), 0) FROM asignaciones_herramientas a WHERE a.herramienta_id = ${herramientas.id} AND a.devuelta = 0 AND a.anulado_en IS NULL)`
    : sql`(SELECT COALESCE(SUM(a.cantidad), 0) FROM asignaciones_herramientas a WHERE a.herramienta_id = ${herramientas.id} AND a.devuelta = 0)`;
};

/**
 * @param {string} estado
 * @param {Catalogo} catalogo
 */
const filtroEstado = (estado, catalogo) => {
  const total = sql`COALESCE(${herramientas.cantidadTotal}, 0)`;
  const danada = sql`COALESCE(${herramientas.cantidadDanada}, 0)`;
  const perdida = sql`COALESCE(${herramientas.cantidadPerdida}, 0)`;
  switch (estado) {
    case 'asignadas': return sql`${asignadasSql(catalogo)} > 0`;
    case 'disponibles': return sql`(${total} - ${danada} - ${perdida} - ${asignadasSql(catalogo)}) > 0`;
    case 'danadas': return sql`${danada} > 0`;
    default: return sql`${perdida} > 0`;
  }
};

// ---- Generic movement repository ----

/**
 * @template P
 * @param {Bd} bd
 * @param {any} tabla movements table
 * @param {any} fk product foreign-key column
 * @param {string} claveFk property name of fk in the Drizzle table (e.g. "herramientaId")
 * @param {any} tablaProducto
 * @param {(f: any) => P} aProducto
 * @param {string} tablaSql SQL name of `tabla`, as the cloud names it
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura
 * @returns {import('./casos-de-uso.js').RepoMovimientos<P>}
 */
const crearRepoMovimientos = (bd, tabla, fk, claveFk, tablaProducto, aProducto, tablaSql, captura) => {
  const LISTADO = listadoMovimientos(tabla, fk);
  const vigente = isNull(tabla.anuladoEn);

  /** @param {{ m: any, p: any }} f @returns {import('./dominio.js').Movimiento<P>} */
  const aDominio = ({ m, p }) => ({
    id: m.id,
    tipo: m.tipo,
    cantidad: m.cantidad,
    fecha: m.fecha,
    observacion: m.observacion,
    productoId: m[claveFk],
    producto: p ? aProducto(p) : null,
  });

  const consulta = () => bd.select({ m: tabla, p: tablaProducto }).from(tabla).leftJoin(tablaProducto, eq(fk, tablaProducto.id));

  /** @param {number} id */
  const leer = (id) => {
    const f = consulta().where(eq(tabla.id, id)).get();
    return f ? aDominio(f) : null;
  };

  return {
    // Java findByXIdOrderByFechaDesc
    porProducto: (productoId) =>
      consulta().where(and(eq(fk, productoId), vigente)).orderBy(desc(tabla.fecha), asc(tabla.id)).all().map(aDominio),

    // Java findAll (id order); the use case sorts by date afterwards.
    todos: () => consulta().where(vigente).orderBy(asc(tabla.id)).all().map(aDominio),

    paginar: (c) =>
      paginar(c, LISTADO, {
        base: vigente,
        contar: (where) => bd.select({ n: count() }).from(tabla).where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
      }),

    porId: (id) => {
      const f = consulta().where(and(eq(tabla.id, id), vigente)).get();
      return f ? aDominio(f) : null;
    },

    conEtiqueta: (productoId, etiqueta) =>
      consulta().where(and(eq(fk, productoId), eq(tabla.observacion, etiqueta), vigente))
        .orderBy(desc(tabla.fecha), asc(tabla.id)).all().map(aDominio),

    existeVigente: (productoId) => !!bd.select({ id: tabla.id }).from(tabla).where(and(eq(fk, productoId), vigente)).get(),

    // Weighted average replay: non-voided movements in (fecha, id) order.
    paraCosto: (productoId) =>
      bd.select({ id: tabla.id, tipo: tabla.tipo, cantidad: tabla.cantidad, fecha: tabla.fecha, observacion: tabla.observacion })
        .from(tabla).where(and(eq(fk, productoId), vigente)).orderBy(asc(tabla.fecha), asc(tabla.id)).all(),

    // Replay pruning: id of the last non-voided movement in the same (fecha, id) order.
    ultimoParaCosto: (productoId) =>
      bd.select({ id: tabla.id }).from(tabla).where(and(eq(fk, productoId), vigente))
        .orderBy(desc(tabla.fecha), desc(tabla.id)).limit(1).get()?.id ?? null,

    insertar: (productoId, d, anulacion) => {
      const fila = bd.insert(tabla).values({
        tipo: d.tipo,
        cantidad: d.cantidad,
        fecha: d.fecha,
        observacion: d.observacion,
        [claveFk]: productoId,
        anuladoEn: anulacion?.en ?? null,
        anuladoPor: anulacion?.por ?? null,
        motivoAnulacion: anulacion?.motivo ?? null,
      }).returning().get();
      captura.registrar({ tabla: tablaSql, op: 'alta', clave: { id: fila.id }, fila: fila });
      return /** @type {import('./dominio.js').Movimiento<P>} */ (leer(fila.id));
    },

    actualizar: (id, d) => {
      const f = bd.update(tabla).set({ tipo: d.tipo, cantidad: d.cantidad, fecha: d.fecha, observacion: d.observacion })
        .where(eq(tabla.id, id)).returning().get();
      if (f) captura.registrar({ tabla: tablaSql, op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {import('./dominio.js').Movimiento<P>} */ (leer(id));
    },

    anular: (id, a) => {
      const f = bd.update(tabla).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(tabla.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: tablaSql, op: 'cambio', clave: { id: f.id }, fila: f });
    },

    anularPorProducto: (productoId, a) => {
      // Bulk void: one cambio per affected row, with the resulting row image.
      const filas = /** @type {any[]} */ (bd.update(tabla).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(fk, productoId), vigente)).returning().all());
      for (const f of filas) {
        captura.registrar({ tabla: tablaSql, op: 'cambio', clave: { id: f.id }, fila: f });
      }
      return filas.length;
    },
  };
};

// ---- Adjustments ----

/** @param {typeof lineasAjustes.$inferSelect} f @returns {LineaAjuste} */
const aLinea = (f) => ({
  id: f.id,
  tipoMovimiento: f.tipoMovimiento,
  tipoProducto: f.tipoProducto,
  productoId: f.productoId,
  descripcion: f.descripcion,
  cantidad: f.cantidad,
  cantidadDisponible: f.cantidadDisponible,
});

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura
 * @returns {import('./casos-de-uso.js').RepoAjustes}
 */
const crearRepoAjustes = (bd, captura) => {
  const vigente = isNull(ajustes.anuladoEn);

  /** @param {(typeof ajustes.$inferSelect)[]} filas @returns {Ajuste[]} */
  const conLineas = (filas) => {
    if (filas.length === 0) return [];
    const lineas = bd.select().from(lineasAjustes)
      .where(inArray(lineasAjustes.ajusteId, filas.map((f) => f.id)))
      .orderBy(asc(lineasAjustes.id)).all();
    return filas.map((f) => ({
      id: f.id,
      fecha: f.fecha,
      observacion: f.observacion,
      motivo: f.motivo,
      lineas: lineas.filter((l) => l.ajusteId === f.id).map(aLinea),
    }));
  };

  /** @param {number} id */
  const porId = (id) => conLineas(bd.select().from(ajustes).where(and(eq(ajustes.id, id), vigente)).all())[0] ?? null;

  return {
    todos: () => conLineas(bd.select().from(ajustes).where(vigente).orderBy(asc(ajustes.id)).all()),

    porId,

    insertar: (d) => {
      const f = bd.insert(ajustes).values({ fecha: d.fecha, observacion: d.observacion, motivo: d.motivo })
        .returning().get();
      captura.registrar({ tabla: 'ajustes', op: 'alta', clave: { id: f.id }, fila: f });
      for (const l of d.lineas) {
        const linea = bd.insert(lineasAjustes).values({
          ajusteId: f.id,
          tipoMovimiento: l.tipoMovimiento,
          tipoProducto: l.tipoProducto,
          productoId: l.productoId,
          descripcion: l.descripcion,
          cantidad: l.cantidad,
          cantidadDisponible: l.cantidadDisponible,
        }).returning().get();
        captura.registrar({ tabla: 'lineas_ajustes', op: 'alta', clave: { id: linea.id }, fila: linea });
      }
      return /** @type {Ajuste} */ (porId(f.id));
    },

    anular: (id, a) => {
      const f = bd.update(ajustes).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(ajustes.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'ajustes', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    // Java LineaAjusteConsultaJpa.existsByTipoProductoAndProductoId (voided adjustments no longer count).
    tieneProducto: (tipo, productoId) =>
      !!bd.select({ id: lineasAjustes.id }).from(lineasAjustes)
        .innerJoin(ajustes, eq(ajustes.id, lineasAjustes.ajusteId))
        .where(and(eq(lineasAjustes.tipoProducto, tipo), eq(lineasAjustes.productoId, productoId), vigente))
        .get(),
  };
};

// ---- Weighted average cost (cents) ----

/** @type {Record<import('./dominio.js').TipoProducto, { tabla: any, tablaSql: string, fk: any, clave: string }>} */
const TABLAS_COSTO = {
  HERRAMIENTA: { tabla: costosHerramientas, tablaSql: 'costos_herramientas', fk: costosHerramientas.herramientaId, clave: 'herramientaId' },
  MATERIAL: { tabla: costosMateriales, tablaSql: 'costos_materiales', fk: costosMateriales.materialId, clave: 'materialId' },
  CONSUMIBLE: { tabla: costosConsumibles, tablaSql: 'costos_consumibles', fk: costosConsumibles.consumibleId, clave: 'consumibleId' },
  EPP: { tabla: costosEpp, tablaSql: 'costos_epp', fk: costosEpp.eppId, clave: 'eppId' },
};

/**
 * A product without a row has no average (null). The base is written only when the row is
 * created and never rewritten afterwards.
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura
 * @returns {import('./casos-de-uso.js').RepoCostos}
 */
const crearRepoCostos = (bd, captura) => ({
  leer: (tipo, productoId) => {
    const { tabla, fk } = TABLAS_COSTO[tipo];
    const f = bd.select({ promedio: tabla.costoPromedioCentavos, base: tabla.costoBaseCentavos }).from(tabla).where(eq(fk, productoId)).get();
    return f ? { promedioCentavos: f.promedio ?? null, baseCentavos: f.base ?? null } : null;
  },

  promedios: (tipo) => {
    const { tabla, fk } = TABLAS_COSTO[tipo];
    /** @type {{ id: number, promedio: number | null }[]} */
    const filas = bd.select({ id: fk, promedio: tabla.costoPromedioCentavos }).from(tabla).all();
    return new Map(filas.map((f) => [f.id, f.promedio ?? null]));
  },

  guardar: (tipo, productoId, promedioCentavos, actualizadoEn, baseNueva = null) => {
    const { tabla, tablaSql, fk, clave } = TABLAS_COSTO[tipo];
    bd.insert(tabla)
      .values({ [clave]: productoId, costoPromedioCentavos: promedioCentavos, costoBaseCentavos: baseNueva, actualizadoEn })
      .onConflictDoUpdate({ target: fk, set: { costoPromedioCentavos: promedioCentavos, actualizadoEn } })
      .run();
    // The upsert is one row image either way; the key is this product's cost row.
    const f = bd.select().from(tabla).where(eq(fk, productoId)).get();
    if (f) captura.registrar({ tabla: tablaSql, op: 'cambio', clave: { [clave]: productoId }, fila: f });
  },
});

// ---- Factory ----

/**
 * @param {Bd} bd
 * @param {Catalogo} catalogo
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioInventario}
 */
export const crearRepositorioInventario = (bd, catalogo, captura = CAPTURA_NULA) => {
  const repoHerramientas = crearRepoCatalogo(bd, herramientas, aHerramienta, filaHerramienta, LISTADO_HERRAMIENTAS, 'herramientas', captura);

  return {
    herramientas: {
      ...repoHerramientas,
      // Java: `estado` is removed from the filters, the rest is validated, then estado is checked.
      paginar: (c) => {
        const { estado, ...filtros } = c.filtros;
        const sinEstado = { ...c, filtros };
        validar(sinEstado, LISTADO_HERRAMIENTAS);
        if (estado != null && estado.trim() !== '') {
          if (!ESTADOS_HERRAMIENTA.includes(estado)) throw invalido(`Estado de herramienta no válido: ${estado}`);
          return repoHerramientas.paginadoConBase(sinEstado, filtroEstado(estado, catalogo));
        }
        return repoHerramientas.paginadoConBase(sinEstado, undefined);
      },
    },
    materiales: crearRepoCatalogo(bd, materiales, aMaterial, filaMaterial, LISTADO_MATERIALES, 'materiales', captura),
    consumibles: crearRepoCatalogo(bd, consumibles, aConsumible, filaConsumible, LISTADO_CONSUMIBLES, 'consumibles', captura),
    epp: crearRepoCatalogo(bd, epp, aEpp, filaEpp, LISTADO_EPP, 'epp', captura),
    movimientos: {
      HERRAMIENTA: crearRepoMovimientos(bd, movimientosHerramientas, movimientosHerramientas.herramientaId, 'herramientaId', herramientas, aHerramienta, 'movimientos_herramientas', captura),
      MATERIAL: crearRepoMovimientos(bd, movimientosMateriales, movimientosMateriales.materialId, 'materialId', materiales, aMaterial, 'movimientos_materiales', captura),
      CONSUMIBLE: crearRepoMovimientos(bd, movimientosConsumibles, movimientosConsumibles.consumibleId, 'consumibleId', consumibles, aConsumible, 'movimientos_consumibles', captura),
      EPP: crearRepoMovimientos(bd, movimientosEpp, movimientosEpp.eppId, 'eppId', epp, aEpp, 'movimientos_epp', captura),
    },
    ajustes: crearRepoAjustes(bd, captura),
    costos: crearRepoCostos(bd, captura),
  };
};
