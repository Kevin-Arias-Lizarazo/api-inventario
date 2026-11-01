// @ts-check
// Uploads (fixes S1): whitelist by real content (magic bytes), extension derived from the
// detected type, never from the original name. Served with fixed Content-Type, nosniff,
// CSP sandbox and private cache, only through signed URLs.
import { open, mkdir, copyFile, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { invalido, noEncontrado } from '#nucleo/errores.js';
import { NOMBRE_VALIDO } from './urls-firmadas.js';

/** @typedef {'jpg' | 'png' | 'webp' | 'pdf'} Extension */

/** @type {Record<Extension, string>} */
const TIPOS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };

/**
 * @param {Buffer} b first bytes of the file
 * @returns {Extension | null}
 */
export const detectarTipo = (b) => {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  return null;
};

/** @param {string} ruta */
const leerCabecera = async (ruta) => {
  const fh = await open(ruta, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, 16, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
};

/**
 * @param {{
 *   dirUploads: string,
 *   aleatorio: import('#dependencias/contratos.js').Aleatorio,
 *   urls: import('./urls-firmadas.js').UrlsFirmadas,
 *   bitacora: import('../auditoria/bitacora.js').Bitacora,
 *   transaccion: <T>(fn: () => T) => T,
 * }} deps
 */
export const crearArchivos = ({ dirUploads, aleatorio, urls, bitacora, transaccion }) => {
  /**
   * Stores an uploaded temp file after validating its content.
   * @param {import('../http/ruta.js').ArchivoSubido | undefined} archivo
   * @param {import('../auditoria/bitacora.js').ContextoAuditoria} ctx
   * @returns {Promise<string>} stored URL "/archivos/<name>"
   */
  const guardar = async (archivo, ctx) => {
    if (!archivo || archivo.tamano === 0) throw invalido('El archivo está vacío');
    const tipo = detectarTipo(await leerCabecera(archivo.ruta));
    if (!tipo) throw invalido('Tipo de archivo no permitido. Use JPEG, PNG, WebP o PDF');
    const nombre = `${aleatorio.uuid().replaceAll('-', '')}.${tipo}`;
    await mkdir(dirUploads, { recursive: true });
    const destino = path.join(dirUploads, nombre);
    await copyFile(archivo.ruta, destino);
    try {
      transaccion(() =>
        bitacora.registrar(ctx, {
          accion: 'archivos.subir',
          entidad: { tipo: 'archivos', id: nombre },
          despues: { nombre, tipo, tamano: archivo.tamano },
        }),
      );
    } catch (err) {
      await rm(destino, { force: true });
      throw err;
    }
    return `/archivos/${nombre}`;
  };

  /**
   * Streams a stored file with hardened headers. The caller validates the signature.
   * @param {string} nombre
   * @param {import('express').Response} res
   */
  const servir = async (nombre, res) => {
    if (!NOMBRE_VALIDO.test(nombre)) throw noEncontrado('Archivo no encontrado');
    const ruta = path.join(dirUploads, nombre);
    // Content type comes from the real bytes (legacy files may carry any extension).
    /** @type {Extension | null} */
    let ext = null;
    try {
      ext = detectarTipo(await leerCabecera(ruta));
    } catch {
      throw noEncontrado('Archivo no encontrado');
    }
    if (!ext) throw noEncontrado('Archivo no encontrado');
    const tipo = ext;
    const flujo = createReadStream(ruta);
    flujo.on('error', () => {
      if (!res.headersSent) res.status(404).json({ mensaje: 'Archivo no encontrado' });
      else res.end();
    });
    flujo.once('open', () => {
      res.status(200);
      res.setHeader('Content-Type', TIPOS[tipo]);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('Content-Disposition', tipo === 'pdf' ? 'attachment' : 'inline');
      flujo.pipe(res);
    });
  };

  return { guardar, servir, urls };
};

/** @typedef {ReturnType<typeof crearArchivos>} Archivos */

/**
 * Platform routes for files: POST /api/archivos and GET /archivos/:nombre (signed).
 * @param {import('../http/ruta.js').Ruta} ruta
 * @param {Archivos} archivos
 */
export const registrarRutasArchivos = (ruta, archivos) => {
  ruta({
    metodo: 'POST',
    path: '/api/archivos',
    acceso: 'autenticado',
    entrada: { body: z.strictObject({}) },
    salida: z.object({ url: z.string() }),
    multipart: { archivos: ['archivo'] },
    handler: async ({ archivos: subidos }, ctx) => {
      const url = await archivos.guardar(subidos.archivo, ctx.auditoria);
      return { url: archivos.urls.firmar(url) };
    },
  });

  ruta({
    metodo: 'GET',
    path: '/archivos/:nombre',
    acceso: 'publico',
    entrada: {
      params: z.strictObject({ nombre: z.string().max(64) }),
      query: z.object({ exp: z.string().max(16).optional(), sig: z.string().max(128).optional() }),
    },
    salida: 'crudo',
    handler: async ({ params, query }, ctx) => {
      if (!archivos.urls.valida(params.nombre, query.exp, query.sig)) {
        ctx.res.status(403).json({ mensaje: 'Acceso denegado' });
        return;
      }
      await archivos.servir(params.nombre, ctx.res);
    },
  });
};
