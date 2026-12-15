// @ts-check
// Schema of the sync outbox (sincronizacion.db, a file of its own) and its versioned migrations.
// The outbox has no Drizzle schema and adds no SQL file to drizzle/principal: inventario.db keeps
// 0000..0010, which is exactly what ESQUEMA_VERSION = 1 describes to the cloud (protocolo §2.7).

/**
 * `schemaVersion` sent in every batch (protocolo §2.2, P14). Valid while inventario.db stays at
 * migrations 0000..0010; the outbox lives in another file and does not change that count.
 */
export const ESQUEMA_VERSION = 1;

/**
 * @typedef {{
 *   version: number,
 *   sql: string,
 * }} MigracionCola
 */

/**
 * Ordered CREATE TABLE steps of the outbox file. One event row per local transaction (P12):
 * id monotonic, estado pendiente/confirmado, cambios a JSON array of {tabla, op, clave, fila} and
 * seq_evento assigned by the chain when the event is sent (null until then).
 * @type {MigracionCola[]}
 */
export const MIGRACIONES = [
  {
    version: 1,
    sql: `
CREATE TABLE cambios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmado')),
  creado_en TEXT NOT NULL,
  cambios TEXT NOT NULL,
  seq_evento INTEGER
);
CREATE INDEX cambios_estado_id_idx ON cambios (estado, id);
CREATE UNIQUE INDEX cambios_seq_evento_idx ON cambios (seq_evento) WHERE seq_evento IS NOT NULL;
`,
  },
];

/** Highest migration this build knows; a database above it was written by a newer build. */
export const VERSION_COLA = MIGRACIONES.reduce((maxima, m) => Math.max(maxima, m.version), 0);

/**
 * Applies the pending outbox migrations, each in its own transaction, recording them in the
 * outbox's own `esquema_version` table (same idea as plataforma/db/migrador.js, without SQL files
 * or content digests; this file is never restored from a backup nor compared with C03).
 * @param {import('better-sqlite3').Database} sqlite
 * @param {{ ahoraIso: () => string }} reloj
 * @returns {number[]} versions applied in this run
 */
export const migrarCola = (sqlite, reloj) => {
  sqlite.exec('CREATE TABLE IF NOT EXISTS esquema_version (version INTEGER PRIMARY KEY, aplicada_en TEXT NOT NULL)');
  const aplicadas = new Set(
    /** @type {{ version: unknown }[]} */ (sqlite.prepare('SELECT version FROM esquema_version').all())
      .map((f) => Number(f.version)),
  );
  const futura = [...aplicadas].find((v) => v > VERSION_COLA);
  if (futura !== undefined) {
    throw new Error(`Sync queue schema version ${futura} is newer than this build (${VERSION_COLA})`);
  }
  /** @type {number[]} */
  const nuevas = [];
  for (const migracion of MIGRACIONES) {
    if (aplicadas.has(migracion.version)) continue;
    sqlite.transaction(() => {
      sqlite.exec(migracion.sql);
      sqlite.prepare('INSERT INTO esquema_version (version, aplicada_en) VALUES (?, ?)')
        .run(migracion.version, reloj.ahoraIso());
    })();
    nuevas.push(migracion.version);
  }
  return nuevas;
};
