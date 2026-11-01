// @ts-check
// Streaming ZIP reader over yauzl with limits (zip bomb and zip slip protection).
import yauzl from 'yauzl';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

/**
 * @param {string} archivo
 * @returns {Promise<import('yauzl').ZipFile>}
 */
const abrir = (archivo) =>
  new Promise((resolver, rechazar) => {
    yauzl.open(archivo, { lazyEntries: true, autoClose: true, strictFileNames: true, validateEntrySizes: true }, (err, zip) =>
      err || !zip ? rechazar(err ?? new Error('ZIP inválido')) : resolver(zip),
    );
  });

/**
 * @param {import('yauzl').ZipFile} zip
 * @param {import('yauzl').Entry} entrada
 * @returns {Promise<import('node:stream').Readable>}
 */
const flujo = (zip, entrada) =>
  new Promise((resolver, rechazar) => {
    zip.openReadStream(entrada, (err, s) => (err || !s ? rechazar(err ?? new Error('ZIP inválido')) : resolver(s)));
  });

/**
 * Byte counter that aborts when the real decompressed size exceeds the limit.
 * @param {{ total: number }} contador
 * @param {number} maxBytes
 */
const limitador = (contador, maxBytes) =>
  new Transform({
    transform(chunk, _enc, cb) {
      contador.total += chunk.length;
      if (contador.total > maxBytes) cb(new Error('El archivo comprimido excede el tamaño permitido'));
      else cb(null, chunk);
    },
  });

/**
 * Iterates entries applying limits.
 * @param {string} archivo
 * @param {{ maxEntradas: number, maxBytes: number, maxRazon: number }} limites
 * @param {(zip: import('yauzl').ZipFile, e: import('yauzl').Entry) => Promise<void>} alEntrar
 * @returns {Promise<import('./contratos.js').EntradaZip[]>}
 */
const recorrer = async (archivo, limites, alEntrar) => {
  const zip = await abrir(archivo);
  if (zip.entryCount > limites.maxEntradas) {
    zip.close();
    throw new Error('El archivo comprimido tiene demasiadas entradas');
  }
  /** @type {import('./contratos.js').EntradaZip[]} */
  const lista = [];
  let declarado = 0;
  return new Promise((resolver, rechazar) => {
    zip.on('error', rechazar);
    zip.on('end', () => resolver(lista));
    zip.on('entry', async (/** @type {import('yauzl').Entry} */ e) => {
      try {
        const esDirectorio = e.fileName.endsWith('/');
        declarado += e.uncompressedSize;
        if (declarado > limites.maxBytes) throw new Error('El archivo comprimido excede el tamaño permitido');
        if (!esDirectorio && e.compressedSize > 0 && e.uncompressedSize / e.compressedSize > limites.maxRazon) {
          throw new Error('El archivo comprimido tiene una razón de compresión sospechosa');
        }
        lista.push({ nombre: e.fileName, tamano: e.uncompressedSize, esDirectorio });
        await alEntrar(zip, e);
        zip.readEntry();
      } catch (err) {
        zip.close();
        rechazar(err);
      }
    });
    zip.readEntry();
  });
};

/** @returns {import('./contratos.js').LectorZip} */
export const crearLectorZip = () => ({
  async extraer(archivo, destino, limites, renombrar) {
    const raiz = path.resolve(destino);
    await mkdir(raiz, { recursive: true });
    const contador = { total: 0 };
    return recorrer(archivo, limites, async (zip, e) => {
      if (e.fileName.endsWith('/')) return;
      const nombre = renombrar ? renombrar(e.fileName) : e.fileName;
      if (nombre == null || nombre === '') return;
      const salida = path.resolve(raiz, nombre);
      if (salida !== raiz && !salida.startsWith(raiz + path.sep)) {
        throw new Error('El archivo comprimido contiene rutas no válidas');
      }
      await mkdir(path.dirname(salida), { recursive: true });
      await pipeline(await flujo(zip, e), limitador(contador, limites.maxBytes), createWriteStream(salida));
    });
  },
  async listar(archivo, limites) {
    return recorrer(archivo, limites, async () => {});
  },
  async leerEntrada(archivo, nombre, maxBytes) {
    /** @type {Buffer | null} */
    let resultado = null;
    await recorrer(archivo, { maxEntradas: 100_000, maxBytes: Number.MAX_SAFE_INTEGER, maxRazon: Number.MAX_SAFE_INTEGER }, async (zip, e) => {
      if (e.fileName !== nombre || resultado) return;
      /** @type {Buffer[]} */
      const partes = [];
      const contador = { total: 0 };
      const lim = limitador(contador, maxBytes);
      lim.on('data', (/** @type {Buffer} */ b) => partes.push(b));
      await pipeline(await flujo(zip, e), lim);
      resultado = Buffer.concat(partes);
    });
    return resultado;
  },
});
