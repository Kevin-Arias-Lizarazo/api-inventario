// @ts-check
// Drizzle adapter for `proveedores`. Paged listing uses the same whitelists as the Java adapter.
import { and, count, eq, ne, sql } from 'drizzle-orm';
import { proveedores } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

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
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioProveedores}
 */
export const crearRepositorioProveedores = (bd, documentos, captura = CAPTURA_NULA) => ({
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

  insertar: (d) => {
    const f = bd.insert(proveedores).values(aFila(d)).returning().get();
    captura.registrar({ tabla: 'proveedores', op: 'alta', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  actualizar: (id, d) => {
    const f = bd.update(proveedores).set(aFila(d)).where(eq(proveedores.id, id)).returning().get();
    captura.registrar({ tabla: 'proveedores', op: 'cambio', clave: { id: f.id }, fila: f });
    return aDominio(f);
  },

  eliminar: (id) => {
    bd.delete(proveedores).where(eq(proveedores.id, id)).run();
    captura.registrar({ tabla: 'proveedores', op: 'baja', clave: { id }, fila: null });
  },

  tieneComprasOFacturas: (id) => documentos.tieneDocumentos(id),
});
