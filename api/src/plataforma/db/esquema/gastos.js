// @ts-check
// Project expenses (0008): expense categories (catalog, deactivated instead of deleted) and the
// expenses of a project (C4: voided, never deleted). Money in INTEGER cents.
import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, index } from 'drizzle-orm/sqlite-core';

export const categoriasGasto = sqliteTable(
  'categorias_gasto',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nombre: text('nombre').notNull().unique(),
    activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
  },
  // Case-insensitive name check (migration 0010).
  (t) => [index('categorias_gasto_nombre_lower_idx').on(sql`lower(${t.nombre})`)],
);

export const gastosProyecto = sqliteTable(
  'gastos_proyecto',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    proyectoId: integer('proyecto_id').notNull(),
    fecha: text('fecha').notNull(),
    categoriaId: integer('categoria_id').notNull(),
    descripcion: text('descripcion'),
    proveedorId: integer('proveedor_id'),
    montoCentavos: integer('monto_centavos').notNull(),
    creadoEn: text('creado_en').notNull(),
    anuladoEn: text('anulado_en'),
    anuladoPor: text('anulado_por'),
    motivoAnulacion: text('motivo_anulacion'),
  },
  (t) => [
    index('gastos_proyecto_proyecto_idx').on(t.proyectoId),
    index('gastos_proyecto_fecha_idx').on(t.fecha),
  ],
);
