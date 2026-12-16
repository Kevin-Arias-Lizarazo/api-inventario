// @ts-check
// T2 initial load from seq 1: after a successful activation, enqueues the current state of the 45
// TABLES_V1 tables as upsert capture events in parent-before-child order (protocolo §2.7), after
// any pending events already in the queue. Rules match capture: no password_hash, no ROOT user
// rows and no ultimo_acceso. Each event is one logical transaction batch (P12). Tables are read
// in keyset pages of FILAS_POR_EVENTO rows so a huge table becomes several bounded JSON events.
import { asc, getTableColumns, getTableName, gt } from 'drizzle-orm';
import * as esquema from '#plataforma/db/esquema/index.js';
import { cambioUpsert } from '#plataforma/db/transaccion.js';
import { cambiosEnviables } from './lote.js';

export const FILAS_POR_EVENTO = 500;

// Order of docs/contratos/protocolo-sincronizacion.md §2.7 (the 45 replicated TABLES_V1 tables).
/** @type {readonly string[]} */
export const ORDEN_TABLAS_V1 = [
  'usuarios', 'niveles_acceso',
  'proveedores', 'compras', 'lineas_compras', 'pagos_compra', 'migracion_compras_notas',
  'facturas', 'lineas_facturas', 'pagos_factura', 'ordenes_compra', 'lineas_ordenes_compra',
  'empleados', 'tipos_contrato', 'prestaciones', 'tipo_contrato_prestacion', 'parametros_legales',
  'contratos', 'contrato_prestacion_calculada', 'contrato_prestacion_extra', 'minutas',
  'entregas_epp', 'entregas_ropa',
  'proyectos',
  'herramientas', 'materiales', 'consumibles', 'epp',
  'movimientos_herramientas', 'movimientos_materiales', 'movimientos_consumibles', 'movimientos_epp',
  'ajustes', 'lineas_ajustes',
  'costos_herramientas', 'costos_materiales', 'costos_consumibles', 'costos_epp',
  'asignaciones_herramientas', 'asignaciones_materiales', 'asignaciones_consumibles',
  'devoluciones', 'lineas_devoluciones',
  'categorias_gasto', 'gastos_proyecto',
];

const TABLAS_POR_NOMBRE = new Map(
  Object.values(esquema).map((tabla) => [getTableName(/** @type {any} */ (tabla)), tabla]),
);
for (const nombre of ORDEN_TABLAS_V1) {
  if (!TABLAS_POR_NOMBRE.has(nombre)) throw new Error(`Falta la tabla replicada ${nombre} en el esquema local`);
}

/** @typedef {import('./dominio.js').CambioCola} CambioCola */
/** @typedef {import('#plataforma/db/conexion.js').Bd} Bd */

/**
 * @typedef {{
 *   ejecutar: () => { tablas: number, eventos: number, filas: number },
 * }} CargaInicial
 */

/**
 * @param {{
 *   bd: Bd,
 *   cola: { registrar: (entrada: { cambios: CambioCola[] }) => unknown },
 *   filasPorEvento?: number,
 * }} deps
 * @returns {CargaInicial}
 */
export const crearCargaInicial = ({ bd, cola, filasPorEvento = FILAS_POR_EVENTO }) => {
  if (!bd || typeof bd.select !== 'function') throw new TypeError('bd: es obligatorio');
  if (!cola || typeof cola.registrar !== 'function') throw new TypeError('cola: es obligatoria');
  if (!Number.isSafeInteger(filasPorEvento) || filasPorEvento < 1) {
    throw new TypeError('filasPorEvento: debe ser un entero mayor o igual que 1');
  }

  /** @returns {Set<number>} */
  const idsUsuarioRaiz = () => {
    const filas = bd.select().from(esquema.nivelesAcceso).all();
    /** @type {Set<number>} */
    const ids = new Set();
    for (const fila of filas) {
      if (typeof fila.codigo === 'string' && fila.codigo.toUpperCase() === 'ROOT'
        && typeof fila.usuarioRaizId === 'number') {
        ids.add(fila.usuarioRaizId);
      }
    }
    return ids;
  };

  /** @param {Record<string, any>} fila @param {Set<number>} raiz */
  const esUsuarioRaiz = (fila, raiz) =>
    (typeof fila.nivelAcceso === 'string' && fila.nivelAcceso.toUpperCase() === 'ROOT')
    || (typeof fila.id === 'number' && raiz.has(fila.id));

  /** @param {string} tabla @param {Record<string, any>} fila */
  const filaEnviable = (tabla, fila) => {
    /** @type {Record<string, unknown>} */
    const copia = { ...fila };
    if (tabla === 'usuarios') {
      delete copia.passwordHash;
      delete copia.ultimoAcceso;
    }
    return copia;
  };

  const ejecutar = () => {
    const raiz = idsUsuarioRaiz();
    let tablas = 0;
    let eventos = 0;
    let filas = 0;
    for (const nombre of ORDEN_TABLAS_V1) {
      const tabla = /** @type {any} */ (TABLAS_POR_NOMBRE.get(nombre));
      const columnas = /** @type {Record<string, any>} */ (getTableColumns(tabla));
      const pk = Object.entries(columnas).find(([, columna]) => columna.primary);
      if (!pk) throw new Error(`La tabla ${nombre} no tiene clave primaria`);
      const [propiedadPk, columnaPk] = pk;
      tablas++;
      /** @type {unknown} */
      let ultimo = null;
      let tieneUltimo = false;
      for (;;) {
        const base = bd.select().from(tabla);
        const filtrada = tieneUltimo ? base.where(gt(columnaPk, ultimo)) : base;
        const pagina = /** @type {Array<Record<string, any>>} */ (
          filtrada.orderBy(asc(columnaPk)).limit(filasPorEvento).all());
        if (pagina.length === 0) break;
        /** @type {CambioCola[]} */
        const cambios = [];
        for (const fila of pagina) {
          ultimo = fila[propiedadPk];
          tieneUltimo = true;
          if (nombre === 'usuarios' && esUsuarioRaiz(fila, raiz)) continue;
          cambios.push(cambioUpsert(tabla, filaEnviable(nombre, fila)));
        }
        const enviables = cambiosEnviables(cambios);
        if (enviables.length > 0) {
          cola.registrar({ cambios: enviables });
          eventos++;
          filas += enviables.length;
        }
        if (pagina.length < filasPorEvento) break;
      }
    }
    return { tablas, eventos, filas };
  };

  return { ejecutar };
};
