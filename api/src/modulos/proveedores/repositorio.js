// @ts-check
// Drizzle adapter for `proveedores`. Paged listing uses the same whitelists as the Java adapter.
import { and, count, eq, ne, sql } from 'drizzle-orm';
import { proveedores } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';

/** @typedef {import('./dominio.js').Proveedor} Proveedor */

/** @param {typeof proveedores.$inferSelect} f @returns {Proveedor} */
const aDominio = (f) => ({
  id: f.id,
  nombre: /** @type {string} */ (f.nombre),
  telefono: f.telefono,
  correo: f.correo,
  direccion: f.direccion,
});

/** @param {import('./dominio.js').DatosProveedor} d */
const aFila = (d) => ({ nombre: d.nombre, telefono: d.telefono, correo: d.correo, direccion: d.direccion });

/** @type {import('#plataforma/db/listados.js').ConfigListado} */
const LISTADO = {
  campos: {},
  buscables: [proveedores.nombre, proveedores.correo, proveedores.telefono, proveedores.direccion],
  ordenables: { id: proveedores.id, nombre: proveedores.nombre },
  ordenPorDefecto: 'id',
  id: proveedores.id,
};

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @param {{ tieneDocumentos: (proveedorId: number) => boolean }} documentos
 *   provided by main.js (queries compras/facturas once those modules exist)
 * @returns {import('./casos-de-uso.js').RepositorioProveedores}
 */
export const crearRepositorioProveedores = (bd, documentos) => ({
  listar: () => bd.select().from(proveedores).all().map(aDominio),

  paginar: (c) =>
    paginar(c, LISTADO, {
      contar: (where) => bd.select({ n: count() }).from(proveedores).where(where).get()?.n ?? 0,
      listar: (where, orderBy, limit, offset) =>
        bd.select().from(proveedores).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
    }),

  porId: (id) => {
    const f = bd.select().from(proveedores).where(eq(proveedores.id, id)).get();
    return f ? aDominio(f) : null;
  },

  // Java: contarPorNombre(nombre, excluirId) — exact name match.
  existeNombre: (nombre, excluirId) =>
    !!bd.select({ id: proveedores.id }).from(proveedores)
      .where(and(eq(proveedores.nombre, nombre), excluirId == null ? sql`1 = 1` : ne(proveedores.id, excluirId)))
      .get(),

  insertar: (d) => aDominio(bd.insert(proveedores).values(aFila(d)).returning().get()),

  actualizar: (id, d) => aDominio(bd.update(proveedores).set(aFila(d)).where(eq(proveedores.id, id)).returning().get()),

  eliminar: (id) => {
    bd.delete(proveedores).where(eq(proveedores.id, id)).run();
  },

  tieneComprasOFacturas: (id) => documentos.tieneDocumentos(id),
});
