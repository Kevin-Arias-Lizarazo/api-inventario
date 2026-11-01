// @ts-check
// HTTP schemas for /api/entregas-epp and /api/entregas-ropa. The frontend sends whole objects on
// PUT (id and nested empleado/epp objects): nested objects are reduced to their id. Query
// integers follow Spring's conversion (invalid -> 400; blank -> the @RequestParam default).
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

/** @param {unknown} v */
const vacio = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/** Java Long ids. */
const largo = () =>
  z.union([z.number(), z.string().max(32), z.null()]).optional()
    .transform((v) => (vacio(v) ? null : Math.trunc(Number(v))))
    .pipe(z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).nullable());

const referencia = () => z.object({ id: largo() }).nullable().optional();

const enteroQuery = () => z.string().max(12).regex(/^\s*([+-]?\d{1,10})?\s*$/).optional();

/** @param {string | undefined} v @param {number} porDefecto @returns {number} */
export const enteroDesdeQuery = (v, porDefecto) => (v == null || v.trim() === '' ? porDefecto : Number.parseInt(v.trim(), 10));

/** @param {string | undefined} v @returns {number | null} */
export const idDesdeQuery = (v) => (v == null || v.trim() === '' ? null : Number.parseInt(v.trim(), 10));

export const EntregaEppEntrada = z.strictObject({
  id: z.unknown().optional(),
  fecha: texto(30),
  observacion: texto(2000),
  fotoUrl: texto(500),
  firmaUrl: texto(500),
  fechaVencimiento: texto(30),
  empleado: referencia(),
  epp: referencia(),
});

export const EntregaRopaEntrada = z.strictObject({
  id: z.unknown().optional(),
  fecha: texto(30),
  fotoUrl: texto(500),
  firmaUrl: texto(500),
  observacion: texto(2000),
  empleado: referencia(),
});

/** GET /api/entregas-epp/filtradas?fecha=&empleadoId=&eppId=&orden=desc&pagina=0&tamano=30 */
export const FiltradasEppQuery = z.object({
  fecha: z.string().max(30).optional(),
  empleadoId: enteroQuery(),
  eppId: enteroQuery(),
  orden: z.string().max(10).optional(),
  pagina: enteroQuery(),
  tamano: enteroQuery(),
});

// ---- Outputs (Jackson includes nulls) ----

const num = () => z.number().nullable();
const str = () => z.string().nullable();

const EmpleadoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), documento: str(), cargo: str(), telefono: str(),
  correo: str(), direccion: str(), fechaIngreso: str(), hojaVida: str(), fotoUrl: str(), contratado: z.boolean().nullable(),
});

const EppSalida = z.object({
  id: z.number().int(), nombre: str(), marca: str(), descripcion: str(), stock: num(), ultimoCosto: num(),
  stockMinimo: num(), fechaVencimiento: str(), fotoUrl: str(),
});

export const EntregaEppSalida = z.object({
  id: z.number().int(), fecha: str(), observacion: str(), fotoUrl: str(), firmaUrl: str(), fechaVencimiento: str(),
  empleado: EmpleadoSalida.nullable(), epp: EppSalida.nullable(),
});

export const EntregaRopaSalida = z.object({
  id: z.number().int(), fecha: str(), fotoUrl: str(), firmaUrl: str(), observacion: str(),
  empleado: EmpleadoSalida.nullable(),
});

export const EntregasEppPagina = PaginaSalida(EntregaEppSalida);
export const EntregasRopaPagina = PaginaSalida(EntregaRopaSalida);

/** @param {z.infer<typeof EntregaEppEntrada>} d @returns {import('./dominio.js').ComandoEntregaEpp} */
export const aComandoEpp = (d) => ({
  fecha: d.fecha, observacion: d.observacion, fotoUrl: d.fotoUrl, firmaUrl: d.firmaUrl,
  fechaVencimiento: d.fechaVencimiento, empleadoId: d.empleado?.id ?? null, eppId: d.epp?.id ?? null,
});

/** @param {z.infer<typeof EntregaRopaEntrada>} d @returns {import('./dominio.js').ComandoEntregaRopa} */
export const aComandoRopa = (d) => ({
  fecha: d.fecha, fotoUrl: d.fotoUrl, firmaUrl: d.firmaUrl, observacion: d.observacion, empleadoId: d.empleado?.id ?? null,
});
