// @ts-check
// Ports shared by every use case. Implemented in main.js (composition root); use cases
// receive them by injection and never import the platform.

/**
 * Runs fn inside a synchronous database transaction (nested calls use savepoints).
 * Async work (bcrypt, files) must happen BEFORE calling it. Change notifications issued while
 * it is open are published once per resource after the outermost commit and discarded when
 * fn throws (C16; see plataforma/db/transaccion.js).
 * @typedef {<T>(fn: () => T) => T} Transaccion
 */

/**
 * Who/where of the current request, opaque to use cases (built by ruta()).
 * @typedef {{
 *   actor: { usuarioId: number | null, username: string | null, nivel: string | null, sesionId: number | null },
 *   origen: { ip: string | null, requestId: string | null, ruta: string | null },
 * }} ContextoAuditoria
 */

/**
 * Audit trail. Call inside the transaction of the change.
 * accion format: "recurso.accion" (lowercase), e.g. "proveedores.crear".
 * @typedef {{
 *   registrar: (ctx: ContextoAuditoria, evento: {
 *     accion: string,
 *     entidad?: { tipo: string, id: string | number | null } | null,
 *     antes?: unknown,
 *     despues?: unknown,
 *     motivo?: string | null,
 *     resultado?: string,
 *   }) => unknown,
 * }} Auditor
 */

/**
 * SSE publisher (resource name only). Use cases call it after their own transaction; when that
 * transaction is nested in an outer one (e.g. an import row), the notification is buffered and
 * published once after the outermost commit, or discarded on rollback (C16). Outside any
 * transaction it is published immediately.
 * @typedef {{ publicar: (recurso: string) => void }} Notificador
 */

/**
 * Signs/normalizes stored file URLs (C1).
 * @typedef {{
 *   firmar: (url: string | null | undefined) => string | null,
 *   normalizar: (url: string | null | undefined) => string | null,
 * }} FirmadorUrls
 */

export {};
