// @ts-check
// Minimal ZIP writer over node:zlib (deflate, UTF-8 names, no ZIP64). Each file is read and
// compressed on its own and appended to the archive on disk, so memory stays bounded by the
// largest single file (uploads are capped at 10 MB each).
import { open, readFile } from 'node:fs/promises';
import { crc32, deflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

const deflar = promisify(deflateRaw);

const MAX_32 = 0xffffffff;
const MAX_ENTRADAS = 0xffff;
const BANDERA_UTF8 = 0x0800;
const METODO_DEFLATE = 8;
const VERSION = 20;

/**
 * MS-DOS date/time of a Date (local time, 2-second resolution).
 * @param {Date} d
 */
const fechaDos = (d) => ({
  hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  fecha: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
});

/**
 * @typedef {{ nombre: Buffer, crc: number, comprimido: number, original: number, desplazamiento: number,
 *   hora: number, fecha: number }} EntradaCentral
 */

/** @returns {import('./contratos.js').EscritorZip} */
export const crearEscritorZip = () => ({
  async comprimir(entradas, destino) {
    if (entradas.length > MAX_ENTRADAS) throw new Error('Demasiados archivos para comprimir');
    const fh = await open(destino, 'w');
    try {
      let posicion = 0;
      /** @param {Buffer} b */
      const escribir = async (b) => {
        await fh.write(b, 0, b.length, posicion);
        posicion += b.length;
      };
      /** @type {EntradaCentral[]} */
      const central = [];
      const { hora, fecha } = fechaDos(new Date());

      for (const e of entradas) {
        const datos = await readFile(e.ruta);
        const comprimido = await deflar(datos);
        const crc = crc32(datos) >>> 0;
        const nombre = Buffer.from(e.nombre, 'utf8');
        if (datos.length > MAX_32 || comprimido.length > MAX_32 || posicion > MAX_32) {
          throw new Error('El archivo comprimido excede el tamaño permitido');
        }
        const cab = Buffer.alloc(30);
        cab.writeUInt32LE(0x04034b50, 0);
        cab.writeUInt16LE(VERSION, 4);
        cab.writeUInt16LE(BANDERA_UTF8, 6);
        cab.writeUInt16LE(METODO_DEFLATE, 8);
        cab.writeUInt16LE(hora, 10);
        cab.writeUInt16LE(fecha, 12);
        cab.writeUInt32LE(crc, 14);
        cab.writeUInt32LE(comprimido.length, 18);
        cab.writeUInt32LE(datos.length, 22);
        cab.writeUInt16LE(nombre.length, 26);
        cab.writeUInt16LE(0, 28);
        central.push({ nombre, crc, comprimido: comprimido.length, original: datos.length, desplazamiento: posicion, hora, fecha });
        await escribir(cab);
        await escribir(nombre);
        await escribir(comprimido);
      }

      const inicioCentral = posicion;
      for (const c of central) {
        const cab = Buffer.alloc(46);
        cab.writeUInt32LE(0x02014b50, 0);
        cab.writeUInt16LE(VERSION, 4);
        cab.writeUInt16LE(VERSION, 6);
        cab.writeUInt16LE(BANDERA_UTF8, 8);
        cab.writeUInt16LE(METODO_DEFLATE, 10);
        cab.writeUInt16LE(c.hora, 12);
        cab.writeUInt16LE(c.fecha, 14);
        cab.writeUInt32LE(c.crc, 16);
        cab.writeUInt32LE(c.comprimido, 20);
        cab.writeUInt32LE(c.original, 24);
        cab.writeUInt16LE(c.nombre.length, 28);
        cab.writeUInt16LE(0, 30); // extra length
        cab.writeUInt16LE(0, 32); // comment length
        cab.writeUInt16LE(0, 34); // disk number
        cab.writeUInt16LE(0, 36); // internal attributes
        cab.writeUInt32LE(0, 38); // external attributes
        cab.writeUInt32LE(c.desplazamiento, 42);
        await escribir(cab);
        await escribir(c.nombre);
      }
      const tamanoCentral = posicion - inicioCentral;
      if (posicion > MAX_32) throw new Error('El archivo comprimido excede el tamaño permitido');

      const fin = Buffer.alloc(22);
      fin.writeUInt32LE(0x06054b50, 0);
      fin.writeUInt16LE(0, 4);
      fin.writeUInt16LE(0, 6);
      fin.writeUInt16LE(central.length, 8);
      fin.writeUInt16LE(central.length, 10);
      fin.writeUInt32LE(tamanoCentral, 12);
      fin.writeUInt32LE(inicioCentral, 16);
      fin.writeUInt16LE(0, 20);
      await escribir(fin);
    } finally {
      await fh.close();
    }
  },
});
