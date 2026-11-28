// @ts-check
// Applies numbered SQL files (NNNN_name.sql) in order, each in its own transaction,
// recording them in `esquema_version`. An applied file whose content changed aborts startup.
// Line endings are not a change (C23): Git for Windows with core.autocrlf=true checks the files
// out with CRLF, so the stored digest is compared against the LF, raw and CRLF forms.
// The read-only helpers (pending versions, version check) serve the copy before migrating (C30)
// and the restore validation (C03). Never use `drizzle-kit push`.
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

/** @param {string} texto */
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

/**
 * Digests that identify one migration file regardless of its line endings.
 * `canonico` (content with LF line endings) is stored for newly applied files. `aceptados` also
 * holds the raw and the all-CRLF digests, so databases migrated before C23 from a Windows checkout
 * (raw CRLF digest) or from Linux (LF digest) keep starting. Reusable to validate the
 * esquema_version rows of a backup against the migration files.
 * @param {string | Uint8Array} contenido file content; bytes are decoded as UTF-8 (BOM kept)
 * @returns {{ canonico: string, aceptados: string[] }}
 */
export const shasMigracion = (contenido) => {
  const texto = typeof contenido === 'string' ? contenido : Buffer.from(contenido).toString('utf8');
  const lf = texto.replaceAll('\r\n', '\n');
  const canonico = sha256(lf);
  return { canonico, aceptados: [...new Set([canonico, sha256(texto), sha256(lf.replaceAll('\n', '\r\n'))])] };
};

/**
 * True when a stored esquema_version digest still matches the file content (any line ending).
 * @param {string} guardado
 * @param {string | Uint8Array} contenido
 */
export const migracionIntacta = (guardado, contenido) => shasMigracion(contenido).aceptados.includes(guardado);

/** @typedef {{ version: string, contenido: string }} Migracion */
/** @typedef {{ version: string, sha256: string }} VersionAplicada */

/**
 * Migration files of a directory in apply order (NNNN_name.sql).
 * @param {string} dir
 * @returns {Migracion[]}
 */
export const leerMigraciones = (dir) => readdirSync(dir)
  .filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f))
  .sort()
  .map((archivo) => ({ version: archivo.replace(/\.sql$/, ''), contenido: readFileSync(path.join(dir, archivo), 'utf8') }));

/**
 * esquema_version rows of a database (read-only); none when the table does not exist.
 * @param {import('better-sqlite3').Database} sqlite
 * @returns {VersionAplicada[]}
 */
export const leerVersiones = (sqlite) => {
  if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'esquema_version'").get()) return [];
  return /** @type {{ version: unknown, sha256: unknown }[]} */ (sqlite.prepare('SELECT version, sha256 FROM esquema_version').all())
    .map((r) => ({ version: String(r.version), sha256: String(r.sha256) }));
};

/**
 * Versions of `dir` that the database has not applied yet (read-only).
 * @param {import('better-sqlite3').Database} sqlite
 * @param {string} dir
 * @returns {string[]}
 */
export const migracionesPendientes = (sqlite, dir) => {
  const aplicadas = new Set(leerVersiones(sqlite).map((v) => v.version));
  return leerMigraciones(dir).map((m) => m.version).filter((v) => !aplicadas.has(v));
};

/**
 * Checks esquema_version rows against this app's migration files (C03): `desconocidas` are
 * versions the app does not have (a newer or different build); `alteradas` have a digest that
 * matches no line-ending form of the file with the same name (migracionIntacta).
 * @param {VersionAplicada[]} filas
 * @param {Migracion[]} migraciones
 * @returns {{ desconocidas: string[], alteradas: string[] }}
 */
export const compararVersiones = (filas, migraciones) => {
  const porVersion = new Map(migraciones.map((m) => [m.version, m.contenido]));
  /** @type {string[]} */
  const desconocidas = [];
  /** @type {string[]} */
  const alteradas = [];
  for (const f of filas) {
    const contenido = porVersion.get(f.version);
    if (contenido === undefined) desconocidas.push(f.version);
    else if (!migracionIntacta(f.sha256, contenido)) alteradas.push(f.version);
  }
  return { desconocidas, alteradas };
};

/**
 * @param {import('better-sqlite3').Database} sqlite
 * @param {string} dir directory with the .sql files
 * @param {{ ahoraIso: () => string }} reloj
 * @returns {string[]} versions applied in this run
 */
export const migrar = (sqlite, dir, reloj) => {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS esquema_version (
    version TEXT PRIMARY KEY, aplicada_en TEXT NOT NULL, sha256 TEXT NOT NULL)`);
  const aplicadas = new Map(
    /** @type {{ version: string, sha256: string }[]} */ (sqlite.prepare('SELECT version, sha256 FROM esquema_version').all())
      .map((r) => [r.version, r.sha256]),
  );
  /** @type {string[]} */
  const nuevas = [];
  for (const { version, contenido } of leerMigraciones(dir)) {
    const sha = shasMigracion(contenido).canonico;
    const previa = aplicadas.get(version);
    if (previa) {
      if (!migracionIntacta(previa, contenido)) throw new Error(`Migration ${version} was modified after being applied`);
      continue;
    }
    sqlite.transaction(() => {
      sqlite.exec(contenido.replaceAll('--> statement-breakpoint', ''));
      sqlite.prepare('INSERT INTO esquema_version (version, aplicada_en, sha256) VALUES (?, ?, ?)').run(version, reloj.ahoraIso(), sha);
    })();
    nuevas.push(version);
  }
  return nuevas;
};
