package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.puerto.entrada.PrestacionCasoDeUso;
import com.art.inventario.puerto.entrada.TipoContratoCasoDeUso;
import com.art.inventario.puerto.entrada.TipoContratoPrestacionCasoDeUso;
import com.art.inventario.puerto.salida.PrestacionPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

/**
 * PR4 (R10): real-DB round-trip of the matrix use case against the seeded
 * catalogs — create defaults aplica/obligatoria to true, PUT persists changes,
 * duplicate pairs are rejected, DELETE removes the row and GET stops listing it.
 */
@SpringBootTest
class MatrizCrudTest {

	private static final String PREFIJO = "MatrizCrud";

	@Autowired
	private TipoContratoPrestacionCasoDeUso servicio;

	@Autowired
	private TipoContratoPrestacionPersistencia persistenciaMatriz;

	@Autowired
	private TipoContratoCasoDeUso servicioTipos;

	@Autowired
	private PrestacionCasoDeUso servicioPrestaciones;

	@Autowired
	private TipoContratoPersistencia tipoPersistencia;

	@Autowired
	private PrestacionPersistencia prestacionPersistencia;

	@BeforeEach
	void limpiarResiduosDeEjecucionesAnteriores() {
		tipoPersistencia.listar().stream()
				.filter(t -> t.getNombre() != null && t.getNombre().startsWith(PREFIJO))
				.forEach(t -> {
					persistenciaMatriz.eliminarPorTipoContrato(t.getId());
					servicioTipos.eliminar(t.getId());
				});
		prestacionPersistencia.listar().stream()
				.filter(p -> p.getNombre() != null && p.getNombre().startsWith(PREFIJO))
				.forEach(p -> servicioPrestaciones.eliminar(p.getId()));
	}

	@Test
	void roundTripCrearActualizarListarYEliminar() {
		TipoContrato tipo = crearTipo();
		Prestacion prestacion = crearPrestacion();
		try {
			// POST: defaults aplica/obligatoria=true, override persiste (D13).
			TipoContratoPrestacion nueva = servicio.crear(datos(tipo.getId(), prestacion.getId(),
					null, null, new BigDecimal("2.50")));
			assertNotNull(nueva.getId(), "El POST debe devolver la fila con id");
			assertEquals(Boolean.TRUE, nueva.getAplicaRaw(), "aplica por defecto true");
			assertEquals(Boolean.TRUE, nueva.getObligatoriaRaw(), "obligatoria por defecto true");
			assertEquals(0, new BigDecimal("2.50").compareTo(nueva.getPorcentajeOverride()));

			// Visible vía GET (lista completa y filtro por tipo).
			assertTrue(servicio.listar().stream().anyMatch(r -> r.getId().equals(nueva.getId())),
					"La fila creada debe aparecer en GET /api/matriz-prestaciones");
			List<TipoContratoPrestacion> porTipo = servicio.listarPorTipoContrato(tipo.getId());
			assertTrue(porTipo.stream().anyMatch(r -> r.getId().equals(nueva.getId())),
					"La fila creada debe aparecer en el filtro por tipoContratoId");

			// PUT: aplica=false + obligatoria=false + override null persisten (R8/R10).
			TipoContratoPrestacion actualizada = servicio.actualizar(nueva.getId(),
					datos(tipo.getId(), prestacion.getId(), false, false, null));
			assertEquals(Boolean.FALSE, actualizada.getAplicaRaw());
			assertEquals(Boolean.FALSE, actualizada.getObligatoriaRaw());
			assertNull(actualizada.getPorcentajeOverride());
			assertTrue(servicio.listarPorTipoContrato(tipo.getId()).stream()
					.anyMatch(r -> r.getId().equals(nueva.getId())
							&& Boolean.FALSE.equals(r.getAplicaRaw())),
					"El PUT debe persistir el cambio de aplica");

			// Par duplicado rechazado (400 DatosInvalidos).
			assertThrows(DatosInvalidosExcepcion.class,
					() -> servicio.crear(datos(tipo.getId(), prestacion.getId(), true, true, null)));

			// DELETE: la fila desaparece y obtener da 404.
			servicio.eliminar(nueva.getId());
			assertTrue(servicio.listarPorTipoContrato(tipo.getId()).isEmpty(),
					"Tras el DELETE no deben quedar filas del tipo de prueba");
			assertThrows(NoEncontradoExcepcion.class, () -> servicio.obtener(nueva.getId()));
		} finally {
			limpiar(tipo.getId(), prestacion.getId());
		}
	}

	private TipoContrato crearTipo() {
		TipoContrato t = new TipoContrato();
		t.setNombre(PREFIJO + " Tipo");
		t.setDescripcion("Tipo temporal de prueba de la matriz");
		t.setActivo(true);
		t.setCodigo("MATRIZ_TIPO");
		t.setCategoria("LABORAL");
		return servicioTipos.crear(t);
	}

	private Prestacion crearPrestacion() {
		Prestacion p = new Prestacion();
		p.setNombre(PREFIJO + " Prestacion");
		p.setTipo(Prestacion.TIPO_LABORAL);
		p.setObligatoria(true);
		p.setActivo(true);
		p.setCodigo("MATRIZ_PREST");
		p.setCategoria(Prestacion.CAT_PRESTACION);
		p.setQuienPaga(Prestacion.PAGA_EMPLEADOR);
		return servicioPrestaciones.crear(p);
	}

	private TipoContratoPrestacion datos(Long tipoId, Long prestacionId, Boolean aplica, Boolean obligatoria,
			BigDecimal override) {
		TipoContratoPrestacion r = new TipoContratoPrestacion(tipoId, prestacionId);
		r.setAplica(aplica);
		r.setObligatoria(obligatoria);
		r.setPorcentajeOverride(override);
		return r;
	}

	private void limpiar(Long tipoId, Long prestacionId) {
		persistenciaMatriz.eliminarPorTipoContrato(tipoId);
		servicioTipos.eliminar(tipoId);
		servicioPrestaciones.eliminar(prestacionId);
	}
}