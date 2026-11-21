// @ts-check
// Contracts, their calculated benefit snapshot and manual extras, the benefits calculator
// (Java CalculadoraPrestaciones) and the employer-cost simulator (Java SimuladorCostoAplicacion).
// Decimal math goes through the injected `Aritmetica` (the Decimal dependency port) with the
// Java HALF_UP rounding; decimal values are carried as text like BigDecimal.
// Money is integer cents (C5): remuneration, bases, values, extras, legal amounts and the
// simulator salary. Java rounded pesos to scale 2 HALF_UP; rounding cents to scale 0 HALF_UP is
// the same value to the cent (x100 is exact in decimal), so ESCALA is 0 here.
// Messages are copied verbatim from the Java classes.
import { invalido } from '#nucleo/errores.js';

// ---- Entities ----

/**
 * Employee as Java's Mapeador serializes it inside a contract (contratado is always null there).
 * @typedef {{
 *   id: number, codigo: string | null, nombre: string | null, documento: string | null,
 *   cargo: string | null, telefono: string | null, correo: string | null, direccion: string | null,
 *   fechaIngreso: string | null, hojaVida: string | null, fotoUrl: string | null,
 * }} Empleado
 */

/**
 * @typedef {{
 *   id: number, nombre: string | null, descripcion: string | null, activo: boolean | null,
 *   codigo: string | null, categoria: string | null,
 * }} TipoContrato
 */

/**
 * @typedef {{
 *   id: number, fechaInicio: string | null, fechaFin: string | null, estado: string | null,
 *   empleadoId: number | null, tipoContratoId: number | null, remuneracionMensual: number | null,
 *   faseAprendizaje: string | null, empleado: Empleado | null, tipoContrato: TipoContrato | null,
 * }} Contrato
 */

/**
 * @typedef {{
 *   fechaInicio: string | null, fechaFin: string | null, estado: string, empleadoId: number,
 *   tipoContratoId: number | null, remuneracionMensual: number | null, faseAprendizaje: string | null,
 * }} DatosContrato
 */

/**
 * @typedef {{
 *   fechaInicio?: string | null, fechaFin?: string | null, estado?: string | null,
 *   empleadoId?: number | null, tipoContratoId?: number | null,
 *   remuneracionMensual?: string | number | null, faseAprendizaje?: string | null,
 * }} ComandoContrato
 */

/**
 * Calculated snapshot line (Java ContratoPrestacionCalculada).
 * @typedef {{
 *   id: number, contratoId: number, concepto: string | null, tipo: string | null, quienPaga: string | null,
 *   base: number | null, porcentaje: number | null, valorMensual: number | null, valorAnual: number | null,
 *   obligatoria: boolean | null, fechaCalculo: string | null,
 * }} PrestacionCalculada
 */

/** @typedef {Omit<PrestacionCalculada, 'id'>} DatosCalculada */

/**
 * @typedef {{
 *   id: number, contratoId: number, concepto: string | null, tipo: string | null, valor: number | null,
 *   fecha: string | null, vigenciaDesde: string | null, vigenciaHasta: string | null, observacion: string | null,
 * }} PrestacionExtra
 */

/** @typedef {Omit<PrestacionExtra, 'id'>} DatosExtra */

/**
 * @typedef {{
 *   concepto?: string | null, tipo?: string | null, valor?: string | number | null, fecha?: string | null,
 *   vigenciaDesde?: string | null, vigenciaHasta?: string | null, observacion?: string | null,
 * }} ComandoExtra
 */

/** @typedef {{ en: string, por: string | null, motivo: string | null }} Anulacion */

/** @typedef {'ACTIVO' | 'CONCLUIDO'} EstadoContrato */

/**
 * Exact decimal arithmetic (subset of the Decimal dependency contract).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   comparar: (a: string | number, b: string | number) => number,
 *   aNumero: (a: string | number) => number,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 *   dividirMitadArriba: (a: string | number, b: string | number, decimales: number) => string,
 * }} Aritmetica
 */

export const ACTIVO = 'ACTIVO';
export const CONCLUIDO = 'CONCLUIDO';
const ESTADOS = [ACTIVO, CONCLUIDO];
const FASE_LECTIVA = 'LECTIVA';
const FASE_PRACTICA = 'PRACTICA';
const TIPOS_EXTRA = ['RECURRENTE', 'EVENTUAL'];
export const QUIEN_PAGA_EMPLEADOR = 'EMPLEADOR';

/** Java String.isBlank. @param {string | null | undefined} v */
const enBlanco = (v) => v == null || v.trim() === '';

/** @param {string | number | null | undefined} v @returns {string | null} */
const texto = (v) => (v == null ? null : String(v));

// ---- Contract rules (Java ContratoAplicacion) ----

/**
 * Java: empleado id is required (the existence check is done by the caller with the port).
 * @param {ComandoContrato} cmd
 * @returns {number}
 */
export const exigirEmpleado = (cmd) => {
  if (cmd.empleadoId == null) throw invalido('Debe seleccionar un empleado');
  return cmd.empleadoId;
};

/** Java: null/blank estado -> ACTIVO. @param {string | null | undefined} estado */
export const estadoOActivo = (estado) => (enBlanco(estado) ? ACTIVO : /** @type {string} */ (estado));

/** @param {string} estado */
export const validarEstado = (estado) => {
  if (!ESTADOS.includes(estado)) throw invalido('Estado de contrato inválido');
};

/** Java crear only. @param {ComandoContrato} cmd */
export const validarFechaInicio = (cmd) => {
  if (enBlanco(cmd.fechaInicio)) throw invalido('La fecha de inicio es obligatoria');
};

/**
 * Java validarDatosContrato.
 * @param {ComandoContrato} cmd
 * @param {Aritmetica} d
 */
export const validarDatosContrato = (cmd, d) => {
  if (cmd.remuneracionMensual != null && d.comparar(cmd.remuneracionMensual, 0) < 0) {
    throw invalido('La remuneración mensual no puede ser negativa');
  }
  const fase = cmd.faseAprendizaje;
  if (!enBlanco(fase) && fase !== FASE_LECTIVA && fase !== FASE_PRACTICA) {
    throw invalido('La fase de aprendizaje debe ser LECTIVA o PRACTICA');
  }
};

/**
 * @param {ComandoContrato} cmd
 * @param {number} empleadoId
 * @param {string} estado
 * @param {Aritmetica} d
 * @returns {DatosContrato}
 */
export const datosContrato = (cmd, empleadoId, estado, d) => ({
  fechaInicio: cmd.fechaInicio ?? null,
  fechaFin: cmd.fechaFin ?? null,
  estado,
  empleadoId,
  tipoContratoId: cmd.tipoContratoId ?? null,
  remuneracionMensual: cmd.remuneracionMensual == null ? null : d.aNumero(cmd.remuneracionMensual),
  faseAprendizaje: cmd.faseAprendizaje ?? null,
});

/** @param {Contrato} c @returns {DatosContrato} */
export const datosDe = (c) => ({
  fechaInicio: c.fechaInicio, fechaFin: c.fechaFin, estado: c.estado ?? ACTIVO,
  empleadoId: /** @type {number} */ (c.empleadoId), tipoContratoId: c.tipoContratoId,
  remuneracionMensual: c.remuneracionMensual, faseAprendizaje: c.faseAprendizaje,
});

/**
 * Java validarExtra.
 * @param {ComandoExtra} cmd
 * @param {number} contratoId
 * @param {Aritmetica} d
 * @returns {DatosExtra}
 */
export const validarExtra = (cmd, contratoId, d) => {
  if (enBlanco(cmd.concepto)) throw invalido('El concepto de la prestación extra es obligatorio');
  if (cmd.tipo == null || !TIPOS_EXTRA.includes(cmd.tipo)) {
    throw invalido('El tipo de prestación extra debe ser RECURRENTE o EVENTUAL');
  }
  if (cmd.valor == null || d.comparar(cmd.valor, 0) < 0) {
    throw invalido('El valor de la prestación extra es obligatorio y no puede ser negativo');
  }
  return {
    contratoId,
    concepto: cmd.concepto ?? null,
    tipo: cmd.tipo,
    valor: d.aNumero(cmd.valor),
    fecha: cmd.fecha ?? null,
    vigenciaDesde: cmd.vigenciaDesde ?? null,
    vigenciaHasta: cmd.vigenciaHasta ?? null,
    observacion: cmd.observacion ?? null,
  };
};

/**
 * Java totalEmpleador: employer-paid calculated lines plus every extra.
 * @param {PrestacionCalculada[]} calculadas
 * @param {PrestacionExtra[]} extras
 * @param {Aritmetica} d
 * @returns {number}
 */
export const totalEmpleador = (calculadas, extras, d) => {
  let total = '0';
  for (const c of calculadas) {
    if (c.quienPaga === QUIEN_PAGA_EMPLEADOR && c.valorMensual != null) total = d.sumar(total, c.valorMensual);
  }
  for (const x of extras) if (x.valor != null) total = d.sumar(total, x.valor);
  return d.aNumero(total);
};

// ---- Calculator (Java CalculadoraPrestaciones) ----

/** @typedef {{ nombre: string | null, categoria: string | null }} TipoCalculo */

/**
 * Matrix row + benefit detail (Java LineaMatriz). aplica/obligatoria null mean true.
 * @typedef {{
 *   aplica?: boolean | null, obligatoria?: boolean | null, porcentajeOverride?: string | number | null,
 *   nombre?: string | null, codigo?: string | null, tipo?: string | null, quienPaga?: string | null,
 *   porcentaje?: string | number | null, valorBase?: string | number | null,
 * }} LineaCalculo
 */

/**
 * Legal parameter snapshot (only what the calculator reads).
 * @typedef {{
 *   auxilioTransporte?: string | number | null, porcentajeSalud?: string | number | null,
 *   porcentajePension?: string | number | null, porcentajeArl?: string | number | null,
 *   porcentajeCaja?: string | number | null, porcentajeSena?: string | number | null,
 *   porcentajeIcbf?: string | number | null,
 * }} ParametrosCalculo
 */

/**
 * @typedef {{
 *   tipoContrato: TipoCalculo | null, lineas: LineaCalculo[] | null, parametros: ParametrosCalculo | null,
 * }} ContextoCalculo
 */

/**
 * Calculated line with BigDecimal-like text values (money in integer cents: "8500000").
 * @typedef {{
 *   concepto: string | null, tipo: string | null, quienPaga: string, base: string | null,
 *   porcentaje: string | null, valorMensual: string, valorAnual: string, obligatoria: boolean,
 * }} LineaCalculada
 */

/** @typedef {'LABORAL' | 'PRESTACION_SERVICIOS' | 'APRENDIZAJE' | 'DESCONOCIDO'} Categoria */

/** Money scale: integer cents (pesos with 2 decimals). */
const ESCALA = 0;

/** D8: frozen codigo precedence (historical output order). */
const ORDEN_LINEAS = [
  'PRIMA_SERVICIOS', 'CESANTIAS', 'INTERESES_CESANTIAS', 'VACACIONES',
  'DOTACION', 'AUXILIO_TRANSPORTE',
  'SALUD', 'PENSION', 'ARL',
  'CAJA_COMPENSACION', 'ICBF', 'SENA',
  'SALUD_APRENDIZAJE', 'ARL_APRENDIZAJE',
];

/** R6 legacy fallback percentages by codigo. @type {Record<string, string>} */
const LEGACY_PORCENTAJE_POR_CODIGO = {
  PRIMA_SERVICIOS: '8.33',
  CESANTIAS: '8.33',
  INTERESES_CESANTIAS: '1',
  VACACIONES: '4.17',
};

const LEGACY_LABORAL = ['TERMINO_INDEFINIDO', 'TERMINO_FIJO', 'OBRA_LABOR', 'LABORAL_INDEFINIDO', 'LABORAL_FIJO', 'LABORAL_OBRA', 'LABORAL_OCASIONAL'];

/**
 * R3: the non-blank categoria column wins; legacy rows fall back to the type name.
 * @param {TipoCalculo | null} tipo
 * @returns {Categoria}
 */
export const categoriaDe = (tipo) => {
  if (tipo == null) return 'DESCONOCIDO';
  if (!enBlanco(tipo.categoria)) {
    switch (tipo.categoria) {
      case 'LABORAL': return 'LABORAL';
      case 'PRESTACION_SERVICIOS': return 'PRESTACION_SERVICIOS';
      case 'APRENDIZAJE': return 'APRENDIZAJE';
      default: return 'DESCONOCIDO';
    }
  }
  const nombre = tipo.nombre;
  if (nombre == null) return 'DESCONOCIDO';
  if (LEGACY_LABORAL.includes(nombre)) return 'LABORAL';
  if (nombre === 'PRESTACION_SERVICIOS') return 'PRESTACION_SERVICIOS';
  if (nombre === 'APRENDIZAJE' || nombre === 'PRACTICAS_LABORALES') return 'APRENDIZAJE';
  return 'DESCONOCIDO';
};

/** Java aplicaCalculo. @param {TipoCalculo | null} tipo */
export const aplicaCalculo = (tipo) => tipo != null && categoriaDe(tipo) !== 'DESCONOCIDO';

/** @param {LineaCalculo} l */
const posicion = (l) => {
  const i = l.codigo == null ? -1 : ORDEN_LINEAS.indexOf(l.codigo);
  return i < 0 ? Number.MAX_SAFE_INTEGER : i;
};

/** Java ordenLineas: codigo precedence, then nombre (String.compareTo). @param {LineaCalculo} a @param {LineaCalculo} b */
const ordenLineas = (a, b) => {
  const pa = posicion(a);
  const pb = posicion(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  const na = a.nombre ?? '';
  const nb = b.nombre ?? '';
  return na < nb ? -1 : na > nb ? 1 : 0;
};

/**
 * D6: param-bound codigos. Java switches on the codigo and fails on null; a benefit without
 * codigo simply has no parameter binding here.
 * @param {string | null | undefined} codigo
 * @param {ParametrosCalculo} p
 */
const porcentajeParametro = (codigo, p) => {
  switch (codigo) {
    case 'SALUD':
    case 'SALUD_APRENDIZAJE': return texto(p.porcentajeSalud);
    case 'PENSION': return texto(p.porcentajePension);
    case 'ARL':
    case 'ARL_APRENDIZAJE': return texto(p.porcentajeArl);
    case 'CAJA_COMPENSACION': return texto(p.porcentajeCaja);
    case 'SENA': return texto(p.porcentajeSena);
    case 'ICBF': return texto(p.porcentajeIcbf);
    default: return null;
  }
};

/**
 * R6: override ?? param binding ?? benefit percentage ?? legacy constant.
 * @param {LineaCalculo} l
 * @param {ParametrosCalculo} p
 * @returns {string | null}
 */
const resolverPorcentaje = (l, p) => {
  if (l.porcentajeOverride != null) return texto(l.porcentajeOverride);
  const param = porcentajeParametro(l.codigo, p);
  if (param != null) return param;
  if (l.porcentaje != null) return texto(l.porcentaje);
  return (l.codigo != null && Object.hasOwn(LEGACY_PORCENTAJE_POR_CODIGO, l.codigo)) ? LEGACY_PORCENTAJE_POR_CODIGO[l.codigo] : null;
};

/**
 * Computes the snapshot lines of a contract (Java CalculadoraPrestaciones.calcular).
 * @param {ContextoCalculo | null} contexto
 * @param {string | number | null} remuneracion monthly remuneration
 * @param {string | null} fase learning phase (LECTIVA/PRACTICA)
 * @param {Aritmetica} d
 * @returns {LineaCalculada[]}
 */
export const calcularPrestaciones = (contexto, remuneracion, fase, d) => {
  if (contexto == null || contexto.tipoContrato == null || contexto.parametros == null || remuneracion == null) return [];
  const categoria = categoriaDe(contexto.tipoContrato);
  // OPS short-circuit (D9) and unknown categories produce nothing.
  if (categoria === 'PRESTACION_SERVICIOS' || categoria === 'DESCONOCIDO') return [];
  const p = contexto.parametros;
  const rem = String(remuneracion);

  /** @param {LineaCalculo} l @param {string} valor @returns {LineaCalculada} */
  const valorFijo = (l, valor) => ({
    concepto: l.nombre ?? null,
    tipo: l.tipo ?? null,
    quienPaga: enBlanco(l.quienPaga) ? QUIEN_PAGA_EMPLEADOR : /** @type {string} */ (l.quienPaga),
    base: null,
    porcentaje: null,
    valorMensual: d.escalarMitadArriba(valor, ESCALA),
    valorAnual: d.escalarMitadArriba(d.multiplicar(valor, 12), ESCALA),
    obligatoria: l.obligatoria ?? true,
  });

  /** @param {LineaCalculo} l @returns {LineaCalculada | null} */
  const calcularLinea = (l) => {
    if (l.codigo === 'AUXILIO_TRANSPORTE') return valorFijo(l, texto(p.auxilioTransporte) ?? '0');
    if (l.valorBase != null) return valorFijo(l, String(l.valorBase));
    const porcentaje = resolverPorcentaje(l, p);
    if (porcentaje == null) return null;
    const mensual = d.dividirMitadArriba(d.multiplicar(rem, porcentaje), 100, ESCALA);
    return {
      concepto: l.nombre ?? null,
      tipo: l.tipo ?? null,
      quienPaga: enBlanco(l.quienPaga) ? QUIEN_PAGA_EMPLEADOR : /** @type {string} */ (l.quienPaga),
      base: d.escalarMitadArriba(rem, ESCALA),
      porcentaje,
      valorMensual: mensual,
      valorAnual: d.escalarMitadArriba(d.multiplicar(mensual, 12), ESCALA),
      obligatoria: l.obligatoria ?? true,
    };
  };

  /** @type {LineaCalculada[]} */
  const resultado = [];
  const lineas = (contexto.lineas ?? [])
    .filter((l) => l != null && (l.aplica ?? true))
    // D10: ARL_APRENDIZAJE only during the practical phase.
    .filter((l) => !(l.codigo === 'ARL_APRENDIZAJE' && fase !== FASE_PRACTICA))
    .sort(ordenLineas);
  for (const l of lineas) {
    const c = calcularLinea(l);
    if (c) resultado.push(c);
  }
  return resultado;
};

/**
 * Snapshot rows for persistence (numbers, as the NUMERIC columns store them).
 * @param {LineaCalculada[]} lineas
 * @param {number} contratoId
 * @param {string} fechaCalculo
 * @param {Aritmetica} d
 * @returns {DatosCalculada[]}
 */
export const filasSnapshot = (lineas, contratoId, fechaCalculo, d) => lineas.map((l) => ({
  contratoId,
  concepto: l.concepto,
  tipo: l.tipo,
  quienPaga: l.quienPaga,
  base: l.base == null ? null : d.aNumero(l.base),
  porcentaje: l.porcentaje == null ? null : d.aNumero(l.porcentaje),
  valorMensual: d.aNumero(l.valorMensual),
  valorAnual: d.aNumero(l.valorAnual),
  obligatoria: l.obligatoria,
  fechaCalculo,
}));

// ---- Cost simulator (Java SimuladorCostoAplicacion) ----

/** @typedef {{ codigo?: string | null, porcentaje?: string | number | null } | null} ConceptoSolicitud */

/** @typedef {{ salario?: string | number | null, conceptos?: ConceptoSolicitud[] | null } | null} SolicitudSimulacion */

/**
 * @typedef {{
 *   codigo: string | null, concepto: string | null, porcentaje: string | null, valorMensual: string,
 *   quienPaga: string,
 * }} LineaSimulacion
 */

/** @typedef {{ salario: string, conceptos: LineaSimulacion[], totalEmpleador: string }} ResultadoSimulacion */

const CODIGOS_SIMULADOR = ['SALUD', 'PENSION', 'ARL', 'CAJA_COMPENSACION', 'ICBF', 'SENA'];

/** Frozen display names mirrored from the seeded catalog. @type {Record<string, string>} */
const CONCEPTO_POR_CODIGO = {
  SALUD: 'Salud',
  PENSION: 'Pensión',
  ARL: 'ARL',
  CAJA_COMPENSACION: 'Caja de Compensación',
  ICBF: 'ICBF',
  SENA: 'SENA',
};

/**
 * R5 request validation.
 * @param {SolicitudSimulacion} s
 * @param {Aritmetica} d
 * @returns {{ salario: string, conceptos: { codigo: string, porcentaje: string }[] }}
 */
export const validarSolicitudSimulacion = (s, d) => {
  if (s == null || s.salario == null || d.comparar(s.salario, 0) <= 0) {
    throw invalido('El salario debe ser mayor que cero');
  }
  if (s.conceptos == null || s.conceptos.length === 0) throw invalido('Debe incluir al menos un concepto');
  const vistos = new Set();
  /** @type {{ codigo: string, porcentaje: string }[]} */
  const conceptos = [];
  for (const c of s.conceptos) {
    const codigo = c == null ? null : (c.codigo ?? null);
    if (codigo == null || !CODIGOS_SIMULADOR.includes(codigo)) {
      throw invalido(`Código de concepto no permitido: ${codigo}`);
    }
    if (vistos.has(codigo)) throw invalido(`El código de concepto está duplicado: ${codigo}`);
    vistos.add(codigo);
    const porcentaje = /** @type {NonNullable<ConceptoSolicitud>} */ (c).porcentaje;
    if (porcentaje == null || d.comparar(porcentaje, 0) <= 0 || d.comparar(porcentaje, 100) > 0) {
      throw invalido(`El porcentaje del concepto ${codigo} debe estar entre 0 y 100`);
    }
    conceptos.push({ codigo, porcentaje: String(porcentaje) });
  }
  return { salario: String(s.salario), conceptos };
};

/**
 * Synthetic LABORAL context: one matrix row per concept with the requested percentage as override.
 * @param {{ codigo: string, porcentaje: string }[]} conceptos
 * @param {ParametrosCalculo} parametros
 * @returns {ContextoCalculo}
 */
export const contextoSimulacion = (conceptos, parametros) => ({
  tipoContrato: { nombre: 'SIMULACION', categoria: 'LABORAL' },
  lineas: conceptos.map((c) => ({
    codigo: c.codigo,
    nombre: CONCEPTO_POR_CODIGO[c.codigo] ?? null,
    tipo: 'LABORAL',
    quienPaga: 'EMPLEADOR',
    aplica: true,
    obligatoria: true,
    porcentajeOverride: c.porcentaje,
  })),
  parametros,
});

/**
 * Engine lines -> response; total = salario + employer-paid lines, in cents (HALF_UP).
 * @param {string} salario
 * @param {LineaCalculada[]} lineas
 * @param {Aritmetica} d
 * @returns {ResultadoSimulacion}
 */
export const resultadoSimulacion = (salario, lineas, d) => {
  let total = '0';
  /** @type {LineaSimulacion[]} */
  const conceptos = [];
  for (const l of lineas) {
    const codigo = Object.keys(CONCEPTO_POR_CODIGO).find((k) => CONCEPTO_POR_CODIGO[k] === l.concepto) ?? null;
    conceptos.push({ codigo, concepto: l.concepto, porcentaje: l.porcentaje, valorMensual: l.valorMensual, quienPaga: l.quienPaga });
    if (l.quienPaga === QUIEN_PAGA_EMPLEADOR) total = d.sumar(total, l.valorMensual);
  }
  return { salario, conceptos, totalEmpleador: d.escalarMitadArriba(d.sumar(total, salario), ESCALA) };
};

/**
 * Java SimuladorCostoAplicacion.calcular: validate -> legal snapshot -> synthetic context ->
 * engine -> response. Pure: no persistence, no side effects.
 * @param {SolicitudSimulacion} solicitud
 * @param {() => ParametrosCalculo} parametroVigente throws when no legal parameters exist
 * @param {Aritmetica} d
 * @returns {ResultadoSimulacion}
 */
export const simularCosto = (solicitud, parametroVigente, d) => {
  const s = validarSolicitudSimulacion(solicitud, d);
  const parametros = parametroVigente();
  const lineas = calcularPrestaciones(contextoSimulacion(s.conceptos, parametros), s.salario, null, d);
  return resultadoSimulacion(s.salario, lineas, d);
};
