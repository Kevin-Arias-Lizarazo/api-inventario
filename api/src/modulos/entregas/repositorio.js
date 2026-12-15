// @ts-check
// Drizzle adapter for PPE and clothing deliveries, joined with their employee and PPE (Java
// Mapeador). Paged listings use the Java EntregaEppPersistenciaJpa / EntregaRopaPersistenciaJpa
// whitelists. Voided rows (C4) never leave this adapter, except where a function says so.
import { and, asc, count, eq, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { entregasEpp, entregasRopa, empleados, epp } from '#plataforma/db/esquema/index.js';
import { paginar, validarRangoFechas } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').EntregaEpp} EntregaEpp */
/** @typedef {import('./dominio.js').EntregaRopa} EntregaRopa */
/** @typedef {import('./dominio.js').Empleado} Empleado */
/** @typedef {import('./dominio.js').Epp} Epp */

const ee = entregasEpp;
const er = entregasRopa;

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO_EPP = {
  campos: {
    empleadoId: { columna: ee.empleadoId, tipo: 'ID' },
    eppId: { columna: ee.eppId, tipo: 'ID' },
    fecha: { columna: ee.fecha, tipo: 'FECHA' },
    fechaDesde: { tipo: 'FECHA', predicado: (v) => gte(ee.fecha, v.trim()) },
    fechaHasta: { tipo: 'FECHA', predicado: (v) => lte(ee.fecha, v.trim()) },
  },
  buscables: [empleados.nombre, ee.observacion],
  ordenables: { id: ee.id, fecha: ee.fecha, fechaVencimiento: ee.fechaVencimiento, 'empleado.nombre': empleados.nombre },
  ordenPorDefecto: 'id',
  id: ee.id,
};

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO_ROPA = {
  campos: {
    empleadoId: { columna: er.empleadoId, tipo: 'ID' },
    fecha: { columna: er.fecha, tipo: 'FECHA' },
  },
  buscables: [empleados.nombre, er.observacion],
  ordenables: { id: er.id, fecha: er.fecha, 'empleado.nombre': empleados.nombre },
  ordenPorDefecto: 'id',
  id: er.id,
};

/** @param {typeof empleados.$inferSelect | null} e @returns {Empleado | null} */
const aEmpleado = (e) => (e ? {
  id: e.id, codigo: e.codigo, nombre: e.nombre, documento: e.documento, cargo: e.cargo, telefono: e.telefono,
  correo: e.correo, direccion: e.direccion, fechaIngreso: e.fechaIngreso, hojaVida: e.hojaVida, fotoUrl: e.fotoUrl,
} : null);

/** @param {typeof epp.$inferSelect | null} p @returns {Epp | null} */
const aEpp = (p) => (p ? {
  id: p.id, nombre: p.nombre, marca: p.marca, descripcion: p.descripcion, stock: p.stock, ultimoCosto: p.ultimoCostoCentavos,
  stockMinimo: p.stockMinimo, fechaVencimiento: p.fechaVencimiento, fotoUrl: p.fotoUrl,
} : null);

/**
 * @param {{ x: typeof ee.$inferSelect, e: typeof empleados.$inferSelect | null, p: typeof epp.$inferSelect | null }} f
 * @returns {EntregaEpp}
 */
const aEntregaEpp = ({ x, e, p }) => ({
  id: x.id, fecha: x.fecha, observacion: x.observacion, fotoUrl: x.fotoUrl, firmaUrl: x.firmaUrl,
  fechaVencimiento: x.fechaVencimiento, empleadoId: x.empleadoId, eppId: x.eppId, empleado: aEmpleado(e), epp: aEpp(p),
});

/**
 * @param {{ x: typeof er.$inferSelect, e: typeof empleados.$inferSelect | null }} f
 * @returns {EntregaRopa}
 */
const aEntregaRopa = ({ x, e }) => ({
  id: x.id, fecha: x.fecha, fotoUrl: x.fotoUrl, firmaUrl: x.firmaUrl, observacion: x.observacion,
  empleadoId: x.empleadoId, empleado: aEmpleado(e),
});

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura */
const crearRepoEpp = (bd, captura) => {
  const vigente = isNull(ee.anuladoEn);

  const consulta = () => bd.select({ x: ee, e: empleados, p: epp }).from(ee)
    .leftJoin(empleados, eq(ee.empleadoId, empleados.id))
    .leftJoin(epp, eq(ee.eppId, epp.id));

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(ee.id, id), vigente)).get();
    return f ? aEntregaEpp(f) : null;
  };

  return {
    todos: () => consulta().where(vigente).orderBy(asc(ee.id)).all().map(aEntregaEpp),

    /** Java validarRangoFechas runs before the field whitelist. @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => {
      validarRangoFechas(c);
      return paginar(c, LISTADO_EPP, {
        base: vigente,
        contar: (where) => bd.select({ n: count() }).from(ee).leftJoin(empleados, eq(ee.empleadoId, empleados.id))
          .where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aEntregaEpp),
      });
    },

    porId,

    /** @param {import('./dominio.js').DatosEntregaEpp} d */
    insertar: (d) => {
      const f = bd.insert(ee).values(d).returning().get();
      captura.registrar({ tabla: 'entregas_epp', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {EntregaEpp} */ (porId(f.id));
    },

    /** @param {number} id @param {import('./dominio.js').DatosEntregaEpp} d */
    actualizar: (id, d) => {
      const f = bd.update(ee).set(d).where(eq(ee.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'entregas_epp', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {EntregaEpp} */ (porId(id));
    },

    /** @param {number} id @param {import('./dominio.js').Anulacion} a */
    anular: (id, a) => {
      const f = bd.update(ee).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(eq(ee.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'entregas_epp', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    /** Catalog PPE row (inventory table) for the stock check. @param {number} id */
    eppPorId: (id) => aEpp(bd.select().from(epp).where(eq(epp.id, id)).get() ?? null),

    // ---- Cross-module reads ----

    /** Java existsByEppId (inventory deletion guard): voided deliveries do not count. @param {number} eppId */
    tieneEpp: (eppId) => !!bd.select({ id: ee.id }).from(ee).where(and(eq(ee.eppId, eppId), vigente)).get(),

    /** Employees' deletion guard: voided deliveries still count (they keep history). @param {number} empleadoId */
    tieneEmpleado: (empleadoId) => !!bd.select({ id: ee.id }).from(ee).where(and(eq(ee.empleadoId, empleadoId), vigente)).get(),

    /** Employee equipment view. @param {number} empleadoId */
    porEmpleado: (empleadoId) =>
      consulta().where(and(eq(ee.empleadoId, empleadoId), vigente)).orderBy(asc(ee.id)).all().map(aEntregaEpp),

    /** Inventory expiry alerts: non-voided deliveries with an expiry date. */
    conVencimiento: () =>
      consulta().where(and(isNotNull(ee.fechaVencimiento), vigente)).orderBy(asc(ee.id)).all().map(aEntregaEpp),
  };
};

/** @param {Bd} bd @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} captura */
const crearRepoRopa = (bd, captura) => {
  const vigente = isNull(er.anuladoEn);

  const consulta = () => bd.select({ x: er, e: empleados }).from(er)
    .leftJoin(empleados, eq(er.empleadoId, empleados.id));

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(er.id, id), vigente)).get();
    return f ? aEntregaRopa(f) : null;
  };

  return {
    todos: () => consulta().where(vigente).orderBy(asc(er.id)).all().map(aEntregaRopa),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_ROPA, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(er).leftJoin(empleados, eq(er.empleadoId, empleados.id))
        .where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aEntregaRopa),
    }),

    porId,

    /** @param {import('./dominio.js').DatosEntregaRopa} d */
    insertar: (d) => {
      const f = bd.insert(er).values(d).returning().get();
      captura.registrar({ tabla: 'entregas_ropa', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {EntregaRopa} */ (porId(f.id));
    },

    /** @param {number} id @param {import('./dominio.js').DatosEntregaRopa} d */
    actualizar: (id, d) => {
      const f = bd.update(er).set(d).where(eq(er.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'entregas_ropa', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {EntregaRopa} */ (porId(id));
    },

    /** @param {number} id @param {import('./dominio.js').Anulacion} a */
    anular: (id, a) => {
      const f = bd.update(er).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(eq(er.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'entregas_ropa', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    /** Employees' deletion guard: voided deliveries still count (they keep history). @param {number} empleadoId */
    tieneEmpleado: (empleadoId) => !!bd.select({ id: er.id }).from(er).where(and(eq(er.empleadoId, empleadoId), vigente)).get(),

    /** Employee equipment view. @param {number} empleadoId */
    porEmpleado: (empleadoId) =>
      consulta().where(and(eq(er.empleadoId, empleadoId), vigente)).orderBy(asc(er.id)).all().map(aEntregaRopa),
  };
};

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioEntregas}
 */
export const crearRepositorioEntregas = (bd, captura = CAPTURA_NULA) => ({ epp: crearRepoEpp(bd, captura), ropa: crearRepoRopa(bd, captura) });
