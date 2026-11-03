// @ts-check
// Assignments domain: tools to employees, materials and consumables to projects, and the scan
// flows (simple blocks, FIFO lots, express creation/increment). Pure rules with the exact Java
// messages. Assignments are voided (C4); stock only changes through inventory movements.
import { invalido } from '#nucleo/errores.js';

// ---- Related catalog rows (serialized like Java's Mapeador) ----

/**
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, documento: string | null,
 *   cargo: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 *   fechaIngreso: string | null, hojaVida: string | null, fotoUrl: string | null,
 * }} Empleado
 */

/**
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, cliente: string | null,
 *   ubicacion: string | null, descripcion: string | null, fechaInicio: string | null,
 *   fechaFin: string | null, estado: string | null,
 * }} Proyecto
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, codigo: string | null,
 *   descripcion: string | null, fotoUrl: string | null, cantidadTotal: number | null,
 *   cantidadDanada: number | null, cantidadPerdida: number | null,
 *   ultimoCosto: number | null, stockMinimo: number | null,
 * }} Herramienta
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, unidad: string | null,
 *   stock: number | null, ultimoCosto: number | null, stockMinimo: number | null,
 *   descripcion: string | null, fotoUrl: string | null,
 * }} Material
 */

/**
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, marca: string | null,
 *   unidad: string | null, stock: number | null, ultimoCosto: number | null,
 *   stockMinimo: number | null, descripcion: string | null, fotoUrl: string | null,
 * }} Consumible
 */

// ---- Assignments ----

/**
 * @typedef {{
 *   lugar: string | null, fecha: string | null, devuelta: boolean | null,
 *   fechaDevolucion: string | null, cantidad: number | null,
 *   empleadoId: number | null, herramientaId: number | null,
 * }} DatosAsignacionHerramienta
 */

/**
 * @typedef {DatosAsignacionHerramienta & {
 *   id: number, empleado: Empleado | null, herramienta: Herramienta | null,
 * }} AsignacionHerramienta
 */

/**
 * costoUnitarioCentavos: weighted average cost snapshot taken when the assignment is created
 * (or its product changes); omitted (undefined) on writes that keep the stored snapshot.
 * @typedef {{
 *   cantidad: number | null, fecha: string | null, observacion: string | null,
 *   movimientoId: number | null, materialId: number | null, proyectoId: number | null,
 *   costoUnitarioCentavos?: number | null,
 * }} DatosAsignacionMaterial
 */

/**
 * @typedef {DatosAsignacionMaterial & {
 *   id: number, material: Material | null, proyecto: Proyecto | null,
 * }} AsignacionMaterial
 */

/**
 * cantidad is BigDecimal in Java. costoUnitarioCentavos: same snapshot rule as materials.
 * @typedef {{
 *   cantidad: number | null, fecha: string | null, observacion: string | null,
 *   consumibleId: number | null, proyectoId: number | null,
 *   costoUnitarioCentavos?: number | null,
 * }} DatosAsignacionConsumible
 */

/**
 * @typedef {DatosAsignacionConsumible & {
 *   id: number, consumible: Consumible | null, proyecto: Proyecto | null,
 * }} AsignacionConsumible
 */

/**
 * Body of POST/PUT /api/asignaciones-herramientas (nested objects reduced to their ids).
 * @typedef {{
 *   lugar?: string | null, fecha?: string | null, devuelta?: boolean | null,
 *   fechaDevolucion?: string | null, cantidad?: number | null,
 *   empleadoId?: number | null, herramientaId?: number | null,
 * }} ComandoAsignacionHerramienta
 */

/**
 * Body of POST/PUT for material and consumable assignments.
 * @typedef {{
 *   cantidad?: number | null, fecha?: string | null, observacion?: string | null,
 *   productoId?: number | null, proyectoId?: number | null,
 * }} ComandoAsignacionProyecto
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/**
 * Java String concatenation prints null as "null".
 * @param {unknown} v
 */
export const texto = (v) => (v == null ? 'null' : String(v));

/**
 * Java AsignacionHerramientaAplicacion.derivarCantidad: signed quantity (negative = returned);
 * a missing or zero quantity falls back to -1 when the body says devuelta=true, else 1.
 * @param {number | null | undefined} cantidad
 * @param {boolean | null | undefined} devuelta
 */
export const derivarCantidad = (cantidad, devuelta) => {
  if (cantidad != null && cantidad !== 0) return cantidad;
  return devuelta === true ? -1 : 1;
};

/** @param {Herramienta} h */
const danada = (h) => h.cantidadDanada ?? 0;
/** @param {Herramienta} h */
const perdida = (h) => h.cantidadPerdida ?? 0;

/**
 * Units free for a new assignment (Java: total - asignada - danada - perdida).
 * @param {Herramienta} h
 * @param {number} asignada
 */
export const disponibleHerramienta = (h, asignada) => (h.cantidadTotal ?? 0) - asignada - danada(h) - perdida(h);

/**
 * Java actualizar: availability excludes the assignment being edited (only its positive quantity).
 * @param {Herramienta} h
 * @param {number} sumaActivas active units of the tool, all assignments included
 * @param {number | null} cantidadActual quantity currently stored in the edited assignment
 * @param {number} nuevaCantidad
 */
export const validarDisponibleEdicion = (h, sumaActivas, cantidadActual, nuevaCantidad) => {
  const ocupadasActual = cantidadActual != null && cantidadActual > 0 ? cantidadActual : 0;
  const ocupadas = sumaActivas - ocupadasActual + danada(h) + perdida(h);
  if ((h.cantidadTotal ?? 0) - ocupadas < nuevaCantidad) throw invalido(SIN_UNIDADES);
};

export const SIN_UNIDADES = 'No hay unidades disponibles de esta herramienta';
export const STOCK_INSUFICIENTE_EGRESO = 'Stock insuficiente para realizar el egreso';
export const STOCK_INSUFICIENTE_ASIGNAR = 'Stock insuficiente para asignar esa cantidad';

/**
 * Java validarCantidad (materials and consumables).
 * @param {number | null | undefined} cantidad
 * @returns {number}
 */
export const validarCantidadPositiva = (cantidad) => {
  if (cantidad == null || cantidad <= 0) throw invalido('La cantidad debe ser mayor a cero');
  return cantidad;
};

/**
 * Observation of the EGRESO linked to a material or consumable assignment (Java D3).
 * @param {number} asignacionId
 */
export const observacionAsignacion = (asignacionId) => `Asignación #${asignacionId}`;

/**
 * Observation of the compensating INGRESO for consumable assignments created before the port
 * (Java changed the stock directly, so they have no labelled movement to void).
 * @param {number} asignacionId
 */
export const observacionReverso = (asignacionId) => `Reverso de la asignación #${asignacionId}`;

// ---- Scan codes ----

/**
 * Java codigo.matches("^" + letra + "\\d+$").
 * @param {string | null | undefined} codigo
 * @param {string} letras character class content, e.g. "E" or "HC"
 */
export const esCodigo = (codigo, letras) => codigo != null && new RegExp(`^[${letras}]\\d+$`).test(codigo);

// ---- Simple scan blocks (Java EscaneoBloqueProcesador) ----

/** @typedef {'AH' | 'DH' | 'AC'} OperacionBloque */

/** @typedef {{ codigo: string | null, cantidad: number | null }} ItemEscaneo */

/**
 * @typedef {{ operacion: string | null, destinoCodigo: string | null, items: ItemEscaneo[] | null }} BloqueEscaneo
 */

/**
 * @typedef {{
 *   operacion: string | null, destinoCodigo: string | null, ok: boolean, mensaje: string | null,
 *   registrosCreados: number,
 * }} ResultadoBloque
 */

/** @param {string | null} op @returns {op is OperacionBloque} */
const esOperacion = (op) => op === 'AH' || op === 'DH' || op === 'AC';

/**
 * Java EscaneoBloqueProcesador.validar (same order and messages).
 * @param {BloqueEscaneo} bloque
 * @returns {OperacionBloque}
 */
export const validarBloque = (bloque) => {
  const op = bloque.operacion;
  if (!esOperacion(op)) throw invalido('Código de operación inválido');
  if (bloque.items == null || bloque.items.length === 0) throw invalido('El bloque no tiene ítems');
  if (bloque.destinoCodigo == null || bloque.destinoCodigo.trim() === '') throw invalido('Falta el código de destino');
  const letraDestino = op === 'AH' || op === 'DH' ? 'E' : 'P';
  if (!esCodigo(bloque.destinoCodigo, letraDestino)) throw invalido(`Código inválido: "${bloque.destinoCodigo}"`);
  const letraItem = op === 'AC' ? 'C' : 'H';
  for (const item of bloque.items) {
    if (item.codigo == null || item.cantidad == null || item.cantidad <= 0) throw invalido('Ítem con código o cantidad inválida');
    if (!esCodigo(item.codigo, letraItem)) throw invalido(`Código inválido: "${item.codigo}"`);
  }
  return op;
};

/** @param {ItemEscaneo} item */
export const cantidadItem = (item) => item.cantidad ?? 1;

// ---- FIFO returns (shared by blocks and lots) ----

/**
 * @typedef {{ id: number, cantidad: number | null }} FilaAbierta
 */

/**
 * @typedef {{ id: number, cantidad: number, cerrada: boolean }} CambioDevolucion
 */

/**
 * Sum of the positive quantities of the open rows.
 * @param {FilaAbierta[]} filas
 */
export const sumaAbiertas = (filas) =>
  filas.reduce((s, f) => (f.cantidad != null && f.cantidad > 0 ? s + f.cantidad : s), 0);

/**
 * Java FIFO return: takes units from the oldest open rows (id asc) until `cantidad` is covered.
 * A row that reaches 0 is closed (devuelta=true + fechaDevolucion). Caller checks coverage first.
 * @param {FilaAbierta[]} filas open rows ordered by id asc
 * @param {number} cantidad
 * @returns {CambioDevolucion[]}
 */
export const planFifo = (filas, cantidad) => {
  /** @type {CambioDevolucion[]} */
  const cambios = [];
  let restante = cantidad;
  for (const f of filas) {
    if (restante <= 0) break;
    if (f.cantidad == null || f.cantidad <= 0) continue;
    const tomar = Math.min(restante, f.cantidad);
    const nueva = f.cantidad - tomar;
    restante -= tomar;
    cambios.push({ id: f.id, cantidad: nueva, cerrada: nueva === 0 });
  }
  return cambios;
};

// ---- Scan lots (Java LoteEscaneoProcesador) ----

/** @typedef {'ASIGNACION' | 'DEVOLUCION'} TipoLote */

/** @typedef {{ id: number | null, cantidad: string | number | null }} DevolucionAsignacion */

/**
 * @typedef {{
 *   codigo: string | null, cantidad: string | number | null,
 *   asignaciones: DevolucionAsignacion[] | null,
 * }} ItemLote
 */

/**
 * @typedef {{ tipo: TipoLote | null, destinoCodigo: string | null, items: ItemLote[] | null }} LoteEscaneo
 */

/**
 * @typedef {{ codigo: string | null, motivo: string, mensaje: string }} ItemErrorLote
 */

/**
 * @typedef {{
 *   tipo: TipoLote | null, destinoCodigo: string | null, ok: boolean, mensaje: string | null,
 *   registrosCreados: number, errores: ItemErrorLote[], pendientes: ItemErrorLote[],
 * }} ResultadoLote
 */

/**
 * Java new ResultadoLoteEscaneo(tipo, destino, ok, mensaje, registros): empty error lists.
 * @param {TipoLote | null} tipo
 * @param {string | null} destinoCodigo
 * @param {boolean} ok
 * @param {string | null} mensaje
 * @param {number} registros
 * @returns {ResultadoLote}
 */
export const resultadoLote = (tipo, destinoCodigo, ok, mensaje, registros) =>
  ({ tipo, destinoCodigo, ok, mensaje, registrosCreados: registros, errores: [], pendientes: [] });

/**
 * Java buildRejected.
 * @param {TipoLote | null} tipo
 * @param {string | null} destinoCodigo
 * @param {ItemErrorLote[]} errores
 * @param {ItemErrorLote[]} pendientes
 * @returns {ResultadoLote}
 */
export const loteRechazado = (tipo, destinoCodigo, errores, pendientes) =>
  ({ ...resultadoLote(tipo, destinoCodigo, false, 'Lote rechazado', 0), errores, pendientes });

/**
 * Java NullPointerException message when a lot without `tipo` reaches the return phase
 * (applyDevolucion with a null destination); kept so the per-lot result matches.
 */
export const NPE_LOTE_SIN_TIPO = 'Cannot invoke "com.art.inventario.dominio.Empleado.getId()" because "empleado" is null';

// ---- Express (Java EscaneoExpressAplicacion) ----

/** @typedef {'HERRAMIENTA' | 'CONSUMIBLE'} TipoExpress */

/** @typedef {{ ok: boolean, mensaje: string, id: number, codigo: string | null }} ResultadoExpress */

/**
 * @typedef {{
 *   tipo: TipoExpress | null, codigo: string | null, nombre: string | null, marca: string | null,
 *   unidad: string | null, cantidadTotal: number | null,
 * }} CreacionExpress
 */

/**
 * Java crearItem validation (same order and messages).
 * @param {CreacionExpress} r
 * @returns {{ tipo: TipoExpress, codigo: string, nombre: string, marca: string }}
 */
export const validarCreacionExpress = (r) => {
  if (r.tipo == null) throw invalido('El tipo es obligatorio');
  if (r.codigo == null || r.codigo.trim() === '') throw invalido('El código es obligatorio');
  if (!esCodigo(r.codigo, 'HC')) throw invalido(`Formato de código inválido: ${r.codigo}`);
  if (r.nombre == null || r.nombre.trim() === '') throw invalido('El nombre es obligatorio');
  if (r.marca == null || r.marca.trim() === '') throw invalido('La marca es obligatoria');
  const letra = r.codigo.slice(0, 1);
  if (r.tipo === 'HERRAMIENTA') {
    if (letra !== 'H') throw invalido('Código de herramienta inválido: debe empezar con H');
    if (r.cantidadTotal == null || r.cantidadTotal < 1) throw invalido('La cantidad total debe ser mayor a cero');
  } else {
    if (letra !== 'C') throw invalido('Código de consumible inválido: debe empezar con C');
    if (r.unidad == null || r.unidad.trim() === '') throw invalido('La unidad es obligatoria');
  }
  return { tipo: r.tipo, codigo: r.codigo, nombre: r.nombre, marca: r.marca };
};
