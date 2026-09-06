package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.art.inventario.aplicacion.TipoContratoPrestacionAplicacion;
import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.PrestacionPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

/**
 * PR4 (tasks 4.2-4.3, R10): validation rules of the matrix use case —
 * tipo/prestacion must exist, the pair must not be duplicated, and
 * porcentajeOverride must be null or >= 0; aplica/obligatoria default to true.
 */
@ExtendWith(MockitoExtension.class)
class TipoContratoPrestacionAplicacionTest {

	@Mock
	private TipoContratoPrestacionPersistencia persistencia;
	@Mock
	private TipoContratoPersistencia tipoContratoPersistencia;
	@Mock
	private PrestacionPersistencia prestacionPersistencia;
	@Mock
	private CambiosNotificador notificador;

	private TipoContratoPrestacionAplicacion aplicacion;

	@BeforeEach
	void setUp() {
		aplicacion = new TipoContratoPrestacionAplicacion(persistencia, tipoContratoPersistencia,
				prestacionPersistencia, notificador);
	}

	private TipoContratoPrestacion relacion(Long tipoContratoId, Long prestacionId, Boolean aplica,
			Boolean obligatoria, BigDecimal override) {
		TipoContratoPrestacion r = new TipoContratoPrestacion(tipoContratoId, prestacionId);
		r.setAplica(aplica);
		r.setObligatoria(obligatoria);
		r.setPorcentajeOverride(override);
		return r;
	}

	// ---- crear ----

	@Test
	void crearConParDuplicadoLanzaDatosInvalidos() {
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(3L)).thenReturn(new Prestacion());
		when(persistencia.existsByTipoContratoIdAndPrestacionId(1L, 3L)).thenReturn(true);

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(relacion(1L, 3L, null, null, null)));

		assertTrue(ex.getMessage().contains("Ya existe"),
				"El mensaje debe indicar la duplicación del par: " + ex.getMessage());
		verify(persistencia, never()).guardar(any());
		verify(notificador, never()).publicar(anyString());
	}

	@Test
	void crearConTipoInexistenteLanzaNoEncontrado() {
		when(tipoContratoPersistencia.obtener(999L))
				.thenThrow(new NoEncontradoExcepcion("Tipo de contrato no encontrado"));

		assertThrows(NoEncontradoExcepcion.class, () -> aplicacion.crear(relacion(999L, 3L, null, null, null)));

		verify(persistencia, never()).guardar(any());
	}

	@Test
	void crearConPrestacionInexistenteLanzaNoEncontrado() {
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(999L))
				.thenThrow(new NoEncontradoExcepcion("Prestación no encontrada"));

		assertThrows(NoEncontradoExcepcion.class, () -> aplicacion.crear(relacion(1L, 999L, null, null, null)));

		verify(persistencia, never()).guardar(any());
	}

	@Test
	void crearConOverrideNegativoLanzaDatosInvalidos() {
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(3L)).thenReturn(new Prestacion());

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.crear(relacion(1L, 3L, null, null, new BigDecimal("-0.5"))));

		assertTrue(ex.getMessage().contains("porcentaje"), ex.getMessage());
		verify(persistencia, never()).guardar(any());
	}

	@Test
	void crearOkAplicaDefaultsYPublica() {
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(3L)).thenReturn(new Prestacion());
		when(persistencia.existsByTipoContratoIdAndPrestacionId(1L, 3L)).thenReturn(false);
		when(persistencia.guardar(any())).thenAnswer(inv -> {
			TipoContratoPrestacion r = inv.getArgument(0);
			r.setId(7L);
			return r;
		});

		TipoContratoPrestacion creado = aplicacion.crear(relacion(1L, 3L, null, null, new BigDecimal("2.50")));

		assertEquals(7L, creado.getId());
		assertEquals(Boolean.TRUE, creado.getAplicaRaw(), "aplica debe valer true por defecto (D13)");
		assertEquals(Boolean.TRUE, creado.getObligatoriaRaw(), "obligatoria debe valer true por defecto (D13)");
		assertEquals(0, new BigDecimal("2.50").compareTo(creado.getPorcentajeOverride()));
		verify(persistencia).guardar(any());
		verify(notificador).publicar(CambiosNotificador.RECURSO_PRESTACIONES);
	}

	// ---- actualizar ----

	@Test
	void actualizarParIgualPermitido() {
		TipoContratoPrestacion actual = relacion(1L, 3L, true, true, null);
		actual.setId(5L);
		when(persistencia.obtener(5L)).thenReturn(actual);
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(3L)).thenReturn(new Prestacion());
		when(persistencia.guardar(any())).thenAnswer(inv -> inv.getArgument(0));

		TipoContratoPrestacion guardado = aplicacion.actualizar(5L,
				relacion(1L, 3L, false, false, new BigDecimal("4.00")));

		assertEquals(Boolean.FALSE, guardado.getAplicaRaw());
		assertEquals(Boolean.FALSE, guardado.getObligatoriaRaw());
		assertEquals(0, new BigDecimal("4.00").compareTo(guardado.getPorcentajeOverride()));
		verify(persistencia, never()).existsByTipoContratoIdAndPrestacionId(anyLong(), anyLong());
	}

	@Test
	void actualizarACambioDeParInexistentePermitido() {
		TipoContratoPrestacion actual = relacion(1L, 3L, true, true, null);
		actual.setId(5L);
		when(persistencia.obtener(5L)).thenReturn(actual);
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(4L)).thenReturn(new Prestacion());
		when(persistencia.existsByTipoContratoIdAndPrestacionId(1L, 4L)).thenReturn(false);
		when(persistencia.guardar(any())).thenAnswer(inv -> inv.getArgument(0));

		TipoContratoPrestacion guardado = aplicacion.actualizar(5L, relacion(1L, 4L, true, true, null));

		assertEquals(4L, guardado.getPrestacionId());
	}

	@Test
	void actualizarAOtroParYaExistenteLanzaDatosInvalidos() {
		TipoContratoPrestacion actual = relacion(1L, 3L, true, true, null);
		actual.setId(5L);
		when(persistencia.obtener(5L)).thenReturn(actual);
		when(tipoContratoPersistencia.obtener(1L)).thenReturn(new TipoContrato());
		when(prestacionPersistencia.obtener(4L)).thenReturn(new Prestacion());
		when(persistencia.existsByTipoContratoIdAndPrestacionId(1L, 4L)).thenReturn(true);

		assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.actualizar(5L, relacion(1L, 4L, true, true, null)));

		verify(persistencia, never()).guardar(any());
	}

	@Test
	void actualizarInexistenteLanzaNoEncontrado() {
		when(persistencia.obtener(999L)).thenThrow(new NoEncontradoExcepcion("Relación de matriz no encontrada"));

		assertThrows(NoEncontradoExcepcion.class,
				() -> aplicacion.actualizar(999L, relacion(1L, 3L, true, true, null)));

		verify(persistencia, never()).guardar(any());
	}

	// ---- eliminar / obtener / listar ----

	@Test
	void eliminarOkBorraYPublica() {
		when(persistencia.obtener(5L)).thenReturn(relacion(1L, 3L, true, true, null));

		aplicacion.eliminar(5L);

		verify(persistencia).eliminar(5L);
		verify(notificador).publicar(CambiosNotificador.RECURSO_PRESTACIONES);
	}

	@Test
	void eliminarInexistenteLanzaNoEncontrado() {
		when(persistencia.obtener(999L)).thenThrow(new NoEncontradoExcepcion("Relación de matriz no encontrada"));

		assertThrows(NoEncontradoExcepcion.class, () -> aplicacion.eliminar(999L));

		verify(persistencia, never()).eliminar(anyLong());
	}

	@Test
	void obtenerDelegaEnPersistencia() {
		TipoContratoPrestacion esperada = relacion(2L, 4L, true, false, null);
		esperada.setId(8L);
		when(persistencia.obtener(8L)).thenReturn(esperada);

		TipoContratoPrestacion resultado = aplicacion.obtener(8L);

		assertEquals(8L, resultado.getId());
		assertEquals(2L, resultado.getTipoContratoId());
		assertNull(resultado.getPorcentajeOverride());
	}

	@Test
	void listarDelegaEnPersistencia() {
		TipoContratoPrestacion fila = relacion(2L, 4L, true, true, null);
		fila.setId(8L);
		when(persistencia.listar()).thenReturn(List.of(fila));
		when(persistencia.listarPorTipoContrato(2L)).thenReturn(List.of(fila));

		assertEquals(1, aplicacion.listar().size());
		assertEquals(1, aplicacion.listarPorTipoContrato(2L).size());
	}
}