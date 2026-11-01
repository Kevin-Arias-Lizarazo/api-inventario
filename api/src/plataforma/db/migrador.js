// @ts-check
// Applies numbered SQL files (NNNN_name.sql) in order, each in its own transaction,
// recording them in `esquema_version`. An applied file whose content changed aborts startup.
// Never use `drizzle-kit push`.
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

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
  const archivos = readdirSync(dir).filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f)).sort();
  /** @type {string[]} */
  const nuevas = [];
  for (const archivo of archivos) {
    const version = archivo.replace(/\.sql$/, '');
    const contenido = readFileSync(path.join(dir, archivo), 'utf8');
    const sha = createHash('sha256').update(contenido).digest('hex');
    const previa = aplicadas.get(version);
    if (previa) {
      if (previa !== sha) throw new Error(`Migration ${version} was modified after being applied`);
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
