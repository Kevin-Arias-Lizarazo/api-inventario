// @ts-check
// Projects (work sites). Column names match Hibernate (snake_case).
import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, index } from 'drizzle-orm/sqlite-core';

export const proyectos = sqliteTable(
  'proyectos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    codigo: text('codigo'),
    nombre: text('nombre'),
    cliente: text('cliente'),
    ubicacion: text('ubicacion'),
    descripcion: text('descripcion'),
    fechaInicio: text('fecha_inicio'),
    fechaFin: text('fecha_fin'),
    estado: text('estado'),
  },
  (t) => [
    index('proyectos_nombre_idx').on(t.nombre),
    // Case-insensitive name check (migration 0010).
    index('proyectos_nombre_lower_idx').on(sql`lower(${t.nombre})`),
    index('proyectos_estado_idx').on(t.estado),
    index('proyectos_cliente_idx').on(t.cliente),
    index('proyectos_codigo_idx').on(t.codigo),
  ],
);
