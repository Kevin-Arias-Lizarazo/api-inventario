// @ts-check
// Drizzle adapter for purchase returns (devoluciones + lineas_devoluciones). Voided returns (C4)
// never leave this adapter. The paged listing ports Java DevolucionPersistenciaJpa.listarPagina:
// fixed order (fecha desc, id desc), known filters only, other filters ignored.
import { and, asc, count, desc, eq, exists, inArray, isNull, sql } from 'drizzle-orm';
import { devoluciones, lineasDevoluciones } from '#plataforma/db/esquema/index.js';
import { contiene, validarRangoFechas } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';
import { invalido } from '#nucleo/errores.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').Devolucion} Devolucion */
/** @typedef {import('#nucleo/paginacion.js').ConsultaPaginada} ConsultaPaginada */

const ENTERO = /^[+-]?\d+$/;

/**
 * Java Long.valueOf on a filter value (a non-numeric value is a 400 here, a 500 in Java).
 * @param {string} clave
 * @param {string} valor
 */
const largo = (clave, valor) => {
  if (!ENTERO.test(valor.trim())) throw invalido(`Valor no numérico en ${clave}: ${valor}`);
  return Number.parseInt(valor.trim(), 10);
};

/** @param {string | undefined} v */
const conValor = (v) => v != null && v.trim() !== '';

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioDevoluciones & {
 *   tieneProducto: (tipo: string, productoId: number) => boolean,
 *   tienePorCompra: (compraId: number) => boolean,
 * }}
 */
export const crearRepositorioDevoluciones = (bd, captura = CAPTURA_NULA) => {
  const vigente = isNull(devoluciones.anuladoEn);

  /** @param {(typeof devoluciones.$inferSelect)[]} filas @returns {Devolucion[]} */
  const conLineas = (filas) => {
    if (filas.length === 0) return [];
    const lineas = bd.select().from(lineasDevoluciones)
      .where(inArray(lineasDevoluciones.devolucionId, filas.map((f) => f.id)))
      .orderBy(asc(lineasDevoluciones.id)).all();
    return filas.map((f) => ({
      id: f.id,
      fecha: f.fecha,
      observacion: f.observacion,
      compraId: f.compraId,
      lineas: lineas.filter((l) => l.devolucionId === f.id).map((l) => ({
        id: l.id, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad,
      })),
    }));
  };

  /** @param {number} id */
  const porId = (id) => conLineas(bd.select().from(devoluciones).where(and(eq(devoluciones.id, id), vigente)).all())[0] ?? null;

  /**
   * Java existeLinea: EXISTS a line of the return with that type and/or product.
   * @param {string | undefined} tipo
   * @param {number | null} productoId
   */
  const existeLinea = (tipo, productoId) => exists(
    bd.select({ id: lineasDevoluciones.id }).from(lineasDevoluciones).where(and(
      eq(lineasDevoluciones.devolucionId, devoluciones.id),
      conValor(tipo) ? eq(lineasDevoluciones.tipo, /** @type {string} */ (tipo)) : undefined,
      productoId != null ? eq(lineasDevoluciones.productoId, productoId) : undefined,
    )),
  );

  return {
    todos: () => conLineas(bd.select().from(devoluciones).where(vigente).orderBy(asc(devoluciones.id)).all()),

    porCompra: (compraId) =>
      conLineas(bd.select().from(devoluciones).where(and(eq(devoluciones.compraId, compraId), vigente)).orderBy(asc(devoluciones.id)).all()),

    paginar: (c) => {
      validarRangoFechas(c);
      const f = c.filtros;
      const condiciones = [vigente];
      if (conValor(f.compraId)) condiciones.push(eq(devoluciones.compraId, largo('compraId', f.compraId)));
      if (conValor(f.fechaDesde)) condiciones.push(sql`${devoluciones.fecha} >= ${f.fechaDesde}`);
      if (conValor(f.fechaHasta)) condiciones.push(sql`${devoluciones.fecha} <= ${f.fechaHasta}`);
      if (conValor(f.tipo) || conValor(f.recursoId)) {
        condiciones.push(existeLinea(f.tipo, conValor(f.recursoId) ? largo('recursoId', f.recursoId) : null));
      }
      if (c.q != null && c.q.trim() !== '') condiciones.push(contiene(devoluciones.observacion, c.q));
      const where = and(...condiciones);
      const total = bd.select({ n: count() }).from(devoluciones).where(where).get()?.n ?? 0;
      const filas = bd.select().from(devoluciones).where(where)
        .orderBy(desc(devoluciones.fecha), desc(devoluciones.id)).limit(c.tamano).offset(c.pagina * c.tamano).all();
      return { contenido: conLineas(filas), pagina: c.pagina, tamano: c.tamano, total, totalPaginas: Math.ceil(total / c.tamano) };
    },

    porId,

    insertar: (d) => {
      const f = bd.insert(devoluciones).values({ fecha: d.fecha, observacion: d.observacion, compraId: d.compraId })
        .returning().get();
      captura.registrar({ tabla: 'devoluciones', op: 'alta', clave: { id: f.id }, fila: f });
      for (const l of d.lineas) {
        const linea = bd.insert(lineasDevoluciones).values({
          devolucionId: f.id, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad,
        }).returning().get();
        captura.registrar({ tabla: 'lineas_devoluciones', op: 'alta', clave: { id: linea.id }, fila: linea });
      }
      return /** @type {Devolucion} */ (porId(f.id));
    },

    anular: (id, a) => {
      const f = bd.update(devoluciones).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(devoluciones.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'devoluciones', op: 'cambio', clave: { id: f.id }, fila: f });
    },

    // Java sumCantidadByCompraAndTipoAndProducto (voided returns excluded).
    cantidadDevuelta: (compraId, tipo, productoId) => Number(
      bd.select({ n: sql`COALESCE(SUM(${lineasDevoluciones.cantidad}), 0)` }).from(lineasDevoluciones)
        .innerJoin(devoluciones, eq(devoluciones.id, lineasDevoluciones.devolucionId))
        .where(and(eq(devoluciones.compraId, compraId), eq(lineasDevoluciones.tipo, tipo), eq(lineasDevoluciones.productoId, productoId), vigente))
        .get()?.n ?? 0,
    ),

    // ---- Used by other modules through main.js ----

    // Java existsByTipoAndProductoId (voided returns no longer count).
    tieneProducto: (tipo, productoId) =>
      !!bd.select({ id: lineasDevoluciones.id }).from(lineasDevoluciones)
        .innerJoin(devoluciones, eq(devoluciones.id, lineasDevoluciones.devolucionId))
        .where(and(eq(lineasDevoluciones.tipo, tipo), eq(lineasDevoluciones.productoId, productoId), vigente))
        .get(),

    // Java existsByCompraId (for the compras module once ported).
    tienePorCompra: (compraId) => !!bd.select({ id: devoluciones.id }).from(devoluciones).where(and(eq(devoluciones.compraId, compraId), vigente)).get(),
  };
};
