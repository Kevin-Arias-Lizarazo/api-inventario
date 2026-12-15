// @ts-check
// Capture port of the sync outbox (S3, docs/api-inventario/sincronizacion-nube.md §2.3).
// A repository writes through Drizzle and then declares the resulting row here; the port turns it
// into the protocol change {tabla, op, clave, fila} (protocolo §2.2) with SQL column names.
// The buffer rides the transaction levels of plataforma/db/transaccion.js: a change registered
// inside transaccion() travels in the open level, is merged into the parent when a savepoint
// releases and is dumped to the outbox once when the outermost level commits (P12: one event per
// local transaction); a rollback discards it. Outside a transaction there is no level to ride, so
// the change is dumped at once: the same accepted non-atomicity described in cola.js.

/** @typedef {import('./cola.js').Cambio} Cambio */

/**
 * What a repository declares for one written row: `fila` is the resulting row image (null for a
 * baja) with the Drizzle property names; the port renames them to their SQL column names.
 * @typedef {{
 *   tabla: string,
 *   op: 'alta' | 'cambio' | 'baja',
 *   clave: object,
 *   fila?: object | null,
 * }} Captura
 */

/** Port the repositories receive. @typedef {{ registrar: (captura: Captura) => void }} PuertoCaptura */

/** @typedef {PuertoCaptura & { volcar: (cambios: Cambio[]) => void }} CapturaTransaccional */

/** Tables the cloud never replicates (protocolo §2.7): registering one is a capture bug. */
const TABLAS_NO_REPLICADAS = new Set(['auditoria', 'intentos_login', 'esquema_version', 'sesiones']);

/**
 * Every Drizzle property of esquema/*.js is the camelCase of its SQL column name; the cloud wants
 * the SQL name. A name that is already snake_case is returned untouched.
 * @param {string} clave
 * @returns {string}
 */
const columnaSql = (clave) => clave.replace(/[A-Z]/g, (letra) => `_${letra.toLowerCase()}`);

/**
 * JCS-strict scalar: no undefined, NaN, Infinity, Date, bigint, objects or arrays.
 * @param {unknown} valor
 * @returns {boolean}
 */
const valorValido = (valor) => {
  if (valor === null || typeof valor === 'string' || typeof valor === 'boolean') return true;
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return false;
  return Number.isInteger(valor) ? Number.isSafeInteger(valor) : true;
};

/**
 * `password_hash` is forbidden anywhere inside an event: the cloud answers 400 and stores nothing
 * (protocolo §2.2). Same check as cola.js, repeated here so the port rejects before buffering.
 * @param {unknown} valor
 * @returns {boolean}
 */
const contienePasswordHash = (valor) => {
  if (Array.isArray(valor)) return valor.some(contienePasswordHash);
  if (valor === null || typeof valor !== 'object') return false;
  const objeto = /** @type {Record<string, unknown>} */ (valor);
  return Object.keys(objeto).some((k) => k === 'password_hash' || contienePasswordHash(objeto[k]));
};

/**
 * @param {unknown} clave
 * @returns {Record<string, unknown>}
 */
const aClave = (clave) => {
  if (clave === null || typeof clave !== 'object' || Array.isArray(clave)) {
    throw new Error('Captura rechazada: clave debe ser un objeto con la columna de clave primaria');
  }
  /** @type {Record<string, unknown>} */
  const columnas = {};
  for (const [nombre, valor] of Object.entries(/** @type {Record<string, unknown>} */ (clave))) {
    if (valor === undefined) continue;
    if (!valorValido(valor)) throw new Error(`Captura rechazada: clave.${nombre} no es un valor JSON válido`);
    columnas[columnaSql(nombre)] = valor;
  }
  if (Object.keys(columnas).length === 0) {
    throw new Error('Captura rechazada: clave debe ser un objeto con la columna de clave primaria');
  }
  return columnas;
};

/**
 * Row image as the cloud expects it: SQL column names, no `password_hash` (the column exists
 * locally as notNull and does not exist in the cloud, v1.js), JSON scalars only.
 * @param {string} tabla
 * @param {unknown} fila
 * @returns {Record<string, unknown>}
 */
const aFila = (tabla, fila) => {
  if (fila === null || typeof fila !== 'object' || Array.isArray(fila)) {
    throw new Error(`Captura rechazada: ${tabla} necesita la fila resultante`);
  }
  /** @type {Record<string, unknown>} */
  const columnas = {};
  for (const [nombre, valor] of Object.entries(/** @type {Record<string, unknown>} */ (fila))) {
    if (valor === undefined) continue;
    const columna = columnaSql(nombre);
    if (columna === 'password_hash') continue;
    columnas[columna] = valor;
  }
  if (contienePasswordHash(columnas)) {
    throw new Error('Captura rechazada: password_hash: no se permite replicar contraseñas');
  }
  for (const [columna, valor] of Object.entries(columnas)) {
    if (!valorValido(valor)) throw new Error(`Captura rechazada: ${tabla}.${columna} no es un valor JSON válido`);
  }
  return columnas;
};

/**
 * @param {Captura} captura
 * @returns {Cambio}
 */
const aCambio = ({ tabla, op, clave, fila }) => {
  if (typeof tabla !== 'string' || tabla === '') {
    throw new Error('Captura rechazada: tabla debe ser el nombre de una tabla');
  }
  if (TABLAS_NO_REPLICADAS.has(tabla)) {
    throw new Error(`Captura rechazada: la tabla ${tabla} no se replica en la nube`);
  }
  if (op !== 'alta' && op !== 'cambio' && op !== 'baja') {
    throw new Error('Captura rechazada: op debe ser "alta", "cambio" o "baja"');
  }
  const claveSql = aClave(clave);
  if (op === 'baja') return { tabla, op: 'borrar', clave: claveSql };
  const filaSql = aFila(tabla, fila);
  // The cloud requires the primary key of the row image to match the key of the change.
  for (const [columna, valor] of Object.entries(claveSql)) {
    if (filaSql[columna] !== valor) {
      throw new Error(`Captura rechazada: ${tabla}.${columna} debe coincidir con la clave`);
    }
  }
  return { tabla, op: 'upsert', clave: claveSql, fila: filaSql };
};

/**
 * @param {{
 *   cola: Pick<import('./cola.js').ColaSalida, 'agregarEvento'> | null | undefined,
 *   enNivel?: (cambio: Cambio) => boolean,
 * }} deps `cola` is the outbox (abrirCola); `enNivel` is the transaction buffer hook that returns
 *   true when the change was buffered in the open level (null-safe: sin cola no hay volcado)
 * @returns {CapturaTransaccional}
 */
export const crearCaptura = ({ cola, enNivel = () => false }) => {
  /** @param {Cambio[]} cambios */
  const volcar = (cambios) => {
    if (cambios.length === 0) return;
    if (cola == null || typeof cola.agregarEvento !== 'function') {
      throw new Error('Captura sin cola de salida: falta cablear abrirCola en main.js');
    }
    cola.agregarEvento(cambios);
  };

  /** @type {PuertoCaptura} */
  const puerto = {
    registrar: (captura) => {
      const cambio = aCambio(captura);
      if (enNivel(cambio)) return;
      // No open transaction level: dumped at once (accepted non-atomicity, see cola.js).
      volcar([cambio]);
    },
  };

  return { ...puerto, volcar };
};

/** No-op port for repositories built without an outbox (isolated tests, before the main.js wiring). */
export const CAPTURA_NULA = /** @type {CapturaTransaccional} */ ({ registrar: () => {}, volcar: () => {} });
