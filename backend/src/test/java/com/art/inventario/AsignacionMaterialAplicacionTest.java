package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.art.inventario.aplicacion.AsignacionMaterialAplicacion;
import com.art.inventario.dominio.AsignacionMaterial;
import com.art.inventario.dominio.Material;
import com.art.inventario.dominio.MovimientoMaterial;
import com.art.inventario.dominio.Proyecto;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.puerto.entrada.MaterialCasoDeUso;
import com.art.inventario.puerto.salida.AsignacionMaterialPersistencia;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.ProyectoPersistencia;

/**
 * TDD RED para AsignacionMaterialAplicacion (tarea 2.1). Verifica que toda
 * mutaci&oacute;n de stock se delega en MaterialCasoDeUso (regla MA-1: &uacute;nico
 * escritor), que el v&iacute;nculo movimientoId se persiste (AM-2), que
 * actualizar usa actualizarMovimiento/registrarMovimiento+eliminarMovimiento
 * (AM-4) y que eliminar restaura v&iacute;a eliminarMovimiento con
 * auto-reparaci&oacute;n si el movimiento falta (AM-3). Publica SOLO
 * asignaciones-materiales (AM-7).
 */
@ExtendWith(MockitoExtension.class)
class AsignacionMaterialAplicacionTest {

	@Mock
	private AsignacionMaterialPersistencia persistencia;
	@Mock
	private MaterialCasoDeUso materialCasoDeUso;
	@Mock
	private ProyectoPersistencia proyectoPersistencia;
	@Mock
	private CambiosNotificador notificador;

	private AsignacionMaterialAplicacion aplicacion;

	@BeforeEach
	void setUp() {
		aplicacion = new AsignacionMaterialAplicacion(persistencia, materialCasoDeUso, proyectoPersistencia,
				notificador);
	}

	@Test
	void crearDelegaEgresoConObservacionDeAsignacionYGuardaMovimientoId() {
		Material material = material(1L, 10);
		when(materialCasoDeUso.obtener(1L)).thenReturn(material);
		when(materialCasoDeUso.registrarMovimiento(eq(1L), any(MovimientoMaterial.class))).thenAnswer(inv -> {
			MovimientoMaterial m = inv.getArgument(1);
			m.setId(55L);
			return m;
		});
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> {
			AsignacionMaterial a = inv.getArgument(0);
			if (a.getId() == null) {
				a.setId(7L);
			}
			return a;
		});

		AsignacionMaterial creada = aplicacion.crear(asignacion(1L, 9L, 3));

		assertEquals(7L, creada.getId());
		assertEquals(55L, creada.getMovimientoId(), "El movimientoId del EGRESO debe persistirse");

		ArgumentCaptor<MovimientoMaterial> captor = ArgumentCaptor.forClass(MovimientoMaterial.class);
		verify(materialCasoDeUso).registrarMovimiento(eq(1L), captor.capture());
		MovimientoMaterial movimiento = captor.getValue();
		assertEquals("EGRESO", movimiento.getTipo());
		assertEquals(3, movimiento.getCantidad());
		assertEquals("Asignación #7", movimiento.getObservacion());

		verify(persistencia, times(2)).guardar(any(AsignacionMaterial.class));
		verify(notificador).publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
		verify(notificador, never()).publicar(CambiosNotificador.RECURSO_MATERIALES);
		verify(notificador, never()).publicar(CambiosNotificador.RECURSO_MOVIMIENTOS_MATERIALES);
	}

	@Test
	void crearRechazaCantidadNulaOCero() {
		when(materialCasoDeUso.obtener(1L)).thenReturn(material(1L, 10));

		AsignacionMaterial nula = asignacion(1L, 9L, null);
		AsignacionMaterial cero = asignacion(1L, 9L, 0);

		DatosInvalidosExcepcion ex1 = assertThrows(DatosInvalidosExcepcion.class, () -> aplicacion.crear(nula));
		assertEquals("La cantidad debe ser mayor a cero", ex1.getMessage());
		assertThrows(DatosInvalidosExcepcion.class, () -> aplicacion.crear(cero));
		verify(materialCasoDeUso, never()).registrarMovimiento(any(Long.class), any(MovimientoMaterial.class));
		verify(persistencia, never()).guardar(any(AsignacionMaterial.class));
	}

	@Test
	void crearRechazaStockInsuficienteSinPersistir() {
		when(materialCasoDeUso.obtener(1L)).thenReturn(material(1L, 2));

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(asignacion(1L, 9L, 5)));

		assertEquals("Stock insuficiente para realizar el egreso", ex.getMessage());
		verify(materialCasoDeUso, never()).registrarMovimiento(any(Long.class), any(MovimientoMaterial.class));
		verify(persistencia, never()).guardar(any(AsignacionMaterial.class));
	}

	@Test
	void crearRechazaProyectoAusente() {
		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(asignacion(1L, null, 3)));
		assertEquals("Debe seleccionar un proyecto", ex.getMessage());
		verify(materialCasoDeUso, never()).obtener(any(Long.class));
	}

	@Test
	void crearRechazaMaterialAusente() {
		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(asignacion(null, 9L, 3)));
		assertEquals("Debe seleccionar un material", ex.getMessage());
	}

	@Test
	void crearRechazaMaterialInexistente() {
		when(materialCasoDeUso.obtener(999L)).thenThrow(new NoEncontradoExcepcion("Material no encontrado"));

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(asignacion(999L, 9L, 3)));
		assertEquals("Material no encontrado", ex.getMessage());
	}

	@Test
	void actualizarMismoMaterialDelegaEnActualizarMovimiento() {
		AsignacionMaterial actual = actualConMovimiento(7L, 1L, 3, 55L);
		when(persistencia.obtener(7L)).thenReturn(actual);
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> inv.getArgument(0));
		when(materialCasoDeUso.obtener(1L)).thenReturn(material(1L, 7));

		AsignacionMaterial guardada = aplicacion.actualizar(7L, asignacion(1L, 9L, 5));

		assertEquals(5, guardada.getCantidad());
		assertEquals(55L, guardada.getMovimientoId());
		ArgumentCaptor<MovimientoMaterial> captor = ArgumentCaptor.forClass(MovimientoMaterial.class);
		verify(materialCasoDeUso).actualizarMovimiento(eq(55L), captor.capture());
		MovimientoMaterial movimiento = captor.getValue();
		assertEquals("EGRESO", movimiento.getTipo());
		assertEquals(5, movimiento.getCantidad());
		assertEquals("Asignación #7", movimiento.getObservacion());
		verify(materialCasoDeUso, never()).registrarMovimiento(any(Long.class), any(MovimientoMaterial.class));
		verify(notificador).publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
	}

	@Test
	void actualizarMismoMaterialSinMovimientoRegistraEgresoCompleto() {
		AsignacionMaterial actual = actualSinMovimiento(7L, 1L, 3);
		when(persistencia.obtener(7L)).thenReturn(actual);
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> inv.getArgument(0));
		when(materialCasoDeUso.obtener(1L)).thenReturn(material(1L, 7));
		when(materialCasoDeUso.registrarMovimiento(eq(1L), any(MovimientoMaterial.class))).thenAnswer(inv -> {
			MovimientoMaterial m = inv.getArgument(1);
			m.setId(55L);
			return m;
		});

		AsignacionMaterial guardada = aplicacion.actualizar(7L, asignacion(1L, 9L, 5));

		assertEquals(55L, guardada.getMovimientoId(), "Sin movimiento previo debe registrar un EGRESO completo");
		verify(materialCasoDeUso).registrarMovimiento(eq(1L), any(MovimientoMaterial.class));
	}

	@Test
	void actualizarMismoMaterialMovimientoPerdidoSeAutoRepara() {
		AsignacionMaterial actual = actualConMovimiento(7L, 1L, 3, 55L);
		when(persistencia.obtener(7L)).thenReturn(actual);
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> inv.getArgument(0));
		when(materialCasoDeUso.obtener(1L)).thenReturn(material(1L, 7));
		when(materialCasoDeUso.actualizarMovimiento(eq(55L), any(MovimientoMaterial.class)))
				.thenThrow(new NoEncontradoExcepcion("Movimiento no encontrado"));
		when(materialCasoDeUso.registrarMovimiento(eq(1L), any(MovimientoMaterial.class))).thenAnswer(inv -> {
			MovimientoMaterial m = inv.getArgument(1);
			m.setId(66L);
			return m;
		});

		AsignacionMaterial guardada = aplicacion.actualizar(7L, asignacion(1L, 9L, 5));

		assertEquals(66L, guardada.getMovimientoId(),
				"Si el movimiento fue borrado a mano, se registra un EGRESO completo (auto-reparación)");
		verify(materialCasoDeUso).registrarMovimiento(eq(1L), any(MovimientoMaterial.class));
	}

	@Test
	void actualizarSwapRegistraEgresoNuevoYRestauraElViejo() {
		AsignacionMaterial actual = actualConMovimiento(7L, 1L, 3, 55L);
		when(persistencia.obtener(7L)).thenReturn(actual);
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> inv.getArgument(0));
		when(materialCasoDeUso.obtener(2L)).thenReturn(material(2L, 10));
		when(materialCasoDeUso.registrarMovimiento(eq(2L), any(MovimientoMaterial.class))).thenAnswer(inv -> {
			MovimientoMaterial m = inv.getArgument(1);
			m.setId(66L);
			return m;
		});

		AsignacionMaterial guardada = aplicacion.actualizar(7L, asignacion(2L, 9L, 4));

		ArgumentCaptor<MovimientoMaterial> captor = ArgumentCaptor.forClass(MovimientoMaterial.class);
		verify(materialCasoDeUso).registrarMovimiento(eq(2L), captor.capture());
		assertEquals("Asignación #7", captor.getValue().getObservacion());
		verify(materialCasoDeUso).eliminarMovimiento(55L);
		assertEquals(66L, guardada.getMovimientoId());
	}

	@Test
	void actualizarSwapConMovimientoViejoPerdidoSoloRegistra() {
		AsignacionMaterial actual = actualConMovimiento(7L, 1L, 3, 55L);
		when(persistencia.obtener(7L)).thenReturn(actual);
		when(persistencia.guardar(any(AsignacionMaterial.class))).thenAnswer(inv -> inv.getArgument(0));
		when(materialCasoDeUso.obtener(2L)).thenReturn(material(2L, 10));
		doThrow(new NoEncontradoExcepcion("Movimiento no encontrado")).when(materialCasoDeUso).eliminarMovimiento(55L);
		when(materialCasoDeUso.registrarMovimiento(eq(2L), any(MovimientoMaterial.class))).thenAnswer(inv -> {
			MovimientoMaterial m = inv.getArgument(1);
			m.setId(66L);
			return m;
		});

		AsignacionMaterial guardada = aplicacion.actualizar(7L, asignacion(2L, 9L, 4));

		assertEquals(66L, guardada.getMovimientoId());
		verify(materialCasoDeUso).eliminarMovimiento(55L);
		verify(materialCasoDeUso).registrarMovimiento(eq(2L), any(MovimientoMaterial.class));
	}

	@Test
	void eliminarRestauraStockViaEliminarMovimientoUnaSolaVez() {
		when(persistencia.obtener(7L)).thenReturn(actualConMovimiento(7L, 1L, 3, 55L));

		aplicacion.eliminar(7L);

		verify(materialCasoDeUso).eliminarMovimiento(55L);
		verify(persistencia).eliminar(7L);
		verify(notificador).publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
		verify(materialCasoDeUso, never()).registrarMovimiento(any(Long.class), any(MovimientoMaterial.class));
	}

	@Test
	void eliminarSinMovimientoProcedeSinTocarStock() {
		when(persistencia.obtener(7L)).thenReturn(actualSinMovimiento(7L, 1L, 3));

		aplicacion.eliminar(7L);

		verify(materialCasoDeUso, never()).eliminarMovimiento(any(Long.class));
		verify(persistencia).eliminar(7L);
		verify(notificador).publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
	}

	@Test
	void eliminarConMovimientoPerdidoSeAutoReparaSinDobleRestauracion() {
		when(persistencia.obtener(7L)).thenReturn(actualConMovimiento(7L, 1L, 3, 55L));
		doThrow(new NoEncontradoExcepcion("Movimiento no encontrado")).when(materialCasoDeUso).eliminarMovimiento(55L);

		aplicacion.eliminar(7L);

		verify(materialCasoDeUso).eliminarMovimiento(55L);
		verify(persistencia).eliminar(7L);
		verify(notificador).publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
	}

	private static Material material(Long id, Integer stock) {
		Material m = new Material();
		m.setId(id);
		m.setNombre("Material " + id);
		m.setStock(stock);
		return m;
	}

	private static AsignacionMaterial asignacion(Long materialId, Long proyectoId, Integer cantidad) {
		AsignacionMaterial a = new AsignacionMaterial();
		Material m = new Material();
		m.setId(materialId);
		a.setMaterial(materialId == null ? null : m);
		Proyecto p = new Proyecto();
		p.setId(proyectoId);
		a.setProyecto(proyectoId == null ? null : p);
		a.setCantidad(cantidad);
		a.setFecha("2026-09-06");
		return a;
	}

	private static AsignacionMaterial actualConMovimiento(Long id, Long materialId, Integer cantidad, Long movimientoId) {
		AsignacionMaterial a = new AsignacionMaterial();
		a.setId(id);
		Material m = new Material();
		m.setId(materialId);
		a.setMaterial(m);
		a.setCantidad(cantidad);
		a.setMovimientoId(movimientoId);
		return a;
	}

	private static AsignacionMaterial actualSinMovimiento(Long id, Long materialId, Integer cantidad) {
		AsignacionMaterial a = actualConMovimiento(id, materialId, cantidad, null);
		return a;
	}
}