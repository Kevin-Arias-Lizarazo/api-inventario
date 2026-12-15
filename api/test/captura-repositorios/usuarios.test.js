// @ts-check
// S3 capture: usuarios and niveles_acceso. password_hash never leaves the capture seam (ACT R11.B.1)
// and the credential-only write (ultimo_acceso / rehash on login, N13) captures nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert } from './apoyo.js';
import { crearRepositorioUsuarios } from '../../src/modulos/usuarios/repositorio.js';

const nuevo = {
  username: 'ana', passwordHash: '$2b$12$hashfalso', nombre: 'Ana', nivel: 'USUARIO',
  activo: true, fechaCreacion: '2026-12-15', ultimoAcceso: null, fechaBloqueo: null, motivoBloqueo: null,
};

test('usuarios: insert and update are captured without password_hash; one transaction, one event', () => {
  const { sqlite, bd, transaccion, captura, eventos, cambios } = prepararCaptura();
  const repo = crearRepositorioUsuarios(bd, { captura });

  const [ana, luis] = transaccion(() => [
    repo.insertar(nuevo),
    repo.insertar({ ...nuevo, username: 'luis', nombre: 'Luis' }),
  ]);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'usuarios', clave: { id: ana.id }, valores: { username: 'ana', nombre: 'Ana' } });
  assert.equal('password_hash' in /** @type {Record<string, unknown>} */ (cambios()[0].fila), false);
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'usuarios', clave: { id: luis.id }, valores: { username: 'luis' } });

  transaccion(() => repo.actualizar({ ...ana, nombre: 'Ana María' }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'usuarios', clave: { id: ana.id }, valores: { nombre: 'Ana María' } });
  assert.equal('password_hash' in /** @type {Record<string, unknown>} */ (cambios()[2].fila), false);
});

test('N13: the credential-only write (login timestamp and rehash) captures nothing', () => {
  const { bd, transaccion, captura, eventos } = prepararCaptura();
  const repo = crearRepositorioUsuarios(bd, { captura });
  const usuario = transaccion(() => repo.insertar(nuevo));
  const antes = eventos.length;
  transaccion(() => {
    repo.actualizarCredenciales(usuario.id, { ultimoAcceso: '2026-12-15T10:00:00Z' });
    repo.actualizarCredenciales(usuario.id, { ultimoAcceso: '2026-12-15T10:05:00Z', passwordHash: '$2b$12$nuevo' });
  });
  assert.equal(eventos.length, antes);
  assert.equal(repo.porId(usuario.id)?.ultimoAcceso, '2026-12-15T10:05:00Z');
});

test('niveles_acceso: pinning the root user is captured as an upsert of that row', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioUsuarios(bd, { captura });
  const root = transaccion(() => repo.insertar({ ...nuevo, username: 'root', nivel: 'ROOT', nombre: 'Root' }));
  transaccion(() => repo.fijarUsuarioRaiz(root.id));
  const ultimo = cambios().at(-1);
  assert.ok(ultimo);
  afirmarUpsert(sqlite, ultimo, {
    tabla: 'niveles_acceso',
    clave: { id: 1 },
    valores: { codigo: 'ROOT', usuario_raiz_id: root.id },
  });
});
