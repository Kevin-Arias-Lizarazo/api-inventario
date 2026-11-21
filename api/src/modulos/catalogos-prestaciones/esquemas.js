// @ts-check
// HTTP schemas for the benefit catalogs. The frontend sends whole objects on PUT (id and, for the
// matrix, the serialized aplicaRaw/obligatoriaRaw): accepted and ignored. Numbers follow
// Jackson's lenient coercion (numeric strings accepted, "" -> null; Integer/Long truncated).
// Money (valorBase, smlmv, auxilioTransporte) is integer cents in both directions (C5).
import { z } from 'zod';
import { PaginaSalida, CentavosEntrada } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Long / Integer: number or numeric string; decimals truncated; "" -> null. */
const entero = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

/** Java int `anio`: like entero, limited to the int range. */
const enteroInt = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(-2147483648).max(2147483647).nullable());

/** Java BigDecimal read as a JS number (percentages). */
const decimal = () =>
  z.union([z.number(), z.string().max(64), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Number(v)))
    .pipe(z.number().finite().nullable());

const booleano = () => z.boolean().nullable().optional();

// ---- Inputs ----

export const TipoContratoEntrada = z.object({
  id: z.unknown().optional(),
  nombre: texto(200),
  descripcion: texto(1000),
  activo: booleano(),
  codigo: texto(100),
  categoria: texto(50),
});

export const PrestacionEntrada = z.object({
  id: z.unknown().optional(),
  nombre: texto(200),
  tipo: texto(50),
  obligatoria: booleano(),
  activo: booleano(),
  codigo: texto(100),
  categoria: texto(50),
  quienPaga: texto(50),
  porcentaje: decimal(),
  valorBase: CentavosEntrada(),
});

export const RelacionEntrada = z.object({
  id: z.unknown().optional(),
  tipoContratoId: entero(),
  prestacionId: entero(),
  aplica: booleano(),
  obligatoria: booleano(),
  porcentajeOverride: decimal(),
  aplicaRaw: z.unknown().optional(),
  obligatoriaRaw: z.unknown().optional(),
});

export const ParametroEntrada = z.object({
  id: z.unknown().optional(),
  anio: enteroInt(),
  smlmv: CentavosEntrada(),
  auxilioTransporte: CentavosEntrada(),
  porcentajeSalud: decimal(),
  porcentajePension: decimal(),
  porcentajeArl: decimal(),
  porcentajeCaja: decimal(),
  porcentajeSena: decimal(),
  porcentajeIcbf: decimal(),
  umbralAuxilioTransporteSmmlv: decimal(),
  exencionParafiscalesTrabajadores: booleano(),
});

/** GET /api/matriz-prestaciones?tipoContratoId= (Spring ignores unknown params). */
export const MatrizQuery = z.object({
  tipoContratoId: z.string().max(32).regex(/^\s*([+-]?\d+)?\s*$/).optional(),
});

/** @param {string | undefined} v @returns {number | null} */
export const idDesdeQuery = (v) => (v == null || v.trim() === '' ? null : Number.parseInt(v.trim(), 10));

export const TipoContratoIdParams = z.object({
  tipoContratoId: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

// ---- Outputs ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();
const cent = () => z.number().int().nullable();

export const TipoContratoSalida = z.object({
  id: z.number().int(), nombre: str(), descripcion: str(), activo: z.boolean().nullable(), codigo: str(), categoria: str(),
});

/** Java @JsonInclude(NON_NULL): absent keys stay absent. */
export const PrestacionSalida = z.object({
  id: z.number().int().optional(),
  nombre: z.string().optional(),
  tipo: z.string().optional(),
  obligatoria: z.boolean().optional(),
  activo: z.boolean().optional(),
  codigo: z.string().optional(),
  categoria: z.string().optional(),
  quienPaga: z.string().optional(),
  porcentaje: z.number().optional(),
  valorBase: z.number().int().optional(),
});

export const RelacionSalida = z.object({
  id: z.number().int(), tipoContratoId: num(), prestacionId: num(), aplica: z.boolean(), aplicaRaw: z.boolean().nullable(),
  obligatoria: z.boolean(), obligatoriaRaw: z.boolean().nullable(), porcentajeOverride: num(),
});

export const ParametroSalida = z.object({
  id: z.number().int(), anio: z.number().int(), smlmv: cent(), auxilioTransporte: cent(),
  porcentajeSalud: num(), porcentajePension: num(), porcentajeArl: num(), porcentajeCaja: num(),
  porcentajeSena: num(), porcentajeIcbf: num(), umbralAuxilioTransporteSmmlv: num(),
  exencionParafiscalesTrabajadores: z.boolean().nullable(),
});

export const TiposContratoPagina = PaginaSalida(TipoContratoSalida);
export const PrestacionesPagina = PaginaSalida(PrestacionSalida);

// ---- DTO -> command ----

/** @param {z.infer<typeof TipoContratoEntrada>} d @returns {import('./dominio.js').ComandoTipoContrato} */
export const aComandoTipo = (d) => ({
  nombre: d.nombre, descripcion: d.descripcion, activo: d.activo, codigo: d.codigo, categoria: d.categoria,
});

/** @param {z.infer<typeof PrestacionEntrada>} d @returns {import('./dominio.js').ComandoPrestacion} */
export const aComandoPrestacion = (d) => ({
  nombre: d.nombre, tipo: d.tipo, obligatoria: d.obligatoria, activo: d.activo, codigo: d.codigo,
  categoria: d.categoria, quienPaga: d.quienPaga, porcentaje: d.porcentaje, valorBase: d.valorBase,
});

/** @param {z.infer<typeof RelacionEntrada>} d @returns {import('./dominio.js').ComandoRelacion} */
export const aComandoRelacion = (d) => ({
  tipoContratoId: d.tipoContratoId, prestacionId: d.prestacionId, aplica: d.aplica, obligatoria: d.obligatoria,
  porcentajeOverride: d.porcentajeOverride,
});

/** @param {z.infer<typeof ParametroEntrada>} d @returns {import('./dominio.js').ComandoParametro} */
export const aComandoParametro = (d) => ({
  anio: d.anio, smlmv: d.smlmv, auxilioTransporte: d.auxilioTransporte, porcentajeSalud: d.porcentajeSalud,
  porcentajePension: d.porcentajePension, porcentajeArl: d.porcentajeArl, porcentajeCaja: d.porcentajeCaja,
  porcentajeSena: d.porcentajeSena, porcentajeIcbf: d.porcentajeIcbf,
  umbralAuxilioTransporteSmmlv: d.umbralAuxilioTransporteSmmlv,
  exencionParafiscalesTrabajadores: d.exencionParafiscalesTrabajadores,
});
