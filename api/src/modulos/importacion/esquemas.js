// @ts-check
// HTTP schemas for /api/importar/{recurso}. Java takes `@RequestBody String`: the frontend posts
// the CSV as a JSON string; text/plain and text/csv bodies are accepted too.
import { z } from 'zod';

export const RecursoParams = z.strictObject({ recurso: z.string().min(1).max(100) });

/** Any body; non-string bodies count as empty (-> "CSV vacío"). */
export const CsvEntrada = z.unknown();

export const ImportacionSalida = z.object({
  creados: z.number().int(),
  errores: z.array(z.string()),
});

/** @param {unknown} body */
export const aTextoCsv = (body) => (typeof body === 'string' ? body : '');
