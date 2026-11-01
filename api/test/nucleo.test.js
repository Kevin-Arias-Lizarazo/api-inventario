// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diff, jsonCanonico, redactar, REDACTADO } from '../src/nucleo/diff.js';
import { redondearMitadPar, pesosACentavos, aMilesimas } from '../src/nucleo/tipos.js';
import { consultaDesdeParams, paginarLista, tamanoSeguro } from '../src/nucleo/paginacion.js';
import { bytesUtf8, cumpleMinimo, validarLongitudMaxima } from '../src/nucleo/contrasenas.js';
import { ErrorDominio } from '../src/nucleo/errores.js';

test('jsonCanonico sorts keys recursively and drops undefined', () => {
  assert.equal(jsonCanonico({ b: 1, a: { d: 2, c: undefined, b: [3, { z: 1, y: 2 }] } }), '{"a":{"b":[3,{"y":2,"z":1}],"d":2},"b":1}');
});

test('diff reports replace/add/remove with JSON pointer paths', () => {
  const cambios = diff({ nombre: 'A', tel: '1', x: 1 }, { nombre: 'B', tel: '1', y: 2 });
  assert.deepEqual(cambios, [
    { op: 'replace', path: '/nombre', antes: 'A', despues: 'B' },
    { op: 'remove', path: '/x', antes: 1, despues: null },
    { op: 'add', path: '/y', antes: null, despues: 2 },
  ]);
  assert.deepEqual(diff({ a: 1 }, { a: 1 }), []);
});

test('redactar hides secrets but keeps nulls', () => {
  const r = /** @type {any} */ (redactar({ passwordHash: 'x', nombre: 'n', secretoRoot: null, nested: { accessToken: 't' } }));
  assert.equal(r.passwordHash, REDACTADO);
  assert.equal(r.nombre, 'n');
  assert.equal(r.secretoRoot, null);
  assert.equal(r.nested.accessToken, REDACTADO);
});

test('half-even rounding', () => {
  assert.equal(redondearMitadPar(2.5), 2);
  assert.equal(redondearMitadPar(3.5), 4);
  assert.equal(redondearMitadPar(2.500001), 3);
  assert.equal(pesosACentavos(1234.565), 123456);
  assert.equal(pesosACentavos(0.1 + 0.2), 30);
  assert.equal(aMilesimas(1.0005), 1000);
});

test('consultaDesdeParams matches Java ConsultaPaginada', () => {
  const c = consultaDesdeParams({ pagina: '-1', tamano: '500', q: 'x', orden: 'nombre', dir: 'desc', nombre: 'a' });
  assert.equal(c.pagina, 0);
  assert.equal(c.tamano, 100);
  assert.deepEqual(c.filtros, { nombre: 'a' });
  assert.equal(consultaDesdeParams({ tamano: 'abc' }).tamano, 50);
  assert.equal(tamanoSeguro(0, 30), 30);
});

test('paginarLista', () => {
  const p = paginarLista([1, 2, 3, 4, 5], 1, 2);
  assert.deepEqual(p, { contenido: [3, 4], pagina: 1, tamano: 2, total: 5, totalPaginas: 3 });
  assert.deepEqual(paginarLista([1], 5, 2).contenido, []);
});

test('password byte limits', () => {
  assert.equal(bytesUtf8('ñ'), 2);
  assert.equal(bytesUtf8('😀'), 4);
  assert.ok(cumpleMinimo('12345678', 8));
  assert.ok(!cumpleMinimo('1234567', 8));
  assert.throws(() => validarLongitudMaxima('ñ'.repeat(37)), ErrorDominio);
  assert.doesNotThrow(() => validarLongitudMaxima('a'.repeat(72)));
});
