// @ts-check
// S3 exclusions next to the composition seam, and the whole path end to end: a repository write
// goes through the transaction buffer, the capture port and into T1's SQLite queue as one chained
// event per local transaction (P12), with no password_hash anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as esquema from '../../src/plataforma/db/esquema/index.js';
import { migrar } from '../../src/plataforma/db/migrador.js';
import { crearRelojSistema } from '../../src/dependencias/reloj-sistema.js';
import { crearTransaccion } from '../../src/plataforma/db/transaccion.js';
import { crearCasosRespaldo } from '../../src/modulos/respaldo/casos-de-uso.js';
import { crearColaNube } from '../../src/modulos/sincronizacion-nube/cola.js';
import { HASH_GENESIS } from '../../src/modulos/sincronizacion-nube/dominio.js';
import { crearPuertoCapturaCola } from '../../src/modulos/sincronizacion-nube/puerto-captura.js';
import { crearResumenNode } from '../../src/dependencias/cripto-node.js';
import { crearRepositorioProveedores } from '../../src/modulos/proveedores/repositorio.js';
import { crearRepositorioUsuarios } from '../../src/modulos/usuarios/repositorio.js';
import { DIR_PRINCIPAL, prepararCaptura, afirmarUpsert, afirmarBorrar } from './apoyo.js';

const HEX64 = /^[0-9a-f]{64}$/;

test('N4: a restore runs through the capture seam and produces no capture event', async () => {
  const { transaccion, eventos } = prepararCaptura();
  const casos = crearCasosRespaldo({
    repo: /** @type {any} */ ({
      tamano: async () => 10,
      sha256: async () => 'a'.repeat(64),
      dejarPendiente: async () => {},
    }),
    ahoraLocal: () => '2026-12-15T10:00:00Z',
    transaccion,
    auditor: { registrar: () => {} },
  });
  await casos.restaurar('copia.db', {
    actor: { usuarioId: 1, username: 'admin', nivel: 'ADMIN', sesionId: 1 },
    origen: { ip: null, requestId: null, ruta: null },
  });
  assert.deepEqual(eventos, []);
});

test('capture port + queue: each local transaction becomes one chained event of the cambios table', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'captura-cola-'));
  try {
    const resumen = crearResumenNode();
    const cola = crearColaNube({
      ruta: path.join(dir, 'cola.db'),
      reloj: { ahoraIso: () => '2026-12-15T10:00:00.000Z' },
      encadenar: (eventoSinHash) => resumen.sha256(JSON.stringify(eventoSinHash)),
    });
    try {
      const sqlite = new Database(':memory:');
      migrar(sqlite, DIR_PRINCIPAL, crearRelojSistema('America/Bogota'));
      const bd = drizzle({ client: sqlite, schema: esquema });
      // The composition injects the queue adapter as the capture port of the transaction seam.
      const { transaccion, captura } = crearTransaccion({
        sqlite,
        publicar: () => {},
        captura: crearPuertoCapturaCola(cola),
      });
      const proveedores = crearRepositorioProveedores(bd, { tieneDocumentos: () => false }, { captura });
      const usuarios = crearRepositorioUsuarios(bd, { captura });

      const proveedor = transaccion(() => {
        const p = proveedores.insertar({ nombre: 'Ferretería', telefono: null, correo: null, direccion: null });
        usuarios.insertar({
          username: 'ana', passwordHash: '$2b$12$hashfalso', nombre: 'Ana', nivel: 'USUARIO',
          activo: true, fechaCreacion: '2026-12-15', ultimoAcceso: null, fechaBloqueo: null, motivoBloqueo: null,
        });
        return p;
      });
      transaccion(() => proveedores.eliminar(proveedor.id));

      const pendientes = cola.pendientes();
      assert.equal(pendientes.length, 2);
      assert.deepEqual(pendientes.map((e) => e.seq), [1, 2]);
      assert.equal(pendientes[0].hashPrevio, HASH_GENESIS);
      assert.equal(pendientes[1].hashPrevio, pendientes[0].hash);
      for (const evento of pendientes) assert.match(evento.hash, HEX64);

      assert.equal(pendientes[0].cambios.length, 2);
      afirmarUpsert(sqlite, pendientes[0].cambios[0], { tabla: 'proveedores', clave: { id: proveedor.id }, valores: { nombre: 'Ferretería' } });
      afirmarUpsert(sqlite, pendientes[0].cambios[1], { tabla: 'usuarios', clave: { id: 1 }, valores: { username: 'ana' } });
      afirmarBorrar(pendientes[1].cambios[0], { tabla: 'proveedores', clave: { id: proveedor.id } });
      assert.equal(JSON.stringify(pendientes).includes('password_hash'), false);
    } finally {
      cola.cerrar();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
