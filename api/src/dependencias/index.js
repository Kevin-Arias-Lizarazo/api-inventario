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
import { crearClienteNube } from './cliente-nube.js';

/**
 * @param {import('#config/index.js').Config} config
 * @returns {import('./contratos.js').Dependencias}
 */
export const crearDependencias = (config) => {
  // The `nube` config group (NUBE_URL, NUBE_TIMEOUT_MS) is added to Config by the parallel T1 worker
  // (odd/tasks/api-sincronizacion-nube.md, S1); read it as an injected value so this file neither
  // imports nor duplicates that group and works before and after it lands.
  const nube = /** @type {{ nube?: import('./cliente-nube.js').ConfigNube }} */ (/** @type {unknown} */ (config)).nube;
  return {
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
    clienteNube: crearClienteNube({ nube }),
  };
};
