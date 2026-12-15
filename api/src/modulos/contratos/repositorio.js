// @ts-check
// Drizzle adapter for contracts, their calculated snapshot and extras. Contracts are joined with
// their employee and contract type (Java Mapeador). Paged listing uses the Java
// ContratoPersistenciaJpa whitelists. Voided rows (C4) never leave this adapter, except where a
// function says so.
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import {
  contratos, contratoPrestacionCalculada, contratoPrestacionExtra, empleados, tiposContrato,
} from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').Contrato} Contrato */
/** @typedef {import('./dominio.js').PrestacionCalculada} PrestacionCalculada */
/** @typedef {import('./dominio.js').PrestacionExtra} PrestacionExtra */

const ct = contratos;
const cc = contratoPrestacionCalculada;
const cx = contratoPrestacionExtra;

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {
    estado: { columna: ct.estado, tipo: 'TEXTO_EXACTO' },
    empleadoId: { columna: ct.empleadoId, tipo: 'ID' },
    tipoContratoId: { columna: ct.tipoContratoId, tipo: 'ID' },
  },
  buscables: [empleados.nombre],
  ordenables: {
    id: ct.id, fechaInicio: ct.fechaInicio, fechaFin: ct.fechaFin, estado: ct.estado,
    remuneracionMensual: ct.remuneracionMensualCentavos, 'empleado.nombre': empleados.nombre,
  },
  ordenPorDefecto: 'id',
  id: ct.id,
};

/** @param {{ c: typeof ct.$inferSelect, e: typeof empleados.$inferSelect | null, t: typeof tiposContrato.$inferSelect | null }} f @returns {Contrato} */
const aDominio = ({ c, e, t }) => ({
  id: c.id,
  fechaInicio: c.fechaInicio,
  fechaFin: c.fechaFin,
  estado: c.estado,
  empleadoId: c.empleadoId,
  tipoContratoId: c.tipoContratoId,
  remuneracionMensual: c.remuneracionMensualCentavos,
  faseAprendizaje: c.faseAprendizaje,
  empleado: e ? {
    id: e.id, codigo: e.codigo, nombre: e.nombre, documento: e.documento, cargo: e.cargo, telefono: e.telefono,
    correo: e.correo, direccion: e.direccion, fechaIngreso: e.fechaIngreso, hojaVida: e.hojaVida, fotoUrl: e.fotoUrl,
  } : null,
  tipoContrato: t ? {
    id: t.id, nombre: t.nombre, descripcion: t.descripcion, activo: t.activo, codigo: t.codigo, categoria: t.categoria,
  } : null,
});

/** @param {typeof cc.$inferSelect} f @returns {PrestacionCalculada} */
const aCalculada = (f) => ({
  id: f.id, contratoId: f.contratoId, concepto: f.concepto, tipo: f.tipo, quienPaga: f.quienPaga, base: f.baseCentavos,
  porcentaje: f.porcentaje, valorMensual: f.valorMensualCentavos, valorAnual: f.valorAnualCentavos, obligatoria: f.obligatoria,
  fechaCalculo: f.fechaCalculo,
});

/** @param {typeof cx.$inferSelect} f @returns {PrestacionExtra} */
const aExtra = (f) => ({
  id: f.id, contratoId: f.contratoId, concepto: f.concepto, tipo: f.tipo, valor: f.valorCentavos, fecha: f.fecha,
  vigenciaDesde: f.vigenciaDesde, vigenciaHasta: f.vigenciaHasta, observacion: f.observacion,
});

/** @param {import('./dominio.js').DatosContrato} d */
const filaContrato = ({ remuneracionMensual, ...resto }) => ({ ...resto, remuneracionMensualCentavos: remuneracionMensual });

/** @param {import('./dominio.js').DatosCalculada} d */
const filaCalculada = ({ base, valorMensual, valorAnual, ...resto }) =>
  ({ ...resto, baseCentavos: base, valorMensualCentavos: valorMensual, valorAnualCentavos: valorAnual });

/** @param {import('./dominio.js').DatosExtra} d */
const filaExtra = ({ valor, ...resto }) => ({ ...resto, valorCentavos: valor });

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioContratos}
 */
export const crearRepositorioContratos = (bd, captura = CAPTURA_NULA) => {
  const vigente = isNull(ct.anuladoEn);
  const extraVigente = isNull(cx.anuladoEn);

  const consulta = () => bd.select({ c: ct, e: empleados, t: tiposContrato }).from(ct)
    .leftJoin(empleados, eq(ct.empleadoId, empleados.id))
    .leftJoin(tiposContrato, eq(ct.tipoContratoId, tiposContrato.id));

  /** @param {number} id */
  const porId = (id) => {
    const f = consulta().where(and(eq(ct.id, id), vigente)).get();
    return f ? aDominio(f) : null;
  };

  return {
    todos: () => consulta().where(vigente).orderBy(asc(ct.id)).all().map(aDominio),

    paginar: (c) => paginar(c, LISTADO, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(ct).leftJoin(empleados, eq(ct.empleadoId, empleados.id))
        .where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        consulta().where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

    porId,

    insertar: (d) => {
      const f = bd.insert(ct).values(filaContrato(d)).returning().get();
      captura.registrar({ tabla: 'contratos', op: 'alta', clave: { id: f.id }, fila: f });
      return /** @type {Contrato} */ (porId(f.id));
    },

    actualizar: (id, d) => {
      const f = bd.update(ct).set(filaContrato(d)).where(eq(ct.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'contratos', op: 'cambio', clave: { id: f.id }, fila: f });
      return /** @type {Contrato} */ (porId(id));
    },

    anular: (id, a) => {
      const f = bd.update(ct).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(eq(ct.id, id)).returning().get();
      if (f) captura.registrar({ tabla: 'contratos', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    // ---- Cross-module reads (Java ContratoPersistencia) ----

    /** Java empleadosConEstado(ACTIVO), voided contracts excluded. */
    empleadosContratados: () =>
      bd.selectDistinct({ id: ct.empleadoId }).from(ct).where(and(eq(ct.estado, 'ACTIVO'), vigente)).all()
        .map((f) => f.id).filter((id) => id != null).map(Number),

    empleadoContratado: (empleadoId) =>
      !!bd.select({ id: ct.id }).from(ct).where(and(eq(ct.empleadoId, empleadoId), eq(ct.estado, 'ACTIVO'), vigente)).get(),

    /** Java existsByEmpleadoId: voided contracts still count as references (they keep history). */
    tieneContratos: (empleadoId) => !!bd.select({ id: ct.id }).from(ct).where(and(eq(ct.empleadoId, empleadoId), vigente)).get(),

    // ---- Calculated snapshot (replaced as a whole) ----

    calculadas: {
      porContrato: (contratoId) =>
        bd.select().from(cc).where(eq(cc.contratoId, contratoId)).orderBy(asc(cc.id)).all().map(aCalculada),

      reemplazar: (contratoId, filas) => {
        // Bulk delete: one baja per removed key, then one alta per inserted row.
        const previas = bd.select({ id: cc.id }).from(cc).where(eq(cc.contratoId, contratoId)).all();
        bd.delete(cc).where(eq(cc.contratoId, contratoId)).run();
        for (const previa of previas) {
          captura.registrar({ tabla: 'contrato_prestacion_calculada', op: 'baja', clave: { id: previa.id }, fila: null });
        }
        return filas.map((f) => {
          const insertada = bd.insert(cc).values(filaCalculada(f)).returning().get();
          captura.registrar({ tabla: 'contrato_prestacion_calculada', op: 'alta', clave: { id: insertada.id }, fila: insertada });
          return aCalculada(insertada);
        });
      },
    },

    // ---- Manual extras ----

    extras: {
      porContrato: (contratoId) =>
        bd.select().from(cx).where(and(eq(cx.contratoId, contratoId), extraVigente)).orderBy(asc(cx.id)).all().map(aExtra),

      porId: (id) => {
        const f = bd.select().from(cx).where(and(eq(cx.id, id), extraVigente)).get();
        return f ? aExtra(f) : null;
      },

      insertar: (d) => {
        const f = bd.insert(cx).values(filaExtra(d)).returning().get();
        captura.registrar({ tabla: 'contrato_prestacion_extra', op: 'alta', clave: { id: f.id }, fila: f });
        return aExtra(f);
      },

      anular: (id, a) => {
        const f = bd.update(cx).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
          .where(eq(cx.id, id)).returning().get();
        if (f) captura.registrar({ tabla: 'contrato_prestacion_extra', op: 'cambio', clave: { id: f.id }, fila: f });
      },
    },
  };
};
