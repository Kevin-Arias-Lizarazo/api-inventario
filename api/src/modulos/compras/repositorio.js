// @ts-check
// Drizzle adapter for compras (+lineas_compras, +pagos_compra, +migracion_compras_notas).
// C6: the purchase is the supplier invoice; money columns are integer cents. Voided documents and
// voided payments (C4) never leave this adapter. Paged listings filter/sort by supplier
// (LEFT JOIN), invoice number, total, balance and payment state. Line edits replace the lines.
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  compras, lineasCompras, pagosCompra, migracionComprasNotas, proveedores,
  herramientas, epp, consumibles, materiales,
} from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { centavos } from '#nucleo/tipos.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').Compra} Compra */
/** @typedef {import('./dominio.js').LineaCompra} LineaCompra */
/** @typedef {import('./dominio.js').PagoCompra} PagoCompra */
/** @typedef {import('./dominio.js').Proveedor} Proveedor */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */
/** @typedef {import('./dominio.js').DatosCompra} DatosCompra */

/** @param {typeof proveedores.$inferSelect | null} p @returns {Proveedor | null} */
const aProveedor = (p) => (p == null ? null : { id: p.id, nombre: p.nombre, telefono: p.telefono, correo: p.correo, direccion: p.direccion });

/** @param {number | null} n */
const aCentavos = (n) => (n == null ? null : centavos(n));

/** @param {typeof pagosCompra.$inferSelect} f @returns {PagoCompra} */
const aPago = (f) => ({ id: f.id, compraId: f.compraId, fecha: f.fecha, montoCentavos: centavos(f.montoCentavos), observacion: f.observacion });

/** @param {Anulacion} a */
const columnasAnulacion = (a) => ({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo });

/** Sum of the non-voided payments of the outer purchase row. */
const pagadoSql = sql`(SELECT COALESCE(SUM(${pagosCompra.montoCentavos}), 0) FROM ${pagosCompra}
  WHERE ${pagosCompra.compraId} = ${compras.id} AND ${pagosCompra.anuladoEn} IS NULL)`;

const sinPrecioSql = sql`COALESCE(${compras.sinPrecio}, 0) = 1`;
const conPrecioSql = sql`COALESCE(${compras.sinPrecio}, 0) = 0`;
const saldoSql = sql`(CASE WHEN ${sinPrecioSql} THEN 0 ELSE MAX(0, COALESCE(${compras.totalCentavos}, 0) - ${pagadoSql}) END)`;

/**
 * Payment state filter (same rules as dominio.resumenPagos); an unknown state matches nothing.
 * @param {string} valor
 */
const porEstadoPago = (valor) => {
  switch (valor.trim().toUpperCase()) {
    case 'SIN_PRECIO': return sinPrecioSql;
    case 'PAGADA': return sql`(${conPrecioSql} AND ${saldoSql} = 0)`;
    case 'PENDIENTE': return sql`(${conPrecioSql} AND ${saldoSql} > 0 AND ${pagadoSql} = 0)`;
    case 'PARCIAL': return sql`(${conPrecioSql} AND ${saldoSql} > 0 AND ${pagadoSql} > 0)`;
    default: return sql`1 = 2`;
  }
};

/**
 * conSaldo=true: priced purchases with a pending balance (cuentas por pagar); false: the rest.
 * @param {string} valor
 */
const porSaldo = (valor) => (valor.trim().toLowerCase() === 'true' ? sql`${saldoSql} > 0` : sql`${saldoSql} = 0`);

/**
 * facturada=true: the purchase has its invoice prices; false: prices pending (sin precio).
 * @param {string} valor
 */
const porFacturada = (valor) => (valor.trim().toLowerCase() === 'true' ? conPrecioSql : sinPrecioSql);

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO_COMPRAS = {
  campos: {
    proveedorId: { columna: compras.proveedorId, tipo: 'ID' },
    fecha: { columna: compras.fecha, tipo: 'FECHA' },
    fechaDesde: { columna: compras.fecha, tipo: 'FECHA' },
    fechaHasta: { columna: compras.fecha, tipo: 'FECHA' },
    numeroFactura: { columna: compras.numeroFactura, tipo: 'TEXTO_CONTIENE' },
    estadoPago: { predicado: porEstadoPago },
    conSaldo: { predicado: porSaldo, tipo: 'BOOLEANO' },
    facturada: { predicado: porFacturada, tipo: 'BOOLEANO' },
  },
  buscables: [compras.numeroFactura, compras.observacion, proveedores.nombre],
  ordenables: {
    id: compras.id,
    fecha: compras.fecha,
    numeroFactura: compras.numeroFactura,
    total: compras.totalCentavos,
    saldo: saldoSql,
    'proveedor.nombre': proveedores.nombre,
  },
  ordenPorDefecto: 'id',
  id: compras.id,
};

/**
 * @param {Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 */
export const crearRepositorioCompras = (bd, captura = CAPTURA_NULA) => {
  const compraVigente = isNull(compras.anuladoEn);
  const pagoVigente = isNull(pagosCompra.anuladoEn);

  const selectCompras = () => bd.select({ c: compras, p: proveedores }).from(compras)
    .leftJoin(proveedores, eq(proveedores.id, compras.proveedorId));

  /**
   * Lines with the product name (one LEFT JOIN per product kind).
   * @param {number[]} ids
   * @returns {{ compraId: number | null, linea: LineaCompra }[]}
   */
  const lineasDe = (ids) => bd.select({
    l: lineasCompras,
    hId: herramientas.id, hNombre: herramientas.nombre,
    eId: epp.id, eNombre: epp.nombre,
    cId: consumibles.id, cNombre: consumibles.nombre,
    mId: materiales.id, mNombre: materiales.nombre,
  }).from(lineasCompras)
    .leftJoin(herramientas, and(eq(lineasCompras.tipo, 'HERRAMIENTA'), eq(herramientas.id, lineasCompras.productoId)))
    .leftJoin(epp, and(eq(lineasCompras.tipo, 'EPP'), eq(epp.id, lineasCompras.productoId)))
    .leftJoin(consumibles, and(eq(lineasCompras.tipo, 'CONSUMIBLE'), eq(consumibles.id, lineasCompras.productoId)))
    .leftJoin(materiales, and(eq(lineasCompras.tipo, 'MATERIAL'), eq(materiales.id, lineasCompras.productoId)))
    .where(inArray(lineasCompras.compraId, ids)).orderBy(asc(lineasCompras.id)).all()
    .map((f) => {
      const productoId = f.hId ?? f.eId ?? f.cId ?? f.mId ?? null;
      return {
        compraId: f.l.compraId,
        linea: {
          id: f.l.id,
          tipo: f.l.tipo,
          productoId: f.l.productoId,
          producto: productoId == null ? null : { id: productoId, nombre: f.hNombre ?? f.eNombre ?? f.cNombre ?? f.mNombre ?? null },
          descripcion: f.l.descripcion,
          cantidad: f.l.cantidad,
          costoUnitarioCentavos: aCentavos(f.l.costoUnitarioCentavos),
          subtotalCentavos: aCentavos(f.l.subtotalCentavos),
        },
      };
    });

  /** @param {{ c: typeof compras.$inferSelect, p: typeof proveedores.$inferSelect | null }[]} filas @returns {Compra[]} */
  const completar = (filas) => {
    if (filas.length === 0) return [];
    const ids = filas.map((f) => f.c.id);
    const lineas = lineasDe(ids);
    const pagos = bd.select().from(pagosCompra).where(and(inArray(pagosCompra.compraId, ids), pagoVigente))
      .orderBy(asc(pagosCompra.id)).all();
    const notas = bd.select().from(migracionComprasNotas).where(inArray(migracionComprasNotas.compraId, ids))
      .orderBy(asc(migracionComprasNotas.id)).all();
    return filas.map(({ c, p }) => ({
      id: c.id,
      fecha: c.fecha,
      observacion: c.observacion,
      proveedor: aProveedor(p),
      numeroFactura: c.numeroFactura,
      sinPrecio: c.sinPrecio === 1,
      totalCentavos: aCentavos(c.totalCentavos),
      lineas: lineas.filter((l) => l.compraId === c.id).map((l) => l.linea),
      pagos: pagos.filter((x) => x.compraId === c.id).map(aPago),
      notasMigracion: notas.filter((n) => n.compraId === c.id).map((n) => n.nota),
      migradaDeFacturaId: c.migradaDeFacturaId,
    }));
  };

  /** @param {number} id */
  const compraPorId = (id) => completar(selectCompras().where(and(eq(compras.id, id), compraVigente)).all())[0] ?? null;

  /** @param {number} compraId @param {DatosCompra['lineas']} lineas */
  const insertarLineas = (compraId, lineas) => {
    for (const l of lineas) {
      const f = bd.insert(lineasCompras).values({
        compraId, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad,
        costoUnitarioCentavos: l.costoUnitarioCentavos, subtotalCentavos: l.subtotalCentavos,
      }).returning().get();
      captura.registrar({ tabla: 'lineas_compras', op: 'alta', clave: { id: f.id }, fila: f });
    }
  };

  /** @param {DatosCompra} d */
  const columnas = (d) => ({
    fecha: d.fecha,
    observacion: d.observacion,
    proveedorId: d.proveedorId,
    numeroFactura: d.numeroFactura,
    totalCentavos: d.totalCentavos,
    sinPrecio: d.sinPrecio ? 1 : 0,
  });

  /** @param {number} id */
  const pagoPorId = (id) => {
    const f = bd.select().from(pagosCompra).where(and(eq(pagosCompra.id, id), pagoVigente)).get();
    return f ? aPago(f) : null;
  };

  return {
    /** Does the supplier exist? */
    existeProveedor: (/** @type {number} */ id) => !!bd.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, id)).get(),

    compras: {
      todos: () => completar(selectCompras().where(compraVigente).orderBy(asc(compras.id)).all()),

      /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
      paginar: (c) => paginar(c, LISTADO_COMPRAS, {
        base: compraVigente,
        contar: (where) => bd.select({ n: count() }).from(compras)
          .leftJoin(proveedores, eq(proveedores.id, compras.proveedorId)).where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          completar(selectCompras().where(where).orderBy(...orderBy).limit(limit).offset(offset).all()),
      }),

      porId: compraPorId,

      insertar: (/** @type {DatosCompra} */ d) => {
        const f = bd.insert(compras).values(columnas(d)).returning().get();
        captura.registrar({ tabla: 'compras', op: 'alta', clave: { id: f.id }, fila: f });
        insertarLineas(f.id, d.lineas);
        return /** @type {Compra} */ (compraPorId(f.id));
      },

      /** Lines are replaced; payments and migration notes are kept. */
      actualizar: (/** @type {number} */ id, /** @type {DatosCompra} */ d) => {
        const f = bd.update(compras).set(columnas(d)).where(and(eq(compras.id, id), compraVigente)).returning().get();
        if (f) captura.registrar({ tabla: 'compras', op: 'cambio', clave: { id: f.id }, fila: f });
        // Bulk delete of the replaced lines: one baja per removed key.
        const previas = bd.select({ id: lineasCompras.id }).from(lineasCompras).where(eq(lineasCompras.compraId, id)).all();
        bd.delete(lineasCompras).where(eq(lineasCompras.compraId, id)).run();
        for (const previa of previas) {
          captura.registrar({ tabla: 'lineas_compras', op: 'baja', clave: { id: previa.id }, fila: null });
        }
        insertarLineas(id, d.lineas);
        return /** @type {Compra} */ (compraPorId(id));
      },

      anular: (/** @type {number} */ id, /** @type {Anulacion} */ a) => {
        const f = bd.update(compras).set(columnasAnulacion(a)).where(and(eq(compras.id, id), compraVigente)).returning().get();
        if (f) captura.registrar({ tabla: 'compras', op: 'cambio', clave: { id: f.id }, fila: f });
      },

      /** Supplier deletion guard (voided purchases no longer count). */
      tieneProveedor: (/** @type {number} */ proveedorId) =>
        !!bd.select({ id: compras.id }).from(compras).where(and(eq(compras.proveedorId, proveedorId), compraVigente)).get(),

      /**
       * Most recent unit cost (cents) of a product among non-voided purchases
       * (fecha desc, compra id desc, line id desc); null when there is none.
       */
      ultimoCostoCentavos: (/** @type {string} */ tipo, /** @type {number} */ productoId) =>
        aCentavos(bd.select({ costo: lineasCompras.costoUnitarioCentavos }).from(lineasCompras)
          .innerJoin(compras, eq(compras.id, lineasCompras.compraId))
          .where(and(eq(lineasCompras.tipo, tipo), eq(lineasCompras.productoId, productoId), isNotNull(lineasCompras.costoUnitarioCentavos), compraVigente))
          .orderBy(desc(compras.fecha), desc(compras.id), desc(lineasCompras.id)).limit(1).get()?.costo ?? null),

      /**
       * Lines of a product in non-voided purchases (unit cost in cents, null when unpriced).
       * Read by the inventory weighted average replay through main.js.
       */
      lineasDeProducto: (/** @type {string} */ tipo, /** @type {number} */ productoId) =>
        bd.select({ compraId: lineasCompras.compraId, cantidad: lineasCompras.cantidad, costoUnitarioCentavos: lineasCompras.costoUnitarioCentavos })
          .from(lineasCompras)
          .innerJoin(compras, eq(compras.id, lineasCompras.compraId))
          .where(and(eq(lineasCompras.tipo, tipo), eq(lineasCompras.productoId, productoId), compraVigente))
          .orderBy(asc(lineasCompras.id)).all()
          .map((l) => ({ compraId: /** @type {number} */ (l.compraId), cantidad: l.cantidad, costoUnitarioCentavos: l.costoUnitarioCentavos })),
    },

    pagos: {
      porId: pagoPorId,

      insertar: (/** @type {import('./dominio.js').DatosPago} */ d) => {
        const f = bd.insert(pagosCompra).values({
          compraId: d.compraId, fecha: d.fecha, montoCentavos: d.montoCentavos, observacion: d.observacion,
        }).returning().get();
        captura.registrar({ tabla: 'pagos_compra', op: 'alta', clave: { id: f.id }, fila: f });
        return aPago(f);
      },

      anular: (/** @type {number} */ id, /** @type {Anulacion} */ a) => {
        const f = bd.update(pagosCompra).set(columnasAnulacion(a)).where(and(eq(pagosCompra.id, id), pagoVigente)).returning().get();
        if (f) captura.registrar({ tabla: 'pagos_compra', op: 'cambio', clave: { id: f.id }, fila: f });
      },
    },
  };
};

/** @typedef {ReturnType<typeof crearRepositorioCompras>} RepositorioComprasDrizzle */
