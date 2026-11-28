// @ts-check
// Schema integrity of the main database (C03):
// - canonical SQL of the append-only triggers of `auditoria` (0001_auditoria_seguridad.sql);
// - startup repair of those triggers (created if missing, recreated if different);
// - comparison of a backup's sqlite_master against the live schema: a restore may only bring
//   objects the app itself creates (fewer is fine: an older schema version is migrated later).

/** @typedef {{ tipo: string, nombre: string, tabla: string, sql: string | null }} ObjetoEsquema */
/** @typedef {{ nombre: string, accion: 'creado' | 'reemplazado' }} TriggerReparado */
/** @typedef {'ok' | 'faltantes' | 'alterados'} EstadoTriggers */

/**
 * Canonical definition of the triggers created by 0001_auditoria_seguridad.sql. Compared with
 * normalizarSql, so line endings and indentation do not matter.
 * @type {ReadonlyArray<{ nombre: string, sql: string }>}
 */
export const TRIGGERS_AUDITORIA = [
  {
    nombre: 'auditoria_sin_update',
    sql: "CREATE TRIGGER auditoria_sin_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END",
  },
  {
    nombre: 'auditoria_sin_delete',
    sql: "CREATE TRIGGER auditoria_sin_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END",
  },
];

const NOMBRES_TRIGGERS_AUDITORIA = new Set(TRIGGERS_AUDITORIA.map((t) => t.nombre));

/** SQLite internals a backup may carry without a live counterpart. */
const TABLAS_INTERNAS = new Set(['sqlite_sequence']);
const AUTOINDICE = /^sqlite_autoindex_/;

/** Read-only legacy tables kept by 0007_compras_unificadas.sql (created by 0005, never dropped). */
const TABLAS_HEREDADAS = new Set(['facturas', 'lineas_facturas', 'pagos_factura']);

/**
 * Whitespace-insensitive form of a CREATE statement (CRLF checkouts, indentation), without a
 * trailing ";".
 * @param {string | null | undefined} sql
 */
export const normalizarSql = (sql) => String(sql ?? '').replace(/\s+/g, ' ').trim().replace(/\s*;$/, '');

/** @param {string | null | undefined} sql */
const esVirtual = (sql) => /^\s*CREATE\s+VIRTUAL\s+TABLE\b/i.test(String(sql ?? ''));

/**
 * Every object of the main schema of a database.
 * @param {import('better-sqlite3').Database} sqlite
 * @returns {ObjetoEsquema[]}
 */
export const leerObjetos = (sqlite) => /** @type {ObjetoEsquema[]} */ (
  sqlite.prepare('SELECT type AS tipo, name AS nombre, tbl_name AS tabla, sql FROM sqlite_master').all()
);

/**
 * Objects of a backup that the live schema does not have, as "<type> <name>". The same name is
 * not enough: the type and the owning table must match, a table cannot become virtual, and
 * triggers and views (code that runs inside SQLite) must have the live SQL. Allowed without a
 * live counterpart: sqlite_sequence, sqlite_autoindex_* and the legacy invoice tables. The
 * auditoria triggers are left to estadoTriggersAuditoria (canonical SQL, not the live one).
 * @param {ObjetoEsquema[]} respaldo
 * @param {ObjetoEsquema[]} vivo
 * @returns {string[]}
 */
export const objetosAjenos = (respaldo, vivo) => {
  const vivos = new Map(vivo.map((o) => [`${o.tipo} ${o.nombre}`, o]));
  return respaldo
    .filter((o) => {
      if (o.tipo === 'trigger' && NOMBRES_TRIGGERS_AUDITORIA.has(o.nombre)) return false;
      if (o.tipo === 'index' && AUTOINDICE.test(o.nombre)) return false;
      const v = vivos.get(`${o.tipo} ${o.nombre}`);
      if (!v) {
        const permitida = o.tipo === 'table' && (TABLAS_INTERNAS.has(o.nombre) || TABLAS_HEREDADAS.has(o.nombre));
        return !permitida || esVirtual(o.sql);
      }
      if (v.tabla !== o.tabla) return true;
      if (o.tipo === 'table') return esVirtual(o.sql) !== esVirtual(v.sql);
      if (o.tipo === 'trigger' || o.tipo === 'view') return normalizarSql(o.sql) !== normalizarSql(v.sql);
      return false;
    })
    .map((o) => `${o.tipo} ${o.nombre}`);
};

/**
 * State of the append-only triggers of `auditoria` in a schema: all present with the canonical
 * SQL, some missing, or present with another definition.
 * @param {ObjetoEsquema[]} objetos
 * @returns {EstadoTriggers}
 */
export const estadoTriggersAuditoria = (objetos) => {
  /** @type {EstadoTriggers} */
  let estado = 'ok';
  for (const t of TRIGGERS_AUDITORIA) {
    const o = objetos.find((x) => x.nombre === t.nombre);
    if (!o) return 'faltantes';
    if (o.tipo !== 'trigger' || normalizarSql(o.sql) !== normalizarSql(t.sql)) estado = 'alterados';
  }
  return estado;
};

/**
 * Startup step (C03), after the migrations: the triggers of `auditoria` exist with their canonical
 * SQL. Missing -> created; different -> dropped and created again. Idempotent and in one
 * transaction (a savepoint when nested); `alReparar` runs inside it, so a repair and its audit
 * event commit or roll back together. No-op while `auditoria` does not exist.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {(reparados: TriggerReparado[]) => void} [alReparar]
 * @returns {TriggerReparado[]}
 */
export const asegurarTriggersAuditoria = (sqlite, alReparar) => sqlite.transaction(() => {
  if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auditoria'").get()) return [];
  /** @type {TriggerReparado[]} */
  const reparados = [];
  for (const t of TRIGGERS_AUDITORIA) {
    const actual = /** @type {{ tipo: string, sql: string | null } | undefined} */ (
      sqlite.prepare('SELECT type AS tipo, sql FROM sqlite_master WHERE name = ?').get(t.nombre)
    );
    if (actual?.tipo === 'trigger' && normalizarSql(actual.sql) === normalizarSql(t.sql)) continue;
    // Restored databases are checked against foreign objects, so this only happens by hand.
    if (actual && actual.tipo !== 'trigger') throw new Error(`Schema object "${t.nombre}" is a ${actual.tipo}, not the auditoria trigger`);
    // The names are the constants above, never external input.
    if (actual) sqlite.exec(`DROP TRIGGER ${t.nombre}`);
    sqlite.exec(t.sql);
    reparados.push({ nombre: t.nombre, accion: actual ? 'reemplazado' : 'creado' });
  }
  if (reparados.length) alReparar?.(reparados);
  return reparados;
})();
