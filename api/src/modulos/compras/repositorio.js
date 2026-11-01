// @ts-check
// Drizzle adapter for compras (+lineas_compras), facturas (+lineas_facturas) and pagos_factura.
// Voided documents (C4) never leave this adapter. Paged listings port the CAMPOS/BUSCABLES/
// ORDENABLES of Java CompraPersistenciaJpa and FacturaPersistenciaJpa (proveedor.* through a
// LEFT JOIN, like Especificaciones.ruta). Line edits replace the lines, like the Java adapters.
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { compras, lineasCompras, facturas, lineasFacturas, pagosFactura, proveedores } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').Compra} Compra */
/** @typedef {import('./dominio.js').Factura} Factura */
/** @typedef {import('./dominio.js').PagoFactura} PagoFactura */
/** @typedef {import('./dominio.js').Proveedor} Proveedor */
/** @typedef {import('./dominio.js').Anulacion} Anulacion */

/** @param {typeof proveedores.$inferSelect | null} p @returns {Proveedor | null} */
const aProveedor = (p) => (p == null ? null : { id: p.id, nombre: p.nombre, telefono: p.telefono, correo: p.correo, direccion: p.direccion });

/** @param {typeof pagosFactura.$inferSelect} f @returns {PagoFactura} */
const aPago = (f) => ({ id: f.id, facturaId: f.facturaId, fecha: f.fecha, monto: f.monto, observacion: f.observacion });

/** @param {Anulacion} a */
const columnasAnulacion = (a) => ({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo });

/** Java CompraPersistenciaJpa.CAMPOS / BUSCABLES / ORDENABLES. fechaDesde/fechaHasta are date prefixes there too. */
/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO_COMPRAS = {
  campos: {
    proveedorId: { columna: compras.proveedorId, tipo: 'ID' },
    facturaId: { columna: compras.facturaId, tipo: 'ID' },
    fecha: { columna: compras.fecha, tipo: 'FECHA' },
    fechaDesde: { columna: compras.fecha, tipo: 'FECHA' },
    fechaHasta: { columna: compras.fecha, tipo: 'FECHA' },
    facturada: { columna: compras.facturaId, tipo: 'NULO' },
  },
  buscables: [compras.observacion, proveedores.nombre],
  ordenables: { id: compras.id, fecha: compras.fecha, 'proveedor.nombre': proveedores.nombre },
  ordenPorDefecto: 'id',
  id: compras.id,
};

/** Sum of the non-voided payments of the outer invoice row (Java porEstadoPago subquery). */
const pagadoSql = sql`(SELECT COALESCE(SUM(${pagosFactura.monto}), 0) FROM ${pagosFactura}
  WHERE ${pagosFactura.facturaId} = ${facturas.id} AND ${pagosFactura.anuladoEn} IS NULL)`;

/**
 * Java FacturaPersistenciaJpa.porEstadoPago: PENDIENTE / PARCIAL / PAGADA with the 0.001
 * tolerance; an unknown state matches nothing.
 * @param {string} valor
 */
const porEstadoPago = (valor) => {
  const umbral = sql`(${facturas.total} - ${0.001})`;
  switch (valor.trim().toUpperCase()) {
    case 'PENDIENTE': return sql`${pagadoSql} = 0`;
    case 'PAGADA': return sql`${pagadoSql} >= ${umbral}`;
    case 'PARCIAL': return sql`(${pagadoSql} > 0 AND ${pagadoSql} < ${umbral})`;
    default: return sql`1 = 2`;
  }
};

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO_FACTURAS = {
  campos: {
    proveedorId: { columna: facturas.proveedorId, tipo: 'ID' },
    compraId: { columna: facturas.compraId, tipo: 'ID' },
    fecha: { columna: facturas.fecha, tipo: 'FECHA' },
    estadoPago: { predicado: porEstadoPago },
  },
  buscables: [facturas.numero, facturas.observacion, proveedores.nombre],
  ordenables: {
    id: facturas.id, numero: facturas.numero, fecha: facturas.fecha, total: facturas.total, 'proveedor.nombre': proveedores.nombre,
  },
  ordenPorDefecto: 'id',
  id: facturas.id,
};

/**
 * @param {Bd} bd
 */
export const crearRepositorioCompras = (bd) => {
  const compraVigente = isNull(compras.anuladoEn);
  const facturaVigente = isNull(facturas.anuladoEn);
  const pagoVigente = isNull(pagosFactura.anuladoEn);

  // ---- Purchases ----

  const selectCompras = () => bd.select({ c: compras, p: proveedores }).from(compras)
    .leftJoin(proveedores, eq(proveedores.id, compras.proveedorId));

  /** @param {{ c: typeof compras.$inferSelect, p: typeof proveedores.$inferSelect | null }[]} filas @returns {Compra[]} */
  const conLineasCompra = (filas) => {
    if (filas.length === 0) return [];
    const lineas = bd.select().from(lineasCompras)
      .where(inArray(lineasCompras.compraId, filas.map((f) => f.c.id))).orderBy(asc(lineasCompras.id)).all();
    return filas.map(({ c, p }) => ({
      id: c.id,
      fecha: c.fecha,
      observacion: c.observacion,
      proveedor: aProveedor(p),
      facturaId: c.facturaId,
      lineas: lineas.filter((l) => l.compraId === c.id).map((l) => ({
        id: l.id, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad,
      })),
    }));
  };

  /** @param {number} id */
  const compraPorId = (id) => conLineasCompra(selectCompras().where(and(eq(compras.id, id), compraVigente)).all())[0] ?? null;

  /** @param {number} compraId @param {import('./dominio.js').DatosLineaCompra[]} lineas */
  const insertarLineasCompra = (compraId, lineas) => {
    for (const l of lineas) {
      bd.insert(lineasCompras).values({
        compraId, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad,
      }).run();
    }
  };

  // ---- Invoices ----

  const selectFacturas = () => bd.select({ f: facturas, p: proveedores }).from(facturas)
    .leftJoin(proveedores, eq(proveedores.id, facturas.proveedorId));

  /** @param {{ f: typeof facturas.$inferSelect, p: typeof proveedores.$inferSelect | null }[]} filas @returns {Factura[]} */
  const conLineasFactura = (filas) => {
    if (filas.length === 0) return [];
    const lineas = bd.select().from(lineasFacturas)
      .where(inArray(lineasFacturas.facturaId, filas.map((x) => x.f.id))).orderBy(asc(lineasFacturas.id)).all();
    return filas.map(({ f, p }) => ({
      id: f.id,
      numero: f.numero,
      fecha: f.fecha,
      observacion: f.observacion,
      proveedor: aProveedor(p),
      compraId: f.compraId,
      total: f.total,
      lineas: lineas.filter((l) => l.facturaId === f.id).map((l) => ({
        id: l.id, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion,
        cantidad: l.cantidad, costoUnitario: l.costoUnitario, subtotal: l.subtotal,
      })),
    }));
  };

  /** @param {number} id */
  const facturaPorId = (id) => conLineasFactura(selectFacturas().where(and(eq(facturas.id, id), facturaVigente)).all())[0] ?? null;

  /** @param {number} facturaId @param {import('./dominio.js').DatosLineaFactura[]} lineas */
  const insertarLineasFactura = (facturaId, lineas) => {
    for (const l of lineas) {
      bd.insert(lineasFacturas).values({
        facturaId, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion,
        cantidad: l.cantidad, costoUnitario: l.costoUnitario, subtotal: l.subtotal,
      }).run();
    }
  };

  /** @param {number} id */
  const pagoPorId = (id) => {
    const f = bd.select().from(pagosFactura).where(and(eq(pagosFactura.id, id), pagoVigente)).get();
    return f ? aPago(f) : null;
  };

  return {
    /** Java resolverProveedor: does the supplier exist? */
    existeProveedor: (/** @type {number} */ id) => !!bd.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, id)).get(),

    compras: {
      todos: () => conLineasCompra(selectCompras().where(compraVigente).orderBy(asc(compras.id)).all()),

      /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
      paginar: (c) => paginar(c, LISTADO_COMPRAS, {
        base: compraVigente,
        contar: (where) => bd.select({ n: count() }).from(compras)
          .leftJoin(proveedores, eq(proveedores.id, compras.proveedorId)).where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          conLineasCompra(selectCompras().where(where).orderBy(...orderBy).limit(limit).offset(offset).all()),
      }),

      porId: compraPorId,

      /** Java guardar (new): facturaId is taken from the body, like the Java adapter. */
      insertar: (/** @type {import('./dominio.js').DatosCompra} */ d) => {
        const { id } = bd.insert(compras).values({
          fecha: d.fecha, observacion: d.observacion, facturaId: d.facturaId, proveedorId: d.proveedorId,
        }).returning({ id: compras.id }).get();
        insertarLineasCompra(id, d.lineas);
        return /** @type {Compra} */ (compraPorId(id));
      },

      /** Java guardar (existing): facturaId is never touched; lines are replaced. */
      actualizar: (/** @type {number} */ id, /** @type {import('./dominio.js').DatosCompra} */ d) => {
        bd.update(compras).set({ fecha: d.fecha, observacion: d.observacion, proveedorId: d.proveedorId })
          .where(and(eq(compras.id, id), compraVigente)).run();
        bd.delete(lineasCompras).where(eq(lineasCompras.compraId, id)).run();
        insertarLineasCompra(id, d.lineas);
        return /** @type {Compra} */ (compraPorId(id));
      },

      /** Java vincularFactura / desvincularFactura (null). */
      vincularFactura: (/** @type {number} */ compraId, /** @type {number | null} */ facturaId) => {
        bd.update(compras).set({ facturaId }).where(and(eq(compras.id, compraId), compraVigente)).run();
      },

      anular: (/** @type {number} */ id, /** @type {Anulacion} */ a) => {
        bd.update(compras).set(columnasAnulacion(a)).where(and(eq(compras.id, id), compraVigente)).run();
      },

      /** Java CompraConsultaJpa.existsByProveedorId (voided purchases no longer count). */
      tieneProveedor: (/** @type {number} */ proveedorId) =>
        !!bd.select({ id: compras.id }).from(compras).where(and(eq(compras.proveedorId, proveedorId), compraVigente)).get(),
    },

    facturas: {
      todos: () => conLineasFactura(selectFacturas().where(facturaVigente).orderBy(asc(facturas.id)).all()),

      /** @param {import('#nucleo/paginacion.js').ConsultaPaginada} c */
      paginar: (c) => paginar(c, LISTADO_FACTURAS, {
        base: facturaVigente,
        contar: (where) => bd.select({ n: count() }).from(facturas)
          .leftJoin(proveedores, eq(proveedores.id, facturas.proveedorId)).where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          conLineasFactura(selectFacturas().where(where).orderBy(...orderBy).limit(limit).offset(offset).all()),
      }),

      porId: facturaPorId,

      /** Java FacturaConsultaJpa.findByCompraId (non-voided invoice linked to a purchase). */
      idPorCompra: (/** @type {number} */ compraId) =>
        bd.select({ id: facturas.id }).from(facturas).where(and(eq(facturas.compraId, compraId), facturaVigente)).get()?.id ?? null,

      insertar: (/** @type {import('./dominio.js').DatosFactura} */ d) => {
        const { id } = bd.insert(facturas).values({
          numero: d.numero, fecha: d.fecha, observacion: d.observacion, compraId: d.compraId, total: d.total, proveedorId: d.proveedorId,
        }).returning({ id: facturas.id }).get();
        insertarLineasFactura(id, d.lineas);
        return /** @type {Factura} */ (facturaPorId(id));
      },

      /** Java guardar (existing): compraId is never touched; lines are replaced. */
      actualizar: (/** @type {number} */ id, /** @type {import('./dominio.js').DatosFactura} */ d) => {
        bd.update(facturas).set({ numero: d.numero, fecha: d.fecha, observacion: d.observacion, total: d.total, proveedorId: d.proveedorId })
          .where(and(eq(facturas.id, id), facturaVigente)).run();
        bd.delete(lineasFacturas).where(eq(lineasFacturas.facturaId, id)).run();
        insertarLineasFactura(id, d.lineas);
        return /** @type {Factura} */ (facturaPorId(id));
      },

      /** Java vincularCompra / desvincularCompra (null). */
      vincularCompra: (/** @type {number} */ facturaId, /** @type {number | null} */ compraId) => {
        bd.update(facturas).set({ compraId }).where(and(eq(facturas.id, facturaId), facturaVigente)).run();
      },

      anular: (/** @type {number} */ id, /** @type {Anulacion} */ a) => {
        bd.update(facturas).set(columnasAnulacion(a)).where(and(eq(facturas.id, id), facturaVigente)).run();
      },

      /**
       * Java LineaFacturaConsultaJpa.costosMasRecientes: most recent unit cost of a product among
       * non-voided invoices (fecha desc, factura id desc, line id desc); null when there is none.
       */
      ultimoCosto: (/** @type {string} */ tipo, /** @type {number} */ productoId) =>
        bd.select({ costo: lineasFacturas.costoUnitario }).from(lineasFacturas)
          .innerJoin(facturas, eq(facturas.id, lineasFacturas.facturaId))
          .where(and(eq(lineasFacturas.tipo, tipo), eq(lineasFacturas.productoId, productoId), isNotNull(lineasFacturas.costoUnitario), facturaVigente))
          .orderBy(desc(facturas.fecha), desc(facturas.id), desc(lineasFacturas.id)).limit(1).get()?.costo ?? null,

      /** Java FacturaConsultaJpa.existsByProveedorId (voided invoices no longer count). */
      tieneProveedor: (/** @type {number} */ proveedorId) =>
        !!bd.select({ id: facturas.id }).from(facturas).where(and(eq(facturas.proveedorId, proveedorId), facturaVigente)).get(),
    },

    pagos: {
      /** Java findByFacturaIdOrderByIdAsc (voided payments excluded). */
      porFactura: (/** @type {number} */ facturaId) =>
        bd.select().from(pagosFactura).where(and(eq(pagosFactura.facturaId, facturaId), pagoVigente)).orderBy(asc(pagosFactura.id)).all().map(aPago),

      /** Same as porFactura for many invoices at once (listings). */
      porFacturas: (/** @type {number[]} */ ids) => {
        /** @type {Map<number, PagoFactura[]>} */
        const mapa = new Map(ids.map((id) => [id, []]));
        if (ids.length === 0) return mapa;
        const filas = bd.select().from(pagosFactura).where(and(inArray(pagosFactura.facturaId, ids), pagoVigente))
          .orderBy(asc(pagosFactura.id)).all();
        for (const f of filas) mapa.get(/** @type {number} */ (f.facturaId))?.push(aPago(f));
        return mapa;
      },

      porId: pagoPorId,

      insertar: (/** @type {import('./dominio.js').DatosPago} */ d) => {
        const { id } = bd.insert(pagosFactura).values({ facturaId: d.facturaId, fecha: d.fecha, monto: d.monto, observacion: d.observacion })
          .returning({ id: pagosFactura.id }).get();
        return /** @type {PagoFactura} */ (pagoPorId(id));
      },

      anular: (/** @type {number} */ id, /** @type {Anulacion} */ a) => {
        bd.update(pagosFactura).set(columnasAnulacion(a)).where(and(eq(pagosFactura.id, id), pagoVigente)).run();
      },
    },
  };
};

/** @typedef {ReturnType<typeof crearRepositorioCompras>} RepositorioComprasDrizzle */
