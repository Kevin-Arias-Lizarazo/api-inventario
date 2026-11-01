// @ts-check
// CSV reader over csv-parse (async callback API, row limit).
import { parse } from 'csv-parse';

/** @returns {import('./contratos.js').LectorCsv} */
export const crearLectorCsv = () => ({
  leer(contenido, opciones = {}) {
    return new Promise((resolver, rechazar) => {
      parse(
        contenido,
        {
          delimiter: opciones.delimitador ?? [',', ';'],
          bom: true,
          relax_column_count: true,
          skip_empty_lines: true,
          trim: true,
          to: opciones.maxFilas ?? 50_000,
        },
        (err, filas) => (err ? rechazar(err) : resolver(/** @type {string[][]} */ (filas))),
      );
    });
  },
  leerConLineas(contenido, opciones = {}) {
    return new Promise((resolver, rechazar) => {
      parse(
        contenido,
        {
          delimiter: opciones.delimitador ?? [',', ';'],
          bom: true,
          relax_column_count: true,
          relax_quotes: true,
          skip_empty_lines: true,
          trim: true,
          info: true,
          to: opciones.maxFilas ?? 50_000,
        },
        (err, registros) => {
          if (err) return rechazar(err);
          const lista = /** @type {{ record: string[], info: { lines: number } }[]} */ (/** @type {unknown} */ (registros));
          resolver(lista.map((r) => ({ linea: r.info.lines, celdas: r.record })));
        },
      );
    });
  },
});
