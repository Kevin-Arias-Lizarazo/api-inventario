// @ts-check
// React SPA: static files and client-side routes (Java SpaForwardFiltro) with an upgrade-safe
// cache policy (C25a). index.html is revalidated on every load, so after an upgrade browsers never
// keep an index that points at hashed bundles that no longer exist (404 -> blank screen); files
// under assets/ carry a content hash in their name and never change.
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';

const INMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDAR = 'no-cache';
const UNA_HORA = 'public, max-age=3600';

/**
 * Cache-Control for one file of the built SPA.
 * @param {string} rutaRelativa path relative to the SPA folder ('/' or '\' separators)
 * @returns {string}
 */
export const cacheSpa = (rutaRelativa) => {
  const r = rutaRelativa.replaceAll('\\', '/').replace(/^\.?\/+/, '');
  if (r.startsWith('assets/')) return INMUTABLE;
  if (r.endsWith('.html')) return REVALIDAR;
  // Unhashed root files (favicon, manifest...): the previous one-hour policy.
  return UNA_HORA;
};

/**
 * Mounts the SPA when `dirSpa` holds an index.html; otherwise does nothing and logs one notice.
 * @param {import('express').Express} app
 * @param {string} dirSpa
 * @param {(mensaje: string) => void} [avisar]
 * @returns {boolean} true when mounted
 */
export const montarSpa = (app, dirSpa, avisar = (mensaje) => console.warn(mensaje)) => {
  if (!dirSpa) return false;
  const indice = path.join(dirSpa, 'index.html');
  if (!existsSync(indice)) {
    avisar(`Cliente web no montado: falta ${indice}. La API continúa funcionando sin la interfaz web.`);
    return false;
  }
  app.use(express.static(dirSpa, {
    index: 'index.html',
    fallthrough: true,
    // Runs before `send` writes its own Cache-Control, which it skips when one is already set.
    setHeaders: (res, ruta) => {
      res.setHeader('Cache-Control', cacheSpa(path.relative(dirSpa, ruta)));
    },
  }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/archivos/') || req.path.startsWith('/assets/')) return next();
    const ultimo = req.path.slice(req.path.lastIndexOf('/') + 1);
    if (ultimo.includes('.')) return next();
    res.setHeader('Cache-Control', cacheSpa('index.html'));
    res.sendFile(indice);
  });
  return true;
};
