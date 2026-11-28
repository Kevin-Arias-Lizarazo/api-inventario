// @ts-check
// Inventory domain: tools, materials, consumables and PPE (catalogs), their stock movements,
// adjustments and restock/expiry alerts. Pure rules with the exact Java messages.
// Catalogs are physically deleted when nothing active references them (as in Java); movements
// and adjustments are voided (C4) and stock is only written through movements.
// Money: ultimoCosto is the last purchase cost in integer cents (C5, column ultimo_costo_centavos).
import { invalido } from '#nucleo/errores.js';

/** @typedef {'HERRAMIENTA' | 'MATERIAL' | 'CONSUMIBLE' | 'EPP'} TipoProducto */
/** @typedef {'INGRESO' | 'EGRESO'} TipoMovimiento */
/** @typedef {'CONTEO' | 'MERMA' | 'SOBRANTE' | 'DANO'} MotivoAjuste */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, codigo: string | null,
 *   descripcion: string | null, fotoUrl: string | null, cantidadTotal: number | null,
 *   cantidadDanada: number | null, cantidadPerdida: number | null,
 *   ultimoCosto: number | null, stockMinimo: number | null,
 * }} Herramienta
 */

/**
 * Serialized tool. cantidadAsignada/cantidadDisponible are only filled by listar/paginar/obtener
 * (Java HerramientaAplicacion); everywhere else they are null (Java Mapeador).
 * @typedef {Herramienta & { cantidadAsignada: number | null, cantidadDisponible: number | null }} HerramientaVista
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, unidad: string | null,
 *   stock: number | null, ultimoCosto: number | null, stockMinimo: number | null,
 *   descripcion: string | null, fotoUrl: string | null,
 * }} Material
 */

/**
 * stock and stockMinimo are BigDecimal in Java.
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, marca: string | null,
 *   unidad: string | null, stock: number | null, ultimoCosto: number | null,
 *   stockMinimo: number | null, descripcion: string | null, fotoUrl: string | null,
 * }} Consumible
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, marca: string | null, descripcion: string | null,
 *   stock: number | null, ultimoCosto: number | null, stockMinimo: number | null,
 *   fechaVencimiento: string | null, fotoUrl: string | null,
 * }} Epp
 */

/** @typedef {Omit<Herramienta, 'id'>} DatosHerramienta */
/** @typedef {Omit<Material, 'id'>} DatosMaterial */
/** @typedef {Omit<Consumible, 'id'>} DatosConsumible */
/** @typedef {Omit<Epp, 'id'>} DatosEpp */

/**
 * A stock movement of one product. `producto` is the joined catalog row (null if it no longer exists).
 * @template P
 * @typedef {{
 *   id: number, tipo: string | null, cantidad: number | null, fecha: string | null,
 *   observacion: string | null, productoId: number | null, producto: P | null,
 * }} Movimiento
 */

/**
 * @typedef {{
 *   tipo: string | null, cantidad: number | null, fecha: string | null, observacion: string | null,
 * }} DatosMovimiento
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/**
 * @typedef {{
 *   id: number, tipoMovimiento: string | null, tipoProducto: string | null, productoId: number | null,
 *   descripcion: string | null, cantidad: number | null, cantidadDisponible: number | null,
 * }} LineaAjuste
 */

/**
 * @typedef {{
 *   id: number, fecha: string | null, observacion: string | null, motivo: string | null,
 *   lineas: LineaAjuste[],
 * }} Ajuste
 */

/** @typedef {Omit<LineaAjuste, 'id'>} DatosLineaAjuste */
/** @typedef {Omit<Ajuste, 'id' | 'lineas'> & { lineas: DatosLineaAjuste[] }} DatosAjuste */

/**
 * @typedef {{
 *   tipo: TipoProducto, productoId: number, nombre: string | null, marca: string | null,
 *   stock: number, stockMinimo: number | null,
 * }} AlertaReposicion
 */

/**
 * @typedef {{
 *   tipo: 'EPP' | 'ENTREGA', id: number, nombre: string | null, descripcion: null,
 *   fechaVencimiento: string | null, diasRestantes: number, empleadoNombre: string | null,
 * }} AlertaVencimientoEpp
 */

// ---- Shared validations ----

/** @param {string | null | undefined} nombre */
export const validarNombre = (nombre) => {
  if (nombre == null || nombre.trim() === '') throw invalido('El nombre es obligatorio');
  return nombre;
};

/** @param {string | null | undefined} tipo @returns {tipo is TipoMovimiento} */
export const esTipoMovimiento = (tipo) => tipo === 'INGRESO' || tipo === 'EGRESO';

/** @param {string | null | undefined} tipo @returns {tipo is TipoProducto} */
export const esTipoProducto = (tipo) => tipo === 'HERRAMIENTA' || tipo === 'MATERIAL' || tipo === 'CONSUMIBLE' || tipo === 'EPP';

/**
 * Java: "INGRESO".equals(tipo) ? 1 : -1 (anything else counts as an exit).
 * @param {string | null} tipo
 */
export const signo = (tipo) => (tipo === 'INGRESO' ? 1 : -1);

/** @param {string | null} tipo @returns {TipoMovimiento} */
export const tipoOpuesto = (tipo) => (tipo === 'INGRESO' ? 'EGRESO' : 'INGRESO');

/**
 * Java validarMovimiento: quantity, then (consumables only) precision, then type.
 * @param {DatosMovimiento} m
 * @param {((cantidad: number) => boolean) | null} [cabeEnUnDecimal] consumables: Java validarPrecision
 *   (at most one decimal), decided by the caller with exact decimal arithmetic
 */
export const validarMovimiento = (m, cabeEnUnDecimal = null) => {
  if (m.cantidad == null || m.cantidad <= 0) throw invalido('La cantidad debe ser mayor a cero');
  if (cabeEnUnDecimal && !cabeEnUnDecimal(m.cantidad)) throw invalido('La cantidad admite máximo un decimal');
  if (!esTipoMovimiento(m.tipo)) throw invalido('El tipo debe ser INGRESO o EGRESO');
};

export const STOCK_INSUFICIENTE = 'Stock insuficiente para realizar el egreso';
export const EGRESO_HERRAMIENTA_INVALIDO = 'No se puede egresar: quedarían menos unidades que las en uso/dañadas/perdidas';

/**
 * Integer stock after applying a signed delta (materials, PPE).
 * @param {number | null} stock
 * @param {number} delta
 */
export const nuevoStockEntero = (stock, delta) => {
  const nuevo = (stock ?? 0) + delta;
  if (nuevo < 0) throw invalido(STOCK_INSUFICIENTE);
  return nuevo;
};

/**
 * Java fechaComparable: the date without '-' and '/', null as "".
 * @param {string | null} fecha
 */
export const fechaComparable = (fecha) => (fecha == null ? '' : String(fecha)).replaceAll('-', '').replaceAll('/', '');

/**
 * Java listarTodosMovimientos: rows in id order, stable-sorted by fechaComparable descending.
 * @template {{ id: number, fecha: string | null }} M
 * @param {M[]} lista rows ordered by id
 * @returns {M[]}
 */
export const ordenarPorFechaDesc = (lista) =>
  [...lista].sort((a, b) => {
    const fa = fechaComparable(a.fecha);
    const fb = fechaComparable(b.fecha);
    return fa === fb ? 0 : fa < fb ? 1 : -1;
  });

// ---- Tools ----

/** @param {Herramienta} h */
export const total = (h) => h.cantidadTotal ?? 0;
/** @param {Herramienta} h */
export const danada = (h) => h.cantidadDanada ?? 0;
/** @param {Herramienta} h */
export const perdida = (h) => h.cantidadPerdida ?? 0;

/**
 * Units not available for new exits: assigned + damaged + lost.
 * @param {Herramienta} h
 * @param {number} asignada
 */
export const ocupadas = (h, asignada) => asignada + danada(h) + perdida(h);

/**
 * @param {Herramienta} h
 * @param {number} asignada
 */
export const disponible = (h, asignada) => total(h) - asignada - danada(h) - perdida(h);

/**
 * @param {Herramienta} h
 * @param {number} asignada
 * @returns {Herramienta & { cantidadAsignada: number, cantidadDisponible: number }}
 */
export const conDisponibilidad = (h, asignada) => ({ ...h, cantidadAsignada: asignada, cantidadDisponible: disponible(h, asignada) });

/** @param {number | null | undefined} cantidadTotal */
export const validarCantidadTotal = (cantidadTotal) => {
  if (cantidadTotal == null || cantidadTotal < 1) throw invalido('La cantidad total debe ser mayor a cero');
  return cantidadTotal;
};

/**
 * Total after a signed delta; may not drop below the units in use (Java registrarMovimiento).
 * @param {Herramienta} h
 * @param {number} asignada
 * @param {number} delta
 */
export const nuevoTotalHerramienta = (h, asignada, delta) => {
  const nuevo = total(h) + delta;
  if (nuevo < ocupadas(h, asignada)) throw invalido(EGRESO_HERRAMIENTA_INVALIDO);
  return nuevo;
};

/**
 * @typedef {{
 *   nombre?: string | null, marca?: string | null, codigo?: string | null, descripcion?: string | null,
 *   fotoUrl?: string | null, cantidadTotal?: number | null, cantidadDanada?: number | null,
 *   cantidadPerdida?: number | null, ultimoCosto?: number | null, stockMinimo?: number | null,
 * }} ComandoHerramienta
 */

/**
 * Java crear: every body field is kept (codigo is replaced by "H" + id afterwards); damaged/lost default to 0.
 * @param {ComandoHerramienta} cmd
 * @param {string | null} fotoUrl normalized by the caller
 * @returns {DatosHerramienta}
 */
export const datosNuevaHerramienta = (cmd, fotoUrl) => ({
  nombre: validarNombre(cmd.nombre),
  marca: cmd.marca ?? null,
  codigo: cmd.codigo ?? null,
  descripcion: cmd.descripcion ?? null,
  fotoUrl,
  cantidadTotal: cmd.cantidadTotal ?? null,
  cantidadDanada: cmd.cantidadDanada ?? 0,
  cantidadPerdida: cmd.cantidadPerdida ?? 0,
  ultimoCosto: cmd.ultimoCosto ?? null,
  stockMinimo: cmd.stockMinimo ?? null,
});

/**
 * Java actualizar: only these fields change (codigo, damaged, lost and last cost are kept).
 * @param {Herramienta} actual
 * @param {ComandoHerramienta} cmd
 * @param {string | null} fotoUrl normalized by the caller
 * @returns {DatosHerramienta}
 */
export const datosHerramientaEditada = (actual, cmd, fotoUrl) => {
  const { id: _id, ...resto } = actual;
  return {
    ...resto,
    nombre: cmd.nombre ?? null,
    marca: cmd.marca ?? null,
    stockMinimo: cmd.stockMinimo ?? null,
    descripcion: cmd.descripcion ?? null,
    fotoUrl,
    cantidadTotal: cmd.cantidadTotal ?? null,
  };
};

/** @param {number} id */
export const codigoHerramienta = (id) => `H${id}`;
/** @param {number} id */
export const codigoConsumible = (id) => `C${id}`;

// ---- Materials, consumables, PPE ----

/**
 * @typedef {{
 *   nombre?: string | null, marca?: string | null, unidad?: string | null, codigo?: string | null,
 *   stock?: number | null, ultimoCosto?: number | null, stockMinimo?: number | null,
 *   descripcion?: string | null, fotoUrl?: string | null, fechaVencimiento?: string | null,
 * }} ComandoProducto
 */

/**
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosMaterial}
 */
export const datosNuevoMaterial = (cmd, fotoUrl) => ({
  nombre: validarNombre(cmd.nombre),
  marca: cmd.marca ?? null,
  unidad: cmd.unidad ?? null,
  stock: cmd.stock ?? 0,
  ultimoCosto: cmd.ultimoCosto ?? null,
  stockMinimo: cmd.stockMinimo ?? null,
  descripcion: cmd.descripcion ?? null,
  fotoUrl,
});

/**
 * @param {Material} actual
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosMaterial}
 */
export const datosMaterialEditado = (actual, cmd, fotoUrl) => {
  const { id: _id, ...resto } = actual;
  return {
    ...resto,
    nombre: cmd.nombre ?? null,
    marca: cmd.marca ?? null,
    unidad: cmd.unidad ?? null,
    descripcion: cmd.descripcion ?? null,
    fotoUrl,
    stockMinimo: cmd.stockMinimo ?? null,
  };
};

/**
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosConsumible}
 */
export const datosNuevoConsumible = (cmd, fotoUrl) => ({
  codigo: cmd.codigo ?? null,
  nombre: validarNombre(cmd.nombre),
  marca: cmd.marca ?? null,
  unidad: cmd.unidad ?? null,
  stock: cmd.stock ?? 0,
  ultimoCosto: cmd.ultimoCosto ?? null,
  stockMinimo: cmd.stockMinimo ?? null,
  descripcion: cmd.descripcion ?? null,
  fotoUrl,
});

/**
 * @param {Consumible} actual
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosConsumible}
 */
export const datosConsumibleEditado = (actual, cmd, fotoUrl) => {
  const { id: _id, ...resto } = actual;
  return {
    ...resto,
    nombre: cmd.nombre ?? null,
    marca: cmd.marca ?? null,
    stockMinimo: cmd.stockMinimo ?? null,
    unidad: cmd.unidad ?? null,
    descripcion: cmd.descripcion ?? null,
    fotoUrl,
  };
};

/**
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosEpp}
 */
export const datosNuevoEpp = (cmd, fotoUrl) => ({
  nombre: validarNombre(cmd.nombre),
  marca: cmd.marca ?? null,
  descripcion: cmd.descripcion ?? null,
  stock: cmd.stock ?? 0,
  ultimoCosto: cmd.ultimoCosto ?? null,
  stockMinimo: cmd.stockMinimo ?? null,
  fechaVencimiento: cmd.fechaVencimiento ?? null,
  fotoUrl,
});

/**
 * @param {Epp} actual
 * @param {ComandoProducto} cmd
 * @param {string | null} fotoUrl
 * @returns {DatosEpp}
 */
export const datosEppEditado = (actual, cmd, fotoUrl) => {
  const { id: _id, ...resto } = actual;
  return {
    ...resto,
    nombre: cmd.nombre ?? null,
    marca: cmd.marca ?? null,
    stockMinimo: cmd.stockMinimo ?? null,
    fechaVencimiento: cmd.fechaVencimiento ?? null,
    descripcion: cmd.descripcion ?? null,
    fotoUrl,
  };
};

// ---- Adjustments ----

/**
 * @typedef {{
 *   tipoMovimiento?: string | null, tipoProducto?: string | null, productoId?: number | null,
 *   descripcion?: string | null, cantidad?: number | null, cantidadDisponible?: number | null,
 * }} ComandoLineaAjuste
 */

/**
 * @typedef {{
 *   fecha?: string | null, observacion?: string | null, motivo?: string | null,
 *   lineas?: ComandoLineaAjuste[] | null,
 * }} ComandoAjuste
 */

/** @param {string | null | undefined} motivo @returns {motivo is MotivoAjuste} */
const esMotivo = (motivo) => motivo === 'CONTEO' || motivo === 'MERMA' || motivo === 'SOBRANTE' || motivo === 'DANO';

/**
 * Java String concatenation prints null as "null".
 * @param {unknown} v
 */
const texto = (v) => (v == null ? 'null' : String(v));

/**
 * Java AjusteAplicacion.validarAjuste (same order and messages).
 * @param {ComandoAjuste} cmd
 * @returns {DatosAjuste}
 */
export const validarAjuste = (cmd) => {
  if (cmd.fecha == null || cmd.fecha.trim() === '') throw invalido('La fecha es obligatoria');
  if (!esMotivo(cmd.motivo)) throw invalido(`Motivo no válido: ${texto(cmd.motivo)}`);
  if (cmd.lineas == null || cmd.lineas.length === 0) throw invalido('Debe agregar al menos una línea');
  for (const l of cmd.lineas) {
    if (!esTipoProducto(l.tipoProducto)) throw invalido(`Tipo de producto no válido: ${texto(l.tipoProducto)}`);
    if (l.productoId == null) throw invalido('Seleccione un producto válido');
    if (l.cantidadDisponible != null) {
      if (l.cantidadDisponible < 0) throw invalido('La cantidad disponible no puede ser negativa');
    } else {
      if (l.cantidad == null || l.cantidad <= 0) throw invalido('La cantidad debe ser mayor a cero');
      if (!esTipoMovimiento(l.tipoMovimiento)) throw invalido(`Tipo de movimiento no válido: ${texto(l.tipoMovimiento)}`);
    }
  }
  return {
    fecha: cmd.fecha,
    observacion: cmd.observacion ?? null,
    motivo: cmd.motivo,
    lineas: cmd.lineas.map((l) => ({
      tipoMovimiento: l.tipoMovimiento ?? null,
      tipoProducto: l.tipoProducto ?? null,
      productoId: l.productoId ?? null,
      descripcion: l.descripcion ?? null,
      cantidad: l.cantidad ?? null,
      cantidadDisponible: l.cantidadDisponible ?? null,
    })),
  };
};

/**
 * Java normalizarCantidadesDisponibles for one line: the target quantity becomes a movement.
 * @param {DatosLineaAjuste} linea
 * @param {number} disponibleActual
 * @returns {DatosLineaAjuste}
 */
export const normalizarLinea = (linea, disponibleActual) => {
  if (linea.cantidadDisponible == null) return linea;
  const diferencia = linea.cantidadDisponible - disponibleActual;
  if (diferencia === 0) throw invalido('La cantidad disponible ya coincide con el inventario actual');
  return { ...linea, tipoMovimiento: diferencia > 0 ? 'INGRESO' : 'EGRESO', cantidad: Math.abs(diferencia) };
};

/**
 * Observation that links the movements generated by an adjustment.
 * @param {number} ajusteId
 */
export const etiquetaAjuste = (ajusteId) => `Ajuste #${ajusteId}`;

// ---- Alerts ----

/**
 * Java String.compareToIgnoreCase (per UTF-16 unit: upper-case, then lower-case).
 * @param {string} a
 * @param {string} b
 */
export const compararIgnorandoMayusculas = (a, b) => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a[i];
    let y = b[i];
    if (x !== y) {
      x = x.toUpperCase();
      y = y.toUpperCase();
      if (x !== y) {
        x = x.toLowerCase();
        y = y.toLowerCase();
        if (x !== y) return x.charCodeAt(0) - y.charCodeAt(0);
      }
    }
  }
  return a.length - b.length;
};

/**
 * Comparator.nullsLast(String::compareToIgnoreCase)
 * @param {string | null} a
 * @param {string | null} b
 */
const nombreNullsLast = (a, b) => {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return compararIgnorandoMayusculas(a, b);
};

/**
 * Java bajoMinimo: only when a positive minimum is set and stock <= minimum.
 * @param {number} stock
 * @param {number | null} minimo
 */
export const bajoMinimo = (stock, minimo) => minimo != null && minimo > 0 && stock <= minimo;

/**
 * Java AlertaAplicacion.listarReposicion sort: tipo, then nombre (case-insensitive, nulls last).
 * @param {AlertaReposicion[]} alertas
 */
export const ordenarAlertasReposicion = (alertas) =>
  [...alertas].sort((a, b) => (a.tipo === b.tipo ? nombreNullsLast(a.nombre, b.nombre) : a.tipo < b.tipo ? -1 : 1));

/**
 * Java listarVencimientoEpp sort: days left, then nombre.
 * @param {AlertaVencimientoEpp[]} alertas
 */
export const ordenarAlertasVencimiento = (alertas) =>
  [...alertas].sort((a, b) => (a.diasRestantes === b.diasRestantes ? nombreNullsLast(a.nombre, b.nombre) : a.diasRestantes - b.diasRestantes));

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Strict LocalDate.parse (ISO yyyy-MM-dd) to epoch days, or null (Java parseFecha).
 * @param {string | null | undefined} valor
 * @returns {number | null}
 */
export const diaEpoca = (valor) => {
  if (valor == null || valor.trim() === '') return null;
  const m = FECHA_ISO.exec(valor.trim());
  if (!m) return null;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(a, me - 1, d);
  const f = new Date(t);
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== me - 1 || f.getUTCDate() !== d) return null;
  return Math.round(t / DIA_MS);
};

/**
 * Days left until `fecha`, or null when it is unparsable or outside [hoy, hoy + ventana].
 * @param {string | null} fecha
 * @param {string} hoy local date "YYYY-MM-DD"
 * @param {number} ventana
 */
export const diasRestantes = (fecha, hoy, ventana) => {
  const v = diaEpoca(fecha);
  const h = diaEpoca(hoy);
  if (v == null || h == null) return null;
  const dias = v - h;
  return dias < 0 || dias > ventana ? null : dias;
};

/**
 * Java: a negative window falls back to 30 days.
 * @param {number} dias
 */
export const ventanaVencimiento = (dias) => (dias < 0 ? 30 : dias);

// ---- Weighted average cost (replayed from the non-voided movements) ----

/**
 * Exact decimal arithmetic needed by the replay (subset of the Decimal dependency contract).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   restar: (a: string | number, b: string | number) => string,
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   dividir: (a: string | number, b: string | number, decimales: number) => string,
 *   comparar: (a: string | number, b: string | number) => number,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 * }} AritmeticaCosto
 */

/** @typedef {{ id: number, tipo: string | null, cantidad: number | null, fecha: string | null, observacion: string | null }} MovimientoCosto */

/** @typedef {{ compraId: number, cantidad: number | null, costoUnitarioCentavos: number | null }} LineaCompraCosto */

/** Intermediate precision of the replay; only the stored value is rounded (to the cent). */
const DECIMALES_REPLAY = 20;

/**
 * Purchase id of a movement written by a purchase ("Compra #<id>", same label as Java), or null.
 * @param {string | null} observacion
 */
export const compraDeEtiqueta = (observacion) => {
  const m = /^Compra #(\d+)$/.exec(observacion ?? '');
  return m ? Number(m[1]) : null;
};

/**
 * Unit price (exact decimal string, in cents) of each purchase for one product: the weighted
 * price of its lines for that product. A purchase with an unpriced line (or no quantity) maps to
 * null, i.e. its ingreso enters without cost.
 * @param {LineaCompraCosto[]} lineas
 * @param {AritmeticaCosto} d
 * @returns {Map<number, string | null>}
 */
export const preciosPorCompra = (lineas, d) => {
  /** @type {Map<number, { cantidad: string, importe: string, sinPrecio: boolean }>} */
  const acumulado = new Map();
  for (const l of lineas) {
    const a = acumulado.get(l.compraId) ?? { cantidad: '0', importe: '0', sinPrecio: false };
    if (l.costoUnitarioCentavos == null) a.sinPrecio = true;
    else {
      a.cantidad = d.sumar(a.cantidad, l.cantidad ?? 0);
      a.importe = d.sumar(a.importe, d.multiplicar(l.cantidad ?? 0, l.costoUnitarioCentavos));
    }
    acumulado.set(l.compraId, a);
  }
  /** @type {Map<number, string | null>} */
  const precios = new Map();
  for (const [compraId, a] of acumulado) {
    precios.set(compraId, a.sinPrecio || d.comparar(a.cantidad, 0) <= 0 ? null : d.dividir(a.importe, a.cantidad, DECIMALES_REPLAY));
  }
  return precios;
};

/**
 * Units on hand that the cost replay starts from: tools count cantidadTotal (their movements
 * change it), the other kinds their stock.
 * @param {TipoProducto} tipo
 * @param {{ cantidadTotal?: number | null, stock?: number | null }} producto
 */
export const existenciasParaCosto = (tipo, producto) => (tipo === 'HERRAMIENTA' ? producto.cantidadTotal : producto.stock) ?? 0;

/**
 * Opening balance of the replay (exact decimal string): products are created with stock but
 * without a movement, so it is the current stock minus the signed sum of the non-voided
 * movements. It may be negative on inconsistent legacy data (the replay then behaves as with
 * any non-positive stock).
 * @param {number | string} existencias current stock (see existenciasParaCosto)
 * @param {MovimientoCosto[]} movimientos non-voided movements of the product
 * @param {AritmeticaCosto} d
 */
export const saldoInicial = (existencias, movimientos, d) => {
  let neto = '0';
  for (const m of movimientos) neto = m.tipo === 'INGRESO' ? d.sumar(neto, m.cantidad ?? 0) : d.restar(neto, m.cantidad ?? 0);
  return d.restar(existencias, neto);
};

/**
 * Price (cents, exact decimal) of the first priced purchase ingreso of the replay, or null.
 * @param {MovimientoCosto[]} movimientos
 * @param {(compraId: number) => string | null} precioDe
 */
const primerPrecio = (movimientos, precioDe) => {
  for (const m of movimientos) {
    if (m.tipo !== 'INGRESO') continue;
    const compraId = compraDeEtiqueta(m.observacion);
    const precio = compraId == null ? null : precioDe(compraId);
    if (precio != null) return precio;
  }
  return null;
};

/**
 * Replays the movements (already non-voided and ordered by fecha, id) and returns the weighted
 * average cost in cents, rounded half-up only at the end.
 * - start: stock = the opening balance (saldoInicial), valued at `inicial` (costo base). When
 *   there is no base and the opening balance is positive, those units adopt the price of the
 *   first priced purchase of the replay (they never dilute the average as if they cost 0).
 *   With no base and no opening balance the average starts at 0 without cost.
 * - INGRESO of a purchase with a price: avg = (stock*avg + qty*price) / (stock+qty); when the stock
 *   before it is zero/negative or the result stock is not positive, avg = price.
 * - any other INGRESO (adjustments, returns, compensations, unpriced purchases) enters at the
 *   current average (unchanged). EGRESO never changes the average.
 * @param {number | null} inicialCentavos costo base of the opening balance (cents) or null
 * @param {MovimientoCosto[]} movimientos
 * @param {(compraId: number) => string | null} precioDe unit price of the purchase (cents) or null
 * @param {AritmeticaCosto} d
 * @param {number | string} [cantidadInicial] opening balance (saldoInicial); 0 when omitted
 * @returns {number | null} average in cents; null when there is no base and no priced ingreso
 */
export const costoPromedioReplay = (inicialCentavos, movimientos, precioDe, d, cantidadInicial = 0) => {
  let stock = String(cantidadInicial);
  const base = inicialCentavos != null
    ? String(inicialCentavos)
    : d.comparar(stock, 0) > 0 ? primerPrecio(movimientos, precioDe) : null;
  let promedio = base ?? '0';
  let conCosto = base != null;
  for (const m of movimientos) {
    const cantidad = m.cantidad ?? 0;
    if (m.tipo !== 'INGRESO') {
      stock = d.restar(stock, cantidad);
      continue;
    }
    const compraId = compraDeEtiqueta(m.observacion);
    const precio = compraId == null ? null : precioDe(compraId);
    const nuevoStock = d.sumar(stock, cantidad);
    if (precio != null) {
      promedio = d.comparar(stock, 0) <= 0 || d.comparar(nuevoStock, 0) <= 0
        ? precio
        : d.dividir(d.sumar(d.multiplicar(stock, promedio), d.multiplicar(cantidad, precio)), nuevoStock, DECIMALES_REPLAY);
      conCosto = true;
    }
    stock = nuevoStock;
  }
  return conCosto ? Number(d.escalarMitadArriba(promedio, 0)) : null;
};

/**
 * Position of a manual movement in the replay order, for the pruning rule.
 * @typedef {{ tipo: string | null, ultimo: boolean }} PosicionCosto
 */

/**
 * Pruning of the weighted average recompute after a manual movement is created, edited or
 * voided: an EGRESO that is (and stays) the last movement of the replay order (fecha, id)
 * cannot change the average, so only that case skips the replay. Anything else recomputes:
 * an INGRESO, a back-dated movement, or editing/voiding a movement that is not the last one.
 * @param {PosicionCosto | null} antes the movement before the change (null when it is created)
 * @param {PosicionCosto | null} despues the movement after the change (null when it is voided)
 */
export const cambiaCostoPromedio = (antes, despues) => {
  /** @param {PosicionCosto | null} p */
  const egresoAlFinal = (p) => p == null || (p.tipo === 'EGRESO' && p.ultimo);
  return !(egresoAlFinal(antes) && egresoAlFinal(despues));
};
