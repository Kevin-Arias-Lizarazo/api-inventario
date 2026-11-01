// @ts-check
// drizzle-kit is used only to GENERATE migration SQL for review (never `push`).
// Generated files must be renamed to the NNNN_name.sql convention of plataforma/db/migrador.js.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/plataforma/db/esquema/index.js',
  out: './drizzle/generadas',
  dbCredentials: { url: process.env.INVENTARIO_DB ?? './data/inventario.db' },
});
