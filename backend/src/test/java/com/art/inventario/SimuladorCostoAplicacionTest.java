package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.art.inventario.aplicacion.CalculadoraPrestaciones;
import com.art.inventario.aplicacion.SimuladorCostoAplicacion;
import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto;
import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto.Linea;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto.Concepto;
import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.puerto.salida.ParametroLegalPersistencia;

/**
 * CC3 (tasks 2.1-2.2, R1/R5): the standalone cost simulator validates the
 * request (salario, conceptos, codigos whitelist, duplicados, rango) and
 * produces the six concept lines in the engine's frozen order using the
 * synthetic LABORAL context, with the requested percentages taking precedence
 * over the legal parameters. Runs against the REAL engine — proving the
 * synthetic-context wiring end to end.
 */
@ExtendWith(MockitoExtension.class)
class SimuladorCostoAplicacionTest {

	@Mock
	private ParametroLegalPersistencia persistencia;

	private SimuladorCostoAplicacion servicio;

	@BeforeEach
	void setUp() {
		servicio = new SimuladorCostoAplicacion(new CalculadoraPrestaciones(), persistencia);
	}

	private ParametroLegal parametros() {
		ParametroLegal p = new ParametroLegal();
		p.setAnio(2026);
		p.setSmlmv(new BigDecimal("1520000"));
		p.setPorcentajeSalud(new BigDecimal("8.5"));
		p.setPorcentajePension(new BigDecimal("12"));
		p.setPorcentajeArl(new BigDecimal("0.522"));
		p.setPorcentajeCaja(new BigDecimal("4"));
		p.setPorcentajeSena(new BigDecimal("2"));
		p.setPorcentajeIcbf(new BigDecimal("3"));
		return p;
	}

	private void conParametros() {
		when(persistencia.listar()).thenReturn(List.of(parametros()));
	}

	private void sinParametros() {
		when(persistencia.listar()).thenReturn(List.of());
	}

	private Concepto concepto(String codigo, String porcentaje) {
		Concepto c = new Concepto();
		c.setCodigo(codigo);
		c.setPorcentaje(new BigDecimal(porcentaje));
		return c;
	}

	private SolicitudSimulacionCosto solicitud(String salario, Concepto... conceptos) {
		SolicitudSimulacionCosto s = new SolicitudSimulacionCosto();
		s.setSalario(new BigDecimal(salario));
		s.setConceptos(List.of(conceptos));
		return s;
	}

	private SolicitudSimulacionCosto solicitudConSeisConceptos() {
		return solicitud("2000000",
				concepto("SALUD", "8.5"),
				concepto("PENSION", "12"),
				concepto("ARL", "0.522"),
				concepto("CAJA_COMPENSACION", "4"),
				concepto("ICBF", "3"),
				concepto("SENA", "2"));
	}

	private static void assertLinea(ResultadoSimulacionCosto r, int i, String codigo, String concepto,
			String porcentaje, String valor, String quienPaga) {
		Linea l = r.getConceptos().get(i);
		assertEquals(codigo, l.getCodigo());
		assertEquals(concepto, l.getConcepto());
		assertEquals(new BigDecimal(porcentaje), l.getPorcentaje());
		assertEquals(new BigDecimal(valor), l.getValorMensual());
		assertEquals(quienPaga, l.getQuienPaga());
	}

	// ---- cálculo feliz (R1) ----

	@Test
	void calculaLasSeisLineasEnOrdenDelMotor() {
		conParametros();

		ResultadoSimulacionCosto r = servicio.calcular(solicitudConSeisConceptos());

		assertEquals(new BigDecimal("2000000"), r.getSalario());
		assertEquals(6, r.getConceptos().size());
		assertLinea(r, 0, "SALUD", "Salud", "8.5", "170000.00", "EMPLEADOR");
		assertLinea(r, 1, "PENSION", "Pensión", "12", "240000.00", "EMPLEADOR");
		assertLinea(r, 2, "ARL", "ARL", "0.522", "10440.00", "EMPLEADOR");
		assertLinea(r, 3, "CAJA_COMPENSACION", "Caja de Compensación", "4", "80000.00", "EMPLEADOR");
		assertLinea(r, 4, "ICBF", "ICBF", "3", "60000.00", "EMPLEADOR");
		assertLinea(r, 5, "SENA", "SENA", "2", "40000.00", "EMPLEADOR");
		assertEquals(new BigDecimal("2600440.00"), r.getTotalEmpleador());
	}

	@Test
	void usaElPorcentajeDelSolicitanteEnLugarDelParametro() {
		conParametros();
		SolicitudSimulacionCosto s = solicitud("2000000",
				concepto("SALUD", "10"),
				concepto("PENSION", "12"),
				concepto("ARL", "0.522"),
				concepto("CAJA_COMPENSACION", "4"),
				concepto("ICBF", "3"),
				concepto("SENA", "2"));

		ResultadoSimulacionCosto r = servicio.calcular(s);

		assertLinea(r, 0, "SALUD", "Salud", "10", "200000.00", "EMPLEADOR");
		assertEquals(new BigDecimal("2630440.00"), r.getTotalEmpleador());
	}

	// ---- validación (R5) ----

	@Test
	void salarioNuloEsInvalido() {
		SolicitudSimulacionCosto s = new SolicitudSimulacionCosto();
		s.setConceptos(List.of(concepto("SALUD", "8.5")));

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class, () -> servicio.calcular(s));

		assertTrue(ex.getMessage().contains("El salario debe ser mayor que cero"), ex.getMessage());
	}

	@Test
	void salarioCeroEsInvalido() {
		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("0", concepto("SALUD", "8.5"))));

		assertTrue(ex.getMessage().contains("El salario debe ser mayor que cero"), ex.getMessage());
	}

	@Test
	void sinConceptosEsInvalido() {
		SolicitudSimulacionCosto sinLista = new SolicitudSimulacionCosto();
		sinLista.setSalario(new BigDecimal("2000000"));
		sinLista.setConceptos(null);

		DatosInvalidosExcepcion ex1 = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(sinLista));
		DatosInvalidosExcepcion ex2 = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("2000000")));

		assertTrue(ex1.getMessage().contains("Debe incluir al menos un concepto"), ex1.getMessage());
		assertTrue(ex2.getMessage().contains("Debe incluir al menos un concepto"), ex2.getMessage());
	}

	@Test
	void codigoNoPermitidoEsInvalido() {
		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("2000000", concepto("BONIFICACION", "8.5"))));

		assertTrue(ex.getMessage().contains("Código de concepto no permitido: BONIFICACION"), ex.getMessage());
	}

	@Test
	void codigoDuplicadoEsInvalido() {
		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("2000000",
						concepto("SALUD", "8.5"), concepto("SALUD", "10"))));

		assertTrue(ex.getMessage().contains("El código de concepto está duplicado: SALUD"), ex.getMessage());
	}

	@Test
	void porcentajeFueraDeRangoEsInvalido() {
		DatosInvalidosExcepcion ex0 = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("2000000", concepto("SALUD", "0"))));
		DatosInvalidosExcepcion ex101 = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitud("2000000", concepto("SALUD", "101"))));

		assertTrue(ex0.getMessage().contains("El porcentaje del concepto SALUD debe estar entre 0 y 100"),
				ex0.getMessage());
		assertTrue(ex101.getMessage().contains("El porcentaje del concepto SALUD debe estar entre 0 y 100"),
				ex101.getMessage());
	}

	@Test
	void sinParametrosLegalesEsInvalido() {
		sinParametros();

		DatosInvalidosExcepcion ex = assertThrows(DatosInvalidosExcepcion.class,
				() -> servicio.calcular(solicitudConSeisConceptos()));

		assertTrue(ex.getMessage().contains("No hay parámetros legales configurados para calcular prestaciones"),
				ex.getMessage());
	}
}