// @ts-check
// Drizzle adapter for categorias_gasto and gastos_proyecto. Voided expenses (C4) never leave
// this adapter. Project and supplier existence are plain lookups on their tables (as compras does).
import { and, asc, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { categoriasGasto, gastosProyecto, proyectos, proveedores } from '#plataforma/db/esquema/index.js';
import { SIN_CAPTURA, cambioUpsert } from '#plataforma/db/transaccion.js';

/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */
/** @typedef {import('./dominio.js').CategoriaGasto} CategoriaGasto */
/** @typedef {import('./dominio.js').GastoProyecto} GastoProyecto */
/** @typedef {import('#nucleo/tipos.js').Centavos} Centavos */

/** @param {typeof categoriasGasto.$inferSelect} f @returns {CategoriaGasto} */
const aCategoria = (f) => ({ id: f.id, nombre: f.nombre, activo: f.activo });

/**
 * @param {{ g: typeof gastosProyecto.$inferSelect, c: { id: number, nombre: string } | null, p: { id: number, nombre: string | null } | null }} f
 * @returns {GastoProyecto}
 */
const aGasto = ({ g, c, p }) => ({
  id: g.id,
  proyectoId: g.proyectoId,
  fecha: g.fecha,
  categoria: c ? { id: c.id, nombre: c.nombre } : null,
  descripcion: g.descripcion,
  proveedor: p ? { id: p.id, nombre: p.nombre } : null,
  montoCentavos: /** @type {Centavos} */ (g.montoCentavos),
  creadoEn: g.creadoEn,
});

/**
 * @param {Bd} bd
 * @param {{ captura?: import('#plataforma/db/transaccion.js').Captura }} [opciones]
 * @returns {import('./casos-de-uso.js').RepositorioGastos}
 */
export const crearRepositorioGastosProyecto = (bd, opciones = {}) => {
  const vigente = isNull(gastosProyecto.anuladoEn);
  const captura = opciones.captura ?? SIN_CAPTURA;
  const consulta = () => bd
    .select({
      g: gastosProyecto,
      c: { id: categoriasGasto.id, nombre: categoriasGasto.nombre },
      p: { id: proveedores.id, nombre: proveedores.nombre },
    })
    .from(gastosProyecto)
    .leftJoin(categoriasGasto, eq(categoriasGasto.id, gastosProyecto.categoriaId))
    .leftJoin(proveedores, eq(proveedores.id, gastosProyecto.proveedorId));

  /** @param {number} id */
  const gastoPorId = (id) => {
    const f = consulta().where(and(eq(gastosProyecto.id, id), vigente)).get();
    return f ? aGasto(/** @type {any} */ (f)) : null;
  };

  /** @param {number} id */
  const categoriaPorId = (id) => {
    const f = bd.select().from(categoriasGasto).where(eq(categoriasGasto.id, id)).get();
    return f ? aCategoria(f) : null;
  };

  return {
    existeProyecto: (id) => !!bd.select({ id: proyectos.id }).from(proyectos).where(eq(proyectos.id, id)).get(),
    existeProveedor: (id) => !!bd.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, id)).get(),

    categorias: {
      todos: () => bd.select().from(categoriasGasto).orderBy(asc(categoriasGasto.nombre), asc(categoriasGasto.id)).all().map(aCategoria),
      porId: categoriaPorId,
      existeNombre: (nombre, excluirId) =>
        !!bd.select({ id: categoriasGasto.id }).from(categoriasGasto)
          .where(and(sql`lower(${categoriasGasto.nombre}) = lower(${nombre})`, ne(categoriasGasto.id, excluirId ?? -1))).get(),
      insertar: (d) => {
        const f = bd.insert(categoriasGasto).values({ nombre: d.nombre, activo: d.activo }).returning().get();
        const c = aCategoria(f);
        captura.registrar(cambioUpsert(categoriasGasto, f));
        return c;
      },
      actualizar: (id, d) => {
        const f = bd.update(categoriasGasto).set({ nombre: d.nombre, activo: d.activo })
          .where(eq(categoriasGasto.id, id)).returning().get();
        const c = aCategoria(f);
        captura.registrar(cambioUpsert(categoriasGasto, f));
        return c;
      },
    },

    gastos: {
      porProyecto: (proyectoId) =>
        consulta().where(and(eq(gastosProyecto.proyectoId, proyectoId), vigente))
          .orderBy(desc(gastosProyecto.fecha), desc(gastosProyecto.id)).all().map((f) => aGasto(/** @type {any} */ (f))),
      porId: gastoPorId,
      insertar: (d, creadoEn) => {
        const f = bd.insert(gastosProyecto).values({ ...d, creadoEn }).returning().get();
        captura.registrar(cambioUpsert(gastosProyecto, f));
        return /** @type {GastoProyecto} */ (gastoPorId(f.id));
      },
      actualizar: (id, d) => {
        const f = bd.update(gastosProyecto).set(d)
          .where(and(eq(gastosProyecto.id, id), vigente)).returning().get();
        if (f) captura.registrar(cambioUpsert(gastosProyecto, f));
        return /** @type {GastoProyecto} */ (gastoPorId(id));
      },
      anular: (id, a) => {
        const f = bd.update(gastosProyecto).set({ anuladoEn: a.en, anuladoPor: a.por, motivoAnulacion: a.motivo })
          .where(and(eq(gastosProyecto.id, id), vigente)).returning().get();
        if (f) captura.registrar(cambioUpsert(gastosProyecto, f));
      },
    },
  };
};
