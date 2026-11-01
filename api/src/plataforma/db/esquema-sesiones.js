// @ts-check
// sesiones.db tables (separate file from inventario.db).
import { sqliteTable, integer, text, index } from 'drizzle-orm/sqlite-core';

export const sesiones = sqliteTable(
  'sesiones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accessHash: text('access_hash').notNull().unique(),
    refreshHash: text('refresh_hash').notNull().unique(),
    sseHash: text('sse_hash'),
    accessVence: text('access_vence').notNull(),
    usuarioId: integer('usuario_id').notNull(),
    username: text('username').notNull(),
    rol: text('rol').notNull(),
    permisos: text('permisos'),
    fechaCreacion: text('fecha_creacion').notNull(),
    fechaFin: text('fecha_fin').notNull(),
    bloqueada: integer('bloqueada', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('sesiones_usuario_idx').on(t.usuarioId), index('sesiones_sse_idx').on(t.sseHash)],
);

// Hashes of refresh tokens already rotated: presenting one again revokes the session.
export const refreshRotados = sqliteTable('refresh_rotados', {
  hash: text('hash').primaryKey(),
  sesionId: integer('sesion_id').notNull(),
  fecha: text('fecha').notNull(),
});

// Store for express-rate-limit so counters survive restarts.
export const limites = sqliteTable('limites', {
  clave: text('clave').primaryKey(),
  hits: integer('hits').notNull(),
  reinicio: integer('reinicio').notNull(),
});

export const versionSesiones = sqliteTable('esquema_version', {
  version: text('version').primaryKey(),
  aplicadaEn: text('aplicada_en').notNull(),
  sha256: text('sha256').notNull(),
});
