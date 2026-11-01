// @ts-check
// Ports shared by every use case. Implemented in main.js (composition root); use cases
// receive them by injection and never import the platform.

/**
 * Runs fn inside a synchronous database transaction (nested calls use savepoints).
 * Async work (bcrypt, files) must happen BEFORE calling it.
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
 * SSE publisher. Call AFTER the transaction commits.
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
