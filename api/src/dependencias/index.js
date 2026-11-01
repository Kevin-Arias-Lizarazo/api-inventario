// @ts-check
// Single place that decides which implementation backs each dependency interface.
import { crearHasherBcrypt } from './hasher-bcrypt.js';
import { crearRegistroPino } from './registro-pino.js';
import { crearRelojSistema } from './reloj-sistema.js';
import { crearAleatorioNode, crearResumenNode } from './cripto-node.js';
import { crearDecimal } from './decimal-decimaljs.js';
import { crearGeneradorPdfkit } from './pdf-pdfkit.js';
import { crearLectorCsv } from './csv-csvparse.js';
import { crearLectorZip } from './zip-yauzl.js';
import { crearEscritorZip } from './zip-escritor-node.js';

/**
 * @param {import('#config/index.js').Config} config
 * @returns {import('./contratos.js').Dependencias}
 */
export const crearDependencias = (config) => ({
  hasher: crearHasherBcrypt(),
  registro: crearRegistroPino({ nivel: config.logNivel }),
  reloj: crearRelojSistema(config.zonaHoraria),
  aleatorio: crearAleatorioNode(),
  resumen: crearResumenNode(),
  decimal: crearDecimal(),
  pdf: crearGeneradorPdfkit(),
  csv: crearLectorCsv(),
  zip: crearLectorZip(),
  escritorZip: crearEscritorZip(),
});
