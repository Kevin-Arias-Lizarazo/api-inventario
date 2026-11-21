// @ts-check
// Benefit catalogs: contract types, benefits (prestaciones), the type/benefit matrix and the
// yearly legal parameters. All of them are catalogs: physically deleted as in Java (contract
// types are also soft-dropped through `activo`, which hides them from listings).
// Messages are copied verbatim from the Java *Aplicacion classes.
// Money (valorBase, smlmv, auxilioTransporte) is integer cents (C5); percentages stay decimal.
import { invalido } from '#nucleo/errores.js';

/**
 * @typedef {{
 *   id: number, nombre: string, descripcion: string | null, activo: boolean,
 *   codigo: string | null, categoria: string | null,
 * }} TipoContrato
 */

/** @typedef {Omit<TipoContrato, 'id'>} DatosTipoContrato */

/**
 * @typedef {{
 *   id: number, nombre: string, tipo: string | null, obligatoria: boolean, activo: boolean,
 *   codigo: string | null, categoria: string | null, quienPaga: string | null,
 *   porcentaje: number | null, valorBase: number | null,
 * }} Prestacion
 */

/** @typedef {Omit<Prestacion, 'id'>} DatosPrestacion */

/**
 * Matrix row as stored: aplica/obligatoria keep their raw (nullable) value.
 * @typedef {{
 *   id: number, tipoContratoId: number | null, prestacionId: number | null,
 *   aplica: boolean | null, obligatoria: boolean | null, porcentajeOverride: number | null,
 * }} RelacionMatriz
 */

/** @typedef {Omit<RelacionMatriz, 'id'>} DatosRelacion */

/**
 * Java TipoContratoPrestacion as Jackson serializes it: isAplica()/isObligatoria() default
 * null to true, and getAplicaRaw()/getObligatoriaRaw() are exposed too.
 * @typedef {{
 *   id: number, tipoContratoId: number | null, prestacionId: number | null,
 *   aplica: boolean, aplicaRaw: boolean | null, obligatoria: boolean, obligatoriaRaw: boolean | null,
 *   porcentajeOverride: number | null,
 * }} RelacionVista
 */

/**
 * Matrix row joined with its benefit (Java LineaMatriz): the calculator input.
 * @typedef {{
 *   id: number | null, tipoContratoId: number | null, prestacionId: number | null,
 *   aplica: boolean | null, obligatoria: boolean | null, porcentajeOverride: number | null,
 *   nombre: string | null, codigo: string | null, categoria: string | null, tipo: string | null,
 *   quienPaga: string | null, porcentaje: number | null, valorBase: number | null,
 * }} LineaMatriz
 */

/**
 * @typedef {{
 *   id: number, anio: number, smlmv: number | null, auxilioTransporte: number | null,
 *   porcentajeSalud: number | null, porcentajePension: number | null, porcentajeArl: number | null,
 *   porcentajeCaja: number | null, porcentajeSena: number | null, porcentajeIcbf: number | null,
 *   umbralAuxilioTransporteSmmlv: number | null, exencionParafiscalesTrabajadores: boolean | null,
 * }} ParametroLegal
 */

/** @typedef {Omit<ParametroLegal, 'id'>} DatosParametro */

/**
 * @typedef {{
 *   nombre?: string | null, descripcion?: string | null, activo?: boolean | null,
 *   codigo?: string | null, categoria?: string | null,
 * }} ComandoTipoContrato
 */

/**
 * @typedef {{
 *   nombre?: string | null, tipo?: string | null, obligatoria?: boolean | null, activo?: boolean | null,
 *   codigo?: string | null, categoria?: string | null, quienPaga?: string | null,
 *   porcentaje?: number | null, valorBase?: number | null,
 * }} ComandoPrestacion
 */

/**
 * @typedef {{
 *   tipoContratoId?: number | null, prestacionId?: number | null, aplica?: boolean | null,
 *   obligatoria?: boolean | null, porcentajeOverride?: number | null,
 * }} ComandoRelacion
 */

/**
 * @typedef {{
 *   anio?: number | null, smlmv?: number | null, auxilioTransporte?: number | null,
 *   porcentajeSalud?: number | null, porcentajePension?: number | null, porcentajeArl?: number | null,
 *   porcentajeCaja?: number | null, porcentajeSena?: number | null, porcentajeIcbf?: number | null,
 *   umbralAuxilioTransporteSmmlv?: number | null, exencionParafiscalesTrabajadores?: boolean | null,
 * }} ComandoParametro
 */

/** @typedef {'LABORAL' | 'PRESTACION_SERVICIOS' | 'APRENDIZAJE'} CategoriaTipo */

const CATEGORIAS_TIPO = ['LABORAL', 'PRESTACION_SERVICIOS', 'APRENDIZAJE'];
const TIPOS_PRESTACION = ['LABORAL', 'PRESTACION_SERVICIOS', 'APRENDIZAJE'];
const CATEGORIAS_PRESTACION = ['PRESTACION', 'SEGURIDAD_SOCIAL', 'PARAFISCAL'];
const QUIEN_PAGA = ['EMPLEADOR', 'TRABAJADOR', 'CONTRATISTA'];

/** Java String.isBlank. @param {string | null | undefined} v */
export const enBlanco = (v) => v == null || v.trim() === '';

// ---- Contract types (Java TipoContratoAplicacion) ----

/**
 * Java validarNombre.
 * @param {ComandoTipoContrato} cmd
 * @returns {string}
 */
export const validarNombreTipo = (cmd) => {
  if (enBlanco(cmd.nombre)) throw invalido('El nombre es obligatorio');
  return /** @type {string} */ (cmd.nombre);
};

/** Java validarCategoria. @param {ComandoTipoContrato} cmd */
export const validarCategoriaTipo = (cmd) => {
  if (!enBlanco(cmd.categoria) && !CATEGORIAS_TIPO.includes(/** @type {string} */ (cmd.categoria))) {
    throw invalido('Categoría inválida. Valores permitidos: LABORAL, PRESTACION_SERVICIOS, APRENDIZAJE');
  }
};

/**
 * Row values of a contract type. `activo` is a primitive boolean column in Java: a missing
 * value is stored as false (Java would fail unboxing null).
 * @param {ComandoTipoContrato} cmd
 * @param {boolean} esNuevo Java crear turns a null descripcion into ""
 * @returns {DatosTipoContrato}
 */
export const datosTipoContrato = (cmd, esNuevo) => ({
  nombre: /** @type {string} */ (cmd.nombre),
  descripcion: cmd.descripcion == null && esNuevo ? '' : (cmd.descripcion ?? null),
  activo: cmd.activo === true,
  codigo: cmd.codigo ?? null,
  categoria: cmd.categoria ?? null,
});

// ---- Benefits (Java PrestacionAplicacion) ----

/** Java validar: name, then legacy tipo. @param {ComandoPrestacion} cmd @returns {string} */
export const validarPrestacion = (cmd) => {
  if (enBlanco(cmd.nombre)) throw invalido('El nombre es obligatorio');
  if (cmd.tipo == null || !TIPOS_PRESTACION.includes(cmd.tipo)) throw invalido('Tipo de prestación inválido');
  return /** @type {string} */ (cmd.nombre);
};

/** Java validarCamposNuevos. @param {ComandoPrestacion} cmd */
export const validarCamposNuevosPrestacion = (cmd) => {
  if (!enBlanco(cmd.categoria) && !CATEGORIAS_PRESTACION.includes(/** @type {string} */ (cmd.categoria))) {
    throw invalido('Categoría inválida. Valores permitidos: PRESTACION, SEGURIDAD_SOCIAL, PARAFISCAL');
  }
  if (!enBlanco(cmd.quienPaga) && !QUIEN_PAGA.includes(/** @type {string} */ (cmd.quienPaga))) {
    throw invalido('Quién paga inválido. Valores permitidos: EMPLEADOR, TRABAJADOR, CONTRATISTA');
  }
  if (cmd.porcentaje != null && cmd.porcentaje < 0) throw invalido('El porcentaje no puede ser negativo');
  if (cmd.valorBase != null && cmd.valorBase < 0) throw invalido('El valor base no puede ser negativo');
};

/**
 * Row values of a benefit (obligatoria/activo are primitive booleans in Java: null -> false).
 * @param {ComandoPrestacion} cmd
 * @returns {DatosPrestacion}
 */
export const datosPrestacion = (cmd) => ({
  nombre: /** @type {string} */ (cmd.nombre),
  tipo: cmd.tipo ?? null,
  obligatoria: cmd.obligatoria === true,
  activo: cmd.activo === true,
  codigo: cmd.codigo ?? null,
  categoria: cmd.categoria ?? null,
  quienPaga: cmd.quienPaga ?? null,
  porcentaje: cmd.porcentaje ?? null,
  valorBase: cmd.valorBase ?? null,
});

/**
 * Java Prestacion is @JsonInclude(NON_NULL): null fields are left out of the JSON.
 * @param {Prestacion} p
 * @returns {Partial<Prestacion>}
 */
export const vistaPrestacion = (p) =>
  /** @type {Partial<Prestacion>} */ (Object.fromEntries(Object.entries(p).filter(([, v]) => v != null)));

// ---- Matrix (Java TipoContratoPrestacionAplicacion) ----

/** Java validarOverride. @param {ComandoRelacion} cmd */
export const validarOverride = (cmd) => {
  if (cmd.porcentajeOverride != null && cmd.porcentajeOverride < 0) {
    throw invalido('El porcentaje override no puede ser negativo');
  }
};

export const RELACION_DUPLICADA = 'Ya existe una relación entre ese tipo de contrato y esa prestación';

/**
 * Java aplicarDefaults: aplica/obligatoria null -> true.
 * @param {ComandoRelacion} cmd
 * @param {number} tipoContratoId
 * @param {number} prestacionId
 * @returns {DatosRelacion}
 */
export const datosRelacion = (cmd, tipoContratoId, prestacionId) => ({
  tipoContratoId,
  prestacionId,
  aplica: cmd.aplica ?? true,
  obligatoria: cmd.obligatoria ?? true,
  porcentajeOverride: cmd.porcentajeOverride ?? null,
});

/** @param {RelacionMatriz} r @returns {RelacionVista} */
export const vistaRelacion = (r) => ({
  id: r.id,
  tipoContratoId: r.tipoContratoId,
  prestacionId: r.prestacionId,
  aplica: r.aplica ?? true,
  aplicaRaw: r.aplica,
  obligatoria: r.obligatoria ?? true,
  obligatoriaRaw: r.obligatoria,
  porcentajeOverride: r.porcentajeOverride,
});

// ---- Legal parameters (Java ParametroLegalAplicacion) ----

/**
 * Java validar. `anio` is a primitive int in Java: missing/null arrives as 0.
 * @param {ComandoParametro} cmd
 * @returns {DatosParametro}
 */
export const validarParametro = (cmd) => {
  const anio = cmd.anio ?? 0;
  if (anio <= 0) throw invalido('El año es obligatorio');
  if (cmd.smlmv == null || cmd.smlmv <= 0) throw invalido('El SMLMV es obligatorio y debe ser mayor a cero');
  if (cmd.umbralAuxilioTransporteSmmlv != null && cmd.umbralAuxilioTransporteSmmlv < 0) {
    throw invalido('El umbral de auxilio de transporte no puede ser negativo');
  }
  return {
    anio,
    smlmv: cmd.smlmv,
    auxilioTransporte: cmd.auxilioTransporte ?? null,
    porcentajeSalud: cmd.porcentajeSalud ?? null,
    porcentajePension: cmd.porcentajePension ?? null,
    porcentajeArl: cmd.porcentajeArl ?? null,
    porcentajeCaja: cmd.porcentajeCaja ?? null,
    porcentajeSena: cmd.porcentajeSena ?? null,
    porcentajeIcbf: cmd.porcentajeIcbf ?? null,
    umbralAuxilioTransporteSmmlv: cmd.umbralAuxilioTransporteSmmlv ?? null,
    exencionParafiscalesTrabajadores: cmd.exencionParafiscalesTrabajadores ?? null,
  };
};

/**
 * Java parametroVigente (ContratoAplicacion / SimuladorCostoAplicacion): the current year's row,
 * otherwise the most recent year on file.
 * @param {ParametroLegal | null} delAnio
 * @param {ParametroLegal[]} todos
 * @returns {ParametroLegal}
 */
export const elegirParametroVigente = (delAnio, todos) => {
  if (delAnio) return delAnio;
  if (todos.length === 0) throw invalido('No hay parámetros legales configurados para calcular prestaciones');
  return todos.reduce((max, p) => (p.anio > max.anio ? p : max));
};
