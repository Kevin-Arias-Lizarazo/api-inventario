// @ts-check
// Drizzle adapter for ordenes_compra (+lineas_ordenes_compra). Voided orders (C4) never leave
// this adapter. Paged listing ports Java OrdenCompraPersistenciaJpa (proveedor.* through a
// LEFT JOIN). Edits replace the lines (Java orphanRemoval).
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import { ordenesCompra, lineasOrdenesCompra, proveedores } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('./dominio.js').OrdenCompra} OrdenCompra */

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {
    proveedorId: { columna: ordenesCompra.proveedorId, tipo: 'ID' },
    fecha: { columna: ordenesCompra.fecha, tipo: 'FECHA' },
  },
  buscables: [ordenesCompra.observacion, proveedores.nombre],
  ordenables: { id: ordenesCompra.id, fecha: ordenesCompra.fecha, total: ordenesCompra.totalCentavos, 'proveedor.nombre': proveedores.nombre },
  ordenPorDefecto: 'id',
  id: ordenesCompra.id,
};

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioOrdenesCompra}
 */
export const crearRepositorioOrdenesCompra = (bd, captura = CAPTURA_NULA) => {
  const vigente = isNull(ordenesCompra.anuladoEn);

  const seleccion = () => bd.select({ o: ordenesCompra, p: proveedores }).from(ordenesCompra)
    .leftJoin(proveedores, eq(proveedores.id, ordenesCompra.proveedorId));

  /** @param {{ o: typeof ordenesCompra.$inferSelect, p: typeof proveedores.$inferSelect | null }[]} filas @returns {OrdenCompra[]} */
  const conLineas = (filas) => {
    if (filas.length === 0) return [];
    const lineas = bd.select().from(lineasOrdenesCompra)
      .where(inArray(lineasOrdenesCompra.ordenId, filas.map((f) => f.o.id))).orderBy(asc(lineasOrdenesCompra.id)).all();
    return filas.map(({ o, p }) => ({
      id: o.id,
      fecha: o.fecha,
      observacion: o.observacion,
      proveedor: p == null ? null : { id: p.id, nombre: p.nombre, telefono: p.telefono, correo: p.correo, direccion: p.direccion },
      total: o.totalCentavos,
      lineas: lineas.filter((l) => l.ordenId === o.id).map((l) => ({
        id: l.id, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion,
        cantidad: l.cantidad, costoUnitario: l.costoUnitarioCentavos, subtotal: l.subtotalCentavos,
      })),
    }));
  };

  /** @param {number} id */
  const porId = (id) => conLineas(seleccion().where(and(eq(ordenesCompra.id, id), vigente)).all())[0] ?? null;

  /** @param {number} ordenId @param {import('./dominio.js').DatosLineaOrden[]} lineas */
  const insertarLineas = (ordenId, lineas) => {
    for (const l of lineas) {
      const f = bd.insert(lineasOrdenesCompra).values({
        ordenId, tipo: l.tipo, productoId: l.productoId, descripcion: l.descripcion,
        cantidad: l.cantidad, costoUnitarioCentavos: l.costoUnitario, subtotalCentavos: l.subtotal,
      }).returning().get();
      captura.registrar({ tabla: 'lineas_ordenes_compra', op: 'alta', clave: { id: f.id }, fila: f });
    }
  };

  return {
    todos: () => conLineas(seleccion().where(vigente).orderBy(asc(ordenesCompra.id)).all()),

    paginar: (c) => paginar(c, LISTADO, {
      base: vigente,
      contar: (where) => bd.select({ n: count() }).from(ordenesCompra)
        .leftJoin(proveedores, eq(proveedores.id, ordenesCompra.proveedorId)).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        conLineas(seleccion().where(where).orderBy(...orderBy).limit(limit).offset(offset).all()),
    }),

    porId,

    existeProveedor: (id) => !!bd.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, id)).get(),

    insertar: (d) => {
      const f = bd.insert(ordenesCompra).values({ fecha: d.fecha, observacion: d.observacion, totalCentavos: d.total, proveedorId: d.proveedorId })
        .returning().get();
      captura.registrar({ tabla: 'ordenes_compra', op: 'alta', clave: { id: f.id }, fila: f });
      insertarLineas(f.id, d.lineas);
      return /** @type {OrdenCompra} */ (porId(f.id));
    },

    actualizar: (id, d) => {
      const f = bd.update(ordenesCompra).set({ fecha: d.fecha, observacion: d.observacion, totalCentavos: d.total, proveedorId: d.proveedorId })
        .where(and(eq(ordenesCompra.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'ordenes_compra', op: 'cambio', clave: { id: f.id }, fila: f });
      // Bulk delete of the replaced lines: one baja per removed key.
      const previas = bd.select({ id: lineasOrdenesCompra.id }).from(lineasOrdenesCompra)
        .where(eq(lineasOrdenesCompra.ordenId, id)).all();
      bd.delete(lineasOrdenesCompra).where(eq(lineasOrdenesCompra.ordenId, id)).run();
      for (const previa of previas) {
        captura.registrar({ tabla: 'lineas_ordenes_compra', op: 'baja', clave: { id: previa.id }, fila: null });
      }
      insertarLineas(id, d.lineas);
      return /** @type {OrdenCompra} */ (porId(id));
    },

    anular: (id, a) => {
      const f = bd.update(ordenesCompra).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
        .where(and(eq(ordenesCompra.id, id), vigente)).returning().get();
      if (f) captura.registrar({ tabla: 'ordenes_compra', op: 'cambio', clave: { id: f.id }, fila: f });
    },
  };
};
