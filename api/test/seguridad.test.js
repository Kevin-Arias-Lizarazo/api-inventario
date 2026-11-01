// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearAleatorioNode, crearResumenNode } from '../src/dependencias/cripto-node.js';
import { crearCsrf } from '../src/plataforma/seguridad/csrf.js';
import { crearUrlsFirmadas } from '../src/plataforma/archivos/urls-firmadas.js';
import { detectarTipo } from '../src/plataforma/archivos/subidas.js';

const resumen = crearResumenNode();
const aleatorio = crearAleatorioNode();
const SECRETO = 'x'.repeat(40);

/** @param {number} ms */
const relojEn = (ms) => ({
  ahora: () => new Date(ms),
  ahoraIso: () => new Date(ms).toISOString(),
  ahoraLocalIso: () => new Date(ms).toISOString(),
  hoyLocal: () => new Date(ms).toISOString().slice(0, 10),
});

test('CSRF double submit: header must equal cookie and carry a valid signature', () => {
  const csrf = crearCsrf({ secreto: SECRETO, resumen, aleatorio });
  const t = csrf.emitir();
  assert.ok(csrf.valido(t, t));
  assert.ok(!csrf.valido(t, undefined));
  assert.ok(!csrf.valido(undefined, t));
  assert.ok(!csrf.valido(t, csrf.emitir()));
  const falso = `${t.split('.')[0]}.firmaFalsa`;
  assert.ok(!csrf.valido(falso, falso));
  const otro = crearCsrf({ secreto: 'y'.repeat(40), resumen, aleatorio });
  assert.ok(!otro.valido(t, t));
});

test('signed file URLs expire after 10 minutes and are bound to the file name', () => {
  const t0 = Date.parse('2026-11-01T00:00:00Z');
  const urls = crearUrlsFirmadas({ secreto: SECRETO, resumen, reloj: relojEn(t0) });
  const firmada = /** @type {string} */ (urls.firmar('/archivos/abc.jpg'));
  const u = new URL(firmada, 'http://x');
  const exp = u.searchParams.get('exp') ?? undefined;
  const sig = u.searchParams.get('sig') ?? undefined;
  assert.ok(urls.valida('abc.jpg', exp, sig));
  assert.ok(!urls.valida('otro.jpg', exp, sig));
  const despues = crearUrlsFirmadas({ secreto: SECRETO, resumen, reloj: relojEn(t0 + 11 * 60 * 1000) });
  assert.ok(!despues.valida('abc.jpg', exp, sig));
  assert.equal(urls.normalizar(firmada), '/archivos/abc.jpg');
  assert.equal(urls.firmar(null), null);
  assert.equal(urls.firmar('https://externo/x.png'), 'https://externo/x.png');
});

test('upload whitelist by magic bytes', () => {
  assert.equal(detectarTipo(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(detectarTipo(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(detectarTipo(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(detectarTipo(Buffer.from('%PDF-1.7', 'latin1')), 'pdf');
  assert.equal(detectarTipo(Buffer.from('<svg xmlns=', 'latin1')), null);
  assert.equal(detectarTipo(Buffer.from('<html>', 'latin1')), null);
});
