// @ts-check
// S3 capture: proveedores, proyectos, empleados, minutas and the benefit catalogs (S3): every
// write a repository performs is captured as one change of the current transaction.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCaptura, afirmarUpsert, afirmarBorrar } from './apoyo.js';
import { crearRepositorioProveedores } from '../../src/modulos/proveedores/repositorio.js';
import { crearRepositorioProyectos } from '../../src/modulos/proyectos/repositorio.js';
import { crearRepositorioEmpleados } from '../../src/modulos/empleados/repositorio.js';
import { crearRepositorioMinutas } from '../../src/modulos/minutas/repositorio.js';
import { crearRepositorioCatalogos } from '../../src/modulos/catalogos-prestaciones/repositorio.js';

const CATALOGO = { existeTabla: () => true, existeColumna: () => true };

test('proveedores: insert, update and delete are captured; two writes of one transaction make one event', () => {
  const { sqlite, bd, transaccion, captura, eventos, cambios } = prepararCaptura();
  const repo = crearRepositorioProveedores(bd, { tieneDocumentos: () => false }, { captura });

  const [uno, dos] = transaccion(() => [
    repo.insertar({ nombre: 'Ferretería', telefono: '555', correo: null, direccion: null }),
    repo.insertar({ nombre: 'Cementos', telefono: null, correo: null, direccion: null }),
  ]);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].length, 2);
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'proveedores', clave: { id: uno.id }, valores: { nombre: 'Ferretería', telefono: '555' } });
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'proveedores', clave: { id: dos.id }, valores: { nombre: 'Cementos' } });

  transaccion(() => repo.actualizar(uno.id, { nombre: 'Ferretería Norte', telefono: '556', correo: null, direccion: null }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'proveedores', clave: { id: uno.id }, valores: { nombre: 'Ferretería Norte' } });

  transaccion(() => repo.eliminar(dos.id));
  afirmarBorrar(cambios()[3], { tabla: 'proveedores', clave: { id: dos.id } });
});

test('proyectos: insert, update and delete are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioProyectos(bd, { captura });
  const datos = { codigo: 'P1', nombre: 'Torre', cliente: null, ubicacion: null, descripcion: null, fechaInicio: null, fechaFin: null, estado: 'ACTIVO' };
  const p = transaccion(() => repo.insertar(datos));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'proyectos', clave: { id: p.id }, valores: { codigo: 'P1', nombre: 'Torre' } });
  transaccion(() => repo.actualizar(p.id, { ...datos, nombre: 'Torre Norte' }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'proyectos', clave: { id: p.id }, valores: { nombre: 'Torre Norte' } });
  transaccion(() => repo.eliminar(p.id));
  afirmarBorrar(cambios()[2], { tabla: 'proyectos', clave: { id: p.id } });
});

test('empleados: insert, update and delete are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioEmpleados(bd, CATALOGO, { captura });
  const datos = {
    codigo: 'E1', nombre: 'Ana', documento: null, cargo: null, telefono: null,
    correo: null, direccion: null, fechaIngreso: null, hojaVida: null, fotoUrl: null,
  };
  const e = transaccion(() => repo.insertar(datos));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'empleados', clave: { id: e.id }, valores: { codigo: 'E1', nombre: 'Ana' } });
  transaccion(() => repo.actualizar(e.id, { ...datos, cargo: 'Oficial' }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'empleados', clave: { id: e.id }, valores: { cargo: 'Oficial' } });
  transaccion(() => repo.eliminar(e.id));
  afirmarBorrar(cambios()[2], { tabla: 'empleados', clave: { id: e.id } });
});

test('minutas: insert, update and void are captured', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioMinutas(bd, { captura });
  const m = transaccion(() => repo.insertar({ hora: '08:00', fecha: '2026-12-15', empleadoId: 1, proyectoId: null }));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'minutas', clave: { id: m.id }, valores: { hora: '08:00', fecha: '2026-12-15' } });
  transaccion(() => repo.actualizar(m.id, { hora: '09:00', fecha: '2026-12-15', empleadoId: 1, proyectoId: null }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'minutas', clave: { id: m.id }, valores: { hora: '09:00' } });
  transaccion(() => repo.anular(m.id, { en: '2026-12-15T10:00:00Z', por: 'admin', motivo: 'error' }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'minutas', clave: { id: m.id }, valores: { anulado_en: '2026-12-15T10:00:00Z', motivo_anulacion: 'error' } });
});

test('catalogos de prestaciones: every catalog writes an upsert or a delete of its own table', () => {
  const { sqlite, bd, transaccion, captura, cambios } = prepararCaptura();
  const repo = crearRepositorioCatalogos(bd, { captura });

  const tipo = transaccion(() => repo.tipos.insertar({ nombre: 'Tipo de prueba', descripcion: null, activo: true, codigo: 'TP', categoria: null }));
  afirmarUpsert(sqlite, cambios()[0], { tabla: 'tipos_contrato', clave: { id: tipo.id }, valores: { nombre: 'Tipo de prueba', codigo: 'TP' } });
  transaccion(() => repo.tipos.actualizar(tipo.id, { nombre: 'Tipo de prueba', descripcion: null, activo: false, codigo: 'TP', categoria: null }));
  afirmarUpsert(sqlite, cambios()[1], { tabla: 'tipos_contrato', clave: { id: tipo.id }, valores: { activo: false } });

  const prestacion = transaccion(() => repo.prestaciones.insertar({
    nombre: 'Prestación de prueba', tipo: 'PRESTACION', obligatoria: true, activo: true, codigo: 'PP',
    categoria: null, quienPaga: 'EMPLEADOR', porcentaje: 8.33, valorBase: 1000,
  }));
  afirmarUpsert(sqlite, cambios()[2], { tabla: 'prestaciones', clave: { id: prestacion.id }, valores: { nombre: 'Prestación de prueba', valor_base_centavos: 1000 } });
  transaccion(() => repo.prestaciones.actualizar(prestacion.id, {
    nombre: 'Prestación de prueba', tipo: 'PRESTACION', obligatoria: true, activo: true, codigo: 'PP',
    categoria: null, quienPaga: 'EMPLEADOR', porcentaje: 8.34, valorBase: 1000,
  }));
  afirmarUpsert(sqlite, cambios()[3], { tabla: 'prestaciones', clave: { id: prestacion.id }, valores: { porcentaje: 8.34 } });

  const matriz = transaccion(() => repo.matriz.insertar({
    tipoContratoId: tipo.id, prestacionId: prestacion.id, aplica: true, obligatoria: true, porcentajeOverride: null,
  }));
  afirmarUpsert(sqlite, cambios()[4], { tabla: 'tipo_contrato_prestacion', clave: { id: matriz.id }, valores: { tipo_contrato_id: tipo.id, prestacion_id: prestacion.id } });
  transaccion(() => repo.matriz.actualizar(matriz.id, {
    tipoContratoId: tipo.id, prestacionId: prestacion.id, aplica: false, obligatoria: true, porcentajeOverride: null,
  }));
  afirmarUpsert(sqlite, cambios()[5], { tabla: 'tipo_contrato_prestacion', clave: { id: matriz.id }, valores: { aplica: false } });
  transaccion(() => repo.matriz.eliminar(matriz.id));
  afirmarBorrar(cambios()[6], { tabla: 'tipo_contrato_prestacion', clave: { id: matriz.id } });

  const parametro = transaccion(() => repo.parametros.insertar({
    anio: 2031, smlmv: 1000, auxilioTransporte: 100, porcentajeSalud: 4, porcentajePension: 4,
    porcentajeArl: 0.5, porcentajeCaja: 4, porcentajeSena: 0.5, porcentajeIcbf: 3,
    umbralAuxilioTransporteSmmlv: 2, exencionParafiscalesTrabajadores: false,
  }));
  afirmarUpsert(sqlite, cambios()[7], { tabla: 'parametros_legales', clave: { id: parametro.id }, valores: { anio: 2031, smlmv_centavos: 1000 } });
  transaccion(() => repo.parametros.actualizar(parametro.id, {
    anio: 2031, smlmv: 1100, auxilioTransporte: 100, porcentajeSalud: 4, porcentajePension: 4,
    porcentajeArl: 0.5, porcentajeCaja: 4, porcentajeSena: 0.5, porcentajeIcbf: 3,
    umbralAuxilioTransporteSmmlv: 2, exencionParafiscalesTrabajadores: false,
  }));
  afirmarUpsert(sqlite, cambios()[8], { tabla: 'parametros_legales', clave: { id: parametro.id }, valores: { smlmv_centavos: 1100 } });
  transaccion(() => repo.parametros.eliminar(parametro.id));
  afirmarBorrar(cambios()[9], { tabla: 'parametros_legales', clave: { id: parametro.id } });

  transaccion(() => repo.prestaciones.eliminar(prestacion.id));
  afirmarBorrar(cambios()[10], { tabla: 'prestaciones', clave: { id: prestacion.id } });
  transaccion(() => repo.tipos.eliminar(tipo.id));
  afirmarBorrar(cambios()[11], { tabla: 'tipos_contrato', clave: { id: tipo.id } });
});
