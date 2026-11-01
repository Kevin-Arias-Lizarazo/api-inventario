// @ts-check
// HTTP schemas for /api/minutas. The frontend sends whole objects on PUT (id and nested
// empleado/proyecto objects): nested objects are reduced to their id. Query integers follow
// Spring's conversion (invalid -> 400; blank -> the @RequestParam default).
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

const ENTERO = /^\s*([+-]?\d{1,10})?\s*$/;
const enteroQuery = () => z.string().max(12).regex(ENTERO).optional();

/** @param {string | undefined} v @param {number} porDefecto @returns {number} */
export const enteroDesdeQuery = (v, porDefecto) => (v == null || v.trim() === '' ? porDefecto : Number.parseInt(v.trim(), 10));

/** @param {string | undefined} v @returns {number | null} */
export const idDesdeQuery = (v) => (v == null || v.trim() === '' ? null : Number.parseInt(v.trim(), 10));

export const MinutaEntrada = z.strictObject({
  id: z.unknown().optional(),
  hora: texto(20),
  fecha: texto(30),
  empleado: referencia(),
  proyecto: referencia(),
});

export const LoteMinutasEntrada = z.array(MinutaEntrada).max(1000);

/** GET /api/minutas/recientes?pagina=0&tamano=30 */
export const RecientesQuery = z.object({ pagina: enteroQuery(), tamano: enteroQuery() });

/** GET /api/minutas/filtradas?fecha=&empleadoId=&q=&orden=desc&pagina=0&tamano=30 */
export const FiltradasQuery = z.object({
  fecha: z.string().max(30).optional(),
  empleadoId: enteroQuery(),
  q: z.string().max(200).optional(),
  orden: z.string().max(10).optional(),
  pagina: enteroQuery(),
  tamano: enteroQuery(),
});

/** GET /api/minutas/resumen-inasistencias?desde=&hasta=&empleadoId= (desde/hasta checked by the use case). */
export const ResumenQuery = z.object({
  desde: z.string().max(30).optional(),
  hasta: z.string().max(30).optional(),
  empleadoId: enteroQuery(),
});

// ---- Outputs (Jackson includes nulls) ----

const str = () => z.string().nullable();

const EmpleadoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), documento: str(), cargo: str(), telefono: str(),
  correo: str(), direccion: str(), fechaIngreso: str(), hojaVida: str(), fotoUrl: str(), contratado: z.boolean().nullable(),
});

const ProyectoSalida = z.object({
  id: z.number().int(), codigo: str(), nombre: str(), cliente: str(), ubicacion: str(), descripcion: str(),
  fechaInicio: str(), fechaFin: str(), estado: str(),
});

export const MinutaSalida = z.object({
  id: z.number().int(), hora: str(), fecha: str(), empleado: EmpleadoSalida.nullable(), proyecto: ProyectoSalida.nullable(),
});

export const MinutasPagina = PaginaSalida(MinutaSalida);

export const LoteSalida = z.object({ creadas: z.number().int() });

export const ResumenSalida = z.object({
  empleadoId: z.number().int(), empleadoNombre: str(), diasConMinuta: z.array(z.string()),
  diasSinMinuta: z.array(z.string()), totalConMinuta: z.number().int(), totalSinMinuta: z.number().int(),
});

/** @param {z.infer<typeof MinutaEntrada>} d @returns {import('./dominio.js').ComandoMinuta} */
export const aComando = (d) => ({
  hora: d.hora, fecha: d.fecha, empleadoId: d.empleado?.id ?? null, proyectoId: d.proyecto?.id ?? null,
});
