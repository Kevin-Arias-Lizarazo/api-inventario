// @ts-check
// Platform tables of inventario.db: users, access levels, audit trail, login attempts.
// Column names match the Hibernate schema (snake_case).
import { sqliteTable, integer, text, index } from 'drizzle-orm/sqlite-core';

export const usuarios = sqliteTable('usuarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  nombre: text('nombre'),
  nivelAcceso: text('nivel_acceso'),
  activo: integer('activo', { mode: 'boolean' }),
  fechaCreacion: text('fecha_creacion'),
  ultimoAcceso: text('ultimo_acceso'),
  fechaBloqueo: text('fecha_bloqueo'),
  motivoBloqueo: text('motivo_bloqueo'),
});

export const nivelesAcceso = sqliteTable('niveles_acceso', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  codigo: text('codigo').notNull().unique(),
  nombre: text('nombre'),
  usuarioRaizId: integer('usuario_raiz_id'),
});

// Append-only, hash-chained audit trail (UPDATE/DELETE blocked by triggers in the migration).
export const auditoria = sqliteTable(
  'auditoria',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    fecha: text('fecha').notNull(),
    actorUsuarioId: integer('actor_usuario_id'),
    actorUsername: text('actor_username'),
    actorNivel: text('actor_nivel'),
    actorSesionId: integer('actor_sesion_id'),
    origenIp: text('origen_ip'),
    origenRequestId: text('origen_request_id'),
    origenRuta: text('origen_ruta'),
    accion: text('accion').notNull(),
    entidadTipo: text('entidad_tipo'),
    entidadId: text('entidad_id'),
    cambios: text('cambios').notNull(),
    motivo: text('motivo'),
    resultado: text('resultado').notNull(),
    hashPrevio: text('hash_previo').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [
    index('auditoria_fecha_idx').on(t.fecha),
    index('auditoria_entidad_idx').on(t.entidadTipo, t.entidadId),
    index('auditoria_usuario_idx').on(t.actorUsername),
    index('auditoria_accion_idx').on(t.accion),
  ],
);

// Persistent failed-login counters: by user (progressive delay) and by IP (temporary block).
export const intentosLogin = sqliteTable(
  'intentos_login',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clave: text('clave').notNull(),
    tipo: text('tipo').notNull(),
    fecha: text('fecha').notNull(),
  },
  (t) => [index('intentos_login_clave_idx').on(t.tipo, t.clave, t.fecha)],
);

// One row per applied SQL migration file (owned by plataforma/db/migrador.js).
export const esquemaVersion = sqliteTable('esquema_version', {
  version: text('version').primaryKey(),
  aplicadaEn: text('aplicada_en').notNull(),
  sha256: text('sha256').notNull(),
});
