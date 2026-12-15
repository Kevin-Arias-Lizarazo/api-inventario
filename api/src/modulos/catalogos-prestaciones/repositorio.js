// @ts-check
// Drizzle adapter for the benefit catalogs (tipos_contrato, prestaciones, tipo_contrato_prestacion,
// parametros_legales). Paged listings use the same whitelists as the Java *PersistenciaJpa
// adapters. Name/code uniqueness is case-insensitive like Spring Data *IgnoreCase on SQLite.
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { tiposContrato, prestaciones, tipoContratoPrestacion, parametrosLegales } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('#plataforma/db/listados.js').ConfigListado} ConfigListado */
/** @typedef {import('./dominio.js').TipoContrato} TipoContrato */
/** @typedef {import('./dominio.js').Prestacion} Prestacion */
/** @typedef {import('./dominio.js').RelacionMatriz} RelacionMatriz */
/** @typedef {import('./dominio.js').LineaMatriz} LineaMatriz */
/** @typedef {import('./dominio.js').ParametroLegal} ParametroLegal */

const tc = tiposContrato;
const pr = prestaciones;
const mx = tipoContratoPrestacion;
const pl = parametrosLegales;

/** @param {typeof tc.$inferSelect} f @returns {TipoContrato} */
const aTipo = (f) => ({
  id: f.id, nombre: f.nombre, descripcion: f.descripcion, activo: f.activo, codigo: f.codigo, categoria: f.categoria,
});

/** @param {typeof pr.$inferSelect} f @returns {Prestacion} */
const aPrestacion = (f) => ({
  id: f.id, nombre: f.nombre, tipo: f.tipo, obligatoria: f.obligatoria, activo: f.activo, codigo: f.codigo,
  categoria: f.categoria, quienPaga: f.quienPaga, porcentaje: f.porcentaje, valorBase: f.valorBaseCentavos,
});

/** @param {import('./dominio.js').DatosPrestacion} d */
const filaPrestacion = ({ valorBase, ...resto }) => ({ ...resto, valorBaseCentavos: valorBase });

/** @param {typeof mx.$inferSelect} f @returns {RelacionMatriz} */
const aRelacion = (f) => ({
  id: f.id, tipoContratoId: f.tipoContratoId, prestacionId: f.prestacionId, aplica: f.aplica,
  obligatoria: f.obligatoria, porcentajeOverride: f.porcentajeOverride,
});

/** @param {typeof pl.$inferSelect} f @returns {ParametroLegal} */
const aParametro = (f) => ({
  id: f.id, anio: f.anio, smlmv: f.smlmvCentavos, auxilioTransporte: f.auxilioTransporteCentavos,
  porcentajeSalud: f.porcentajeSalud, porcentajePension: f.porcentajePension, porcentajeArl: f.porcentajeArl,
  porcentajeCaja: f.porcentajeCaja, porcentajeSena: f.porcentajeSena, porcentajeIcbf: f.porcentajeIcbf,
  umbralAuxilioTransporteSmmlv: f.umbralAuxilioTransporteSmmlv,
  exencionParafiscalesTrabajadores: f.exencionParafiscalesTrabajadores,
});

/** @param {import('./dominio.js').DatosParametro} d */
const filaParametro = ({ smlmv, auxilioTransporte, ...resto }) => ({ ...resto, smlmvCentavos: smlmv, auxilioTransporteCentavos: auxilioTransporte });

// Java TipoContratoPersistenciaJpa (the active() specification is the paged base condition).
/** @type {ConfigListado} */
const LISTADO_TIPOS = {
  campos: { activo: { columna: tc.activo, tipo: 'BOOLEANO' } },
  buscables: [tc.nombre, tc.descripcion],
  ordenables: { id: tc.id, nombre: tc.nombre },
  ordenPorDefecto: 'id',
  id: tc.id,
};

/** @type {ConfigListado} */
const LISTADO_PRESTACIONES = {
  campos: {
    tipo: { columna: pr.tipo, tipo: 'TEXTO_EXACTO' },
    obligatoria: { columna: pr.obligatoria, tipo: 'BOOLEANO' },
    activo: { columna: pr.activo, tipo: 'BOOLEANO' },
  },
  buscables: [pr.nombre],
  ordenables: { id: pr.id, nombre: pr.nombre, tipo: pr.tipo },
  ordenPorDefecto: 'id',
  id: pr.id,
};

/**
 * Case-insensitive equality with an optional excluded id (Spring *IgnoreCase / *IgnoreCaseAndIdNot).
 * @param {import('drizzle-orm').Column} columna
 * @param {import('drizzle-orm').Column} id
 * @param {string} valor
 * @param {number | null} excluirId
 */
const igualSinMayusculas = (columna, id, valor, excluirId) =>
  and(sql`upper(${columna}) = upper(${valor})`, excluirId == null ? undefined : ne(/** @type {any} */ (id), excluirId));

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioCatalogos}
 */
export const crearRepositorioCatalogos = (bd, captura = CAPTURA_NULA) => {
  const activo = eq(tc.activo, true);

  const tipos = {
    /** Only active (non soft-dropped) types are listed (Java D5). */
    activos: () => bd.select().from(tc).where(activo).orderBy(asc(tc.id)).all().map(aTipo),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_TIPOS, {
      base: activo,
      contar: (where) => bd.select({ n: count() }).from(tc).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        bd.select().from(tc).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aTipo),
    }),

    /** @param {number} id */
    porId: (id) => {
      const f = bd.select().from(tc).where(eq(tc.id, id)).get();
      return f ? aTipo(f) : null;
    },

    /** @param {string} nombre @param {number | null} excluirId */
    existeNombre: (nombre, excluirId) =>
      !!bd.select({ id: tc.id }).from(tc).where(igualSinMayusculas(tc.nombre, tc.id, nombre, excluirId)).get(),

    /** @param {string} codigo @param {number | null} excluirId */
    existeCodigo: (codigo, excluirId) =>
      !!bd.select({ id: tc.id }).from(tc).where(igualSinMayusculas(tc.codigo, tc.id, codigo, excluirId)).get(),

    /** @param {import('./dominio.js').DatosTipoContrato} d */
    insertar: (d) => {
      const f = bd.insert(tc).values(d).returning().get();
      captura.registrar({ tabla: 'tipos_contrato', op: 'alta', clave: { id: f.id }, fila: f });
      return aTipo(f);
    },

    /** @param {number} id @param {import('./dominio.js').DatosTipoContrato} d */
    actualizar: (id, d) => {
      const f = bd.update(tc).set(d).where(eq(tc.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'tipos_contrato', op: 'cambio', clave: { id: f.id }, fila: f });
      return aTipo(f);
    },

    /** @param {number} id */
    eliminar: (id) => {
      bd.delete(tc).where(eq(tc.id, id)).run();
      captura.registrar({ tabla: 'tipos_contrato', op: 'baja', clave: { id }, fila: null });
    },
  };

  const listaPrestaciones = {
    todas: () => bd.select().from(pr).orderBy(asc(pr.id)).all().map(aPrestacion),

    /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
    paginar: (c) => paginar(c, LISTADO_PRESTACIONES, {
      contar: (where) => bd.select({ n: count() }).from(pr).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        bd.select().from(pr).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aPrestacion),
    }),

    /** Java findByTipoContratoId: the benefits linked to a type through the matrix. @param {number} tipoContratoId */
    porTipoContrato: (tipoContratoId) =>
      bd.select({ p: pr }).from(pr).innerJoin(mx, eq(mx.prestacionId, pr.id))
        .where(eq(mx.tipoContratoId, tipoContratoId)).orderBy(asc(mx.id)).all().map((f) => aPrestacion(f.p)),

    /** @param {number} id */
    porId: (id) => {
      const f = bd.select().from(pr).where(eq(pr.id, id)).get();
      return f ? aPrestacion(f) : null;
    },

    /** @param {string} nombre @param {number | null} excluirId */
    existeNombre: (nombre, excluirId) =>
      !!bd.select({ id: pr.id }).from(pr).where(igualSinMayusculas(pr.nombre, pr.id, nombre, excluirId)).get(),

    /** @param {string} codigo @param {number | null} excluirId */
    existeCodigo: (codigo, excluirId) =>
      !!bd.select({ id: pr.id }).from(pr).where(igualSinMayusculas(pr.codigo, pr.id, codigo, excluirId)).get(),

    /** @param {import('./dominio.js').DatosPrestacion} d */
    insertar: (d) => {
      const f = bd.insert(pr).values(filaPrestacion(d)).returning().get();
      captura.registrar({ tabla: 'prestaciones', op: 'alta', clave: { id: f.id }, fila: f });
      return aPrestacion(f);
    },

    /** @param {number} id @param {import('./dominio.js').DatosPrestacion} d */
    actualizar: (id, d) => {
      const f = bd.update(pr).set(filaPrestacion(d)).where(eq(pr.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'prestaciones', op: 'cambio', clave: { id: f.id }, fila: f });
      return aPrestacion(f);
    },

    /** @param {number} id */
    eliminar: (id) => {
      bd.delete(pr).where(eq(pr.id, id)).run();
      captura.registrar({ tabla: 'prestaciones', op: 'baja', clave: { id }, fila: null });
    },
  };

  const matriz = {
    todas: () => bd.select().from(mx).orderBy(asc(mx.id)).all().map(aRelacion),

    /** @param {number} tipoContratoId */
    porTipoContrato: (tipoContratoId) =>
      bd.select().from(mx).where(eq(mx.tipoContratoId, tipoContratoId)).orderBy(asc(mx.id)).all().map(aRelacion),

    /**
     * Java listarPorTipoConDetalle: matrix rows of a type joined with their benefit (LineaMatriz).
     * @param {number} tipoContratoId
     * @returns {LineaMatriz[]}
     */
    lineasConDetalle: (tipoContratoId) =>
      bd.select({ m: mx, p: pr }).from(mx).leftJoin(pr, eq(mx.prestacionId, pr.id))
        .where(eq(mx.tipoContratoId, tipoContratoId)).orderBy(asc(mx.id)).all()
        .map(({ m, p }) => ({
          id: m.id, tipoContratoId: m.tipoContratoId, prestacionId: m.prestacionId, aplica: m.aplica,
          obligatoria: m.obligatoria, porcentajeOverride: m.porcentajeOverride,
          nombre: p?.nombre ?? null, codigo: p?.codigo ?? null, categoria: p?.categoria ?? null, tipo: p?.tipo ?? null,
          quienPaga: p?.quienPaga ?? null, porcentaje: p?.porcentaje ?? null, valorBase: p?.valorBaseCentavos ?? null,
        })),

    /** @param {number} id */
    porId: (id) => {
      const f = bd.select().from(mx).where(eq(mx.id, id)).get();
      return f ? aRelacion(f) : null;
    },

    /** @param {number} tipoContratoId @param {number} prestacionId */
    existePar: (tipoContratoId, prestacionId) =>
      !!bd.select({ id: mx.id }).from(mx)
        .where(and(eq(mx.tipoContratoId, tipoContratoId), eq(mx.prestacionId, prestacionId))).get(),

    /** @param {import('./dominio.js').DatosRelacion} d */
    insertar: (d) => {
      const f = bd.insert(mx).values(d).returning().get();
      captura.registrar({ tabla: 'tipo_contrato_prestacion', op: 'alta', clave: { id: f.id }, fila: f });
      return aRelacion(f);
    },

    /** @param {number} id @param {import('./dominio.js').DatosRelacion} d */
    actualizar: (id, d) => {
      const f = bd.update(mx).set(d).where(eq(mx.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'tipo_contrato_prestacion', op: 'cambio', clave: { id: f.id }, fila: f });
      return aRelacion(f);
    },

    /** @param {number} id */
    eliminar: (id) => {
      bd.delete(mx).where(eq(mx.id, id)).run();
      captura.registrar({ tabla: 'tipo_contrato_prestacion', op: 'baja', clave: { id }, fila: null });
    },
  };

  const parametros = {
    todos: () => bd.select().from(pl).orderBy(asc(pl.id)).all().map(aParametro),

    /** @param {number} id */
    porId: (id) => {
      const f = bd.select().from(pl).where(eq(pl.id, id)).get();
      return f ? aParametro(f) : null;
    },

    /** @param {number} anio */
    porAnio: (anio) => {
      const f = bd.select().from(pl).where(eq(pl.anio, anio)).get();
      return f ? aParametro(f) : null;
    },

    /** @param {number} anio */
    existeAnio: (anio) => !!bd.select({ id: pl.id }).from(pl).where(eq(pl.anio, anio)).get(),

    /** @param {import('./dominio.js').DatosParametro} d */
    insertar: (d) => {
      const f = bd.insert(pl).values(filaParametro(d)).returning().get();
      captura.registrar({ tabla: 'parametros_legales', op: 'alta', clave: { id: f.id }, fila: f });
      return aParametro(f);
    },

    /** @param {number} id @param {import('./dominio.js').DatosParametro} d */
    actualizar: (id, d) => {
      const f = bd.update(pl).set(filaParametro(d)).where(eq(pl.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'parametros_legales', op: 'cambio', clave: { id: f.id }, fila: f });
      return aParametro(f);
    },

    /** @param {number} id */
    eliminar: (id) => {
      bd.delete(pl).where(eq(pl.id, id)).run();
      captura.registrar({ tabla: 'parametros_legales', op: 'baja', clave: { id }, fila: null });
    },
  };

  return { tipos, prestaciones: listaPrestaciones, matriz, parametros };
};
