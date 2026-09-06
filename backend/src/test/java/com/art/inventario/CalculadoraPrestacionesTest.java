package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.art.inventario.aplicacion.CalculadoraPrestaciones;
import com.art.inventario.dominio.Contrato;
import com.art.inventario.dominio.ContratoPrestacionCalculada;
import com.art.inventario.dominio.ContextoCalculo;
import com.art.inventario.dominio.LineaMatriz;
import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;

/**
 * PR3 — the calculator is driven by catalogs (matrix + prestaciones +
 * parametros_legales) instead of hardcoded constants. The tests inject a
 * {@link ContextoCalculo} whose seeded-equivalent values equal the seed
 * (R7: byte-identical recalc). Assertions are the SAME literal values as the
 * pre-PR3 constants calculator (83300, 41700, 90000, 85000, 5220, 2610; line
 * sets 12/1/2/0).
 */
class CalculadoraPrestacionesTest {

	private CalculadoraPrestaciones calculadora;
	private ParametroLegal params;

	@BeforeEach
	void setUp() {
		calculadora = new CalculadoraPrestaciones();
		params = new ParametroLegal();
		params.setAnio(2026);
		params.setSmlmv(new BigDecimal("1520000"));
		params.setAuxilioTransporte(new BigDecimal("200000"));
		params.setPorcentajeSalud(new BigDecimal("8.5"));
		params.setPorcentajePension(new BigDecimal("12"));
		params.setPorcentajeArl(new BigDecimal("0.522"));
		params.setPorcentajeCaja(new BigDecimal("4"));
		params.setPorcentajeSena(new BigDecimal("2"));
		params.setPorcentajeIcbf(new BigDecimal("3"));
	}

	private TipoContrato tipo(String nombre) {
		TipoContrato t = new TipoContrato();
		t.setNombre(nombre);
		return t;
	}

	private TipoContrato tipo(String nombre, String categoria) {
		TipoContrato t = new TipoContrato();
		t.setNombre(nombre);
		t.setCategoria(categoria);
		return t;
	}

	// ---- Fixtures: seed-equivalent matrix lines (R7) ----

	private LineaMatriz linea(String nombre, String codigo, String tipo, String quienPaga,
			BigDecimal porcentaje, BigDecimal valorBase) {
		LineaMatriz l = new LineaMatriz();
		l.setNombre(nombre);
		l.setCodigo(codigo);
		l.setTipo(tipo);
		l.setQuienPaga(quienPaga);
		l.setPorcentaje(porcentaje);
		l.setValorBase(valorBase);
		l.setAplica(Boolean.TRUE);
		l.setObligatoria(Boolean.TRUE);
		return l;
	}

	private ContextoCalculo laboral() {
		List<LineaMatriz> lineas = new ArrayList<>();
		lineas.add(linea("Salud", "SALUD", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("Pensión", "PENSION", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("ARL", "ARL", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("Caja de Compensación", "CAJA_COMPENSACION", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("SENA", "SENA", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("ICBF", "ICBF", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("Dotación", "DOTACION", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, new BigDecimal("90000")));
		lineas.add(linea("Auxilio de Transporte", "AUXILIO_TRANSPORTE", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null));
		lineas.add(linea("Prima de Servicios", "PRIMA_SERVICIOS", Prestacion.TIPO_LABORAL, "EMPLEADOR",
				new BigDecimal("8.33"), null));
		lineas.add(linea("Cesantías", "CESANTIAS", Prestacion.TIPO_LABORAL, "EMPLEADOR", new BigDecimal("8.33"), null));
		lineas.add(linea("Intereses sobre Cesantías", "INTERESES_CESANTIAS", Prestacion.TIPO_LABORAL, "EMPLEADOR",
				new BigDecimal("1"), null));
		lineas.add(linea("Vacaciones", "VACACIONES", Prestacion.TIPO_LABORAL, "EMPLEADOR", new BigDecimal("4.17"), null));
		// Matrix rows that exist in the seed but should produce nothing: none for
		// laboral; aplica=false rows (e.g. a disabled line) are exercised below.
		return new ContextoCalculo(tipo("LABORAL_FIJO", "LABORAL"), lineas, params);
	}

	private ContextoCalculo aprendizaje() {
		List<LineaMatriz> lineas = new ArrayList<>();
		lineas.add(linea("Salud (Aprendizaje)", "SALUD_APRENDIZAJE", Prestacion.TIPO_APRENDIZAJE, "EMPLEADOR", null, null));
		lineas.add(linea("ARL (Aprendizaje)", "ARL_APRENDIZAJE", Prestacion.TIPO_APRENDIZAJE, "EMPLEADOR", null, null));
		return new ContextoCalculo(tipo("APRENDIZAJE", "APRENDIZAJE"), lineas, params);
	}

	private ContextoCalculo prestacionServicios() {
		List<LineaMatriz> lineas = new ArrayList<>();
		lineas.add(linea("Salud (P.S.)", "SALUD_PS", Prestacion.TIPO_PRESTACION_SERVICIOS, "EMPLEADOR", null, null));
		lineas.add(linea("Pensión (P.S.)", "PENSION_PS", Prestacion.TIPO_PRESTACION_SERVICIOS, "EMPLEADOR", null, null));
		lineas.add(linea("ARL (P.S.)", "ARL_PS", Prestacion.TIPO_PRESTACION_SERVICIOS, "EMPLEADOR", null, null));
		return new ContextoCalculo(tipo("PRESTACION_SERVICIOS", "PRESTACION_SERVICIOS"), lineas, params);
	}

	private ContextoCalculo contexto(TipoContrato t, List<LineaMatriz> lineas) {
		return new ContextoCalculo(t, lineas, params);
	}

	private ContratoPrestacionCalculada linea(List<ContratoPrestacionCalculada> lineas, String concepto) {
		return lineas.stream().filter(l -> l.getConcepto().equals(concepto)).findFirst().orElseThrow();
	}

	private Predicate<ContratoPrestacionCalculada> tieneConcepto(String concepto) {
		return l -> l.getConcepto().equals(concepto);
	}

	@Test
	void laboralGeneraConjuntoCompleto() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(laboral(),
				new BigDecimal("1000000"), null);

		assertTrue(lineas.stream().anyMatch(tieneConcepto("Prima de Servicios")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Cesantías")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Intereses sobre Cesantías")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Vacaciones")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Dotación")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Auxilio de Transporte")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Salud")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Pensión")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("ARL")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Caja de Compensación")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("ICBF")));
		assertTrue(lineas.stream().anyMatch(tieneConcepto("SENA")));
		assertEquals(12, lineas.size());
	}

	@Test
	void laboralValoresPorcentuales() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(laboral(),
				new BigDecimal("1000000"), null);

		ContratoPrestacionCalculada salud = linea(lineas, "Salud");
		assertEquals("LABORAL", salud.getTipo());
		assertEquals(CalculadoraPrestaciones.QUIEN_PAGA_EMPLEADOR, salud.getQuienPaga());
		assertEquals(new BigDecimal("1000000.00"), salud.getBase());
		assertEquals(new BigDecimal("8.5"), salud.getPorcentaje());
		assertEquals(new BigDecimal("85000.00"), salud.getValorMensual());
		assertEquals(new BigDecimal("1020000.00"), salud.getValorAnual());

		ContratoPrestacionCalculada pension = linea(lineas, "Pensión");
		assertEquals(new BigDecimal("12"), pension.getPorcentaje());
		assertEquals(new BigDecimal("120000.00"), pension.getValorMensual());

		ContratoPrestacionCalculada arl = linea(lineas, "ARL");
		assertEquals(new BigDecimal("0.522"), arl.getPorcentaje());
		assertEquals(new BigDecimal("5220.00"), arl.getValorMensual());

		ContratoPrestacionCalculada prima = linea(lineas, "Prima de Servicios");
		assertEquals(new BigDecimal("83300.00"), prima.getValorMensual());

		ContratoPrestacionCalculada cesantias = linea(lineas, "Cesantías");
		assertEquals(new BigDecimal("83300.00"), cesantias.getValorMensual());

		ContratoPrestacionCalculada intereses = linea(lineas, "Intereses sobre Cesantías");
		assertEquals(new BigDecimal("10000.00"), intereses.getValorMensual());

		ContratoPrestacionCalculada vacaciones = linea(lineas, "Vacaciones");
		assertEquals(new BigDecimal("41700.00"), vacaciones.getValorMensual());
	}

	@Test
	void laboralValoresFijos() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(laboral(),
				new BigDecimal("1000000"), null);

		ContratoPrestacionCalculada dotacion = linea(lineas, "Dotación");
		assertNull(dotacion.getPorcentaje());
		assertEquals(new BigDecimal("90000.00"), dotacion.getValorMensual());
		assertEquals(new BigDecimal("1080000.00"), dotacion.getValorAnual());

		ContratoPrestacionCalculada auxilio = linea(lineas, "Auxilio de Transporte");
		assertEquals(new BigDecimal("200000.00"), auxilio.getValorMensual());
	}

	@Test
	void prestacionServiciosNoGeneraLineasCalculadas() {
		// OPS generates zero calculated lines — seguridad social is the
		// contractor's own responsibility, outside the employer's calculation.
		// (R9: short-circuit preserved in PR3.)
		assertTrue(calculadora.aplicaCalculo(tipo("PRESTACION_SERVICIOS")));

		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(prestacionServicios(),
				new BigDecimal("2000000"), null);

		assertTrue(lineas.isEmpty(),
				"PRESTACION_SERVICIOS must produce zero calculated lines");
	}

	@Test
	void prestacionServiciosAplicaCalculoTrue() {
		assertTrue(calculadora.aplicaCalculo(tipo("PRESTACION_SERVICIOS")),
				"aplicaCalculo must remain true so recalculation completes without error");
	}

	@Test
	void aprendizajeFaseLectivaSoloSalud() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(aprendizaje(),
				new BigDecimal("500000"), Contrato.FASE_LECTIVA);

		assertEquals(1, lineas.size());
		ContratoPrestacionCalculada salud = lineas.get(0);
		assertEquals("Salud (Aprendizaje)", salud.getConcepto());
		assertEquals(CalculadoraPrestaciones.QUIEN_PAGA_EMPLEADOR, salud.getQuienPaga());
		// Base = auxilio de sostenimiento (la remuneración mensual del aprendiz)
		assertEquals(new BigDecimal("500000.00"), salud.getBase());
		assertEquals(new BigDecimal("42500.00"), salud.getValorMensual());
		assertTrue(lineas.stream().noneMatch(tieneConcepto("ARL (Aprendizaje)")));
	}

	@Test
	void aprendizajeFasePracticaIncluyeArl() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(aprendizaje(),
				new BigDecimal("500000"), Contrato.FASE_PRACTICA);

		assertEquals(2, lineas.size());
		ContratoPrestacionCalculada arl = linea(lineas, "ARL (Aprendizaje)");
		assertEquals(CalculadoraPrestaciones.QUIEN_PAGA_EMPLEADOR, arl.getQuienPaga());
		assertEquals(new BigDecimal("500000.00"), arl.getBase());
		assertEquals(new BigDecimal("2610.00"), arl.getValorMensual());
	}

	@Test
	void practicasLaboralesSigueReglaAprendizaje() {
		// PRACTICAS_LABORALES resolves as APRENDIZAJE via the name fallback;
		// inject the APRENDIZAJE matrix context.
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(
				new ContextoCalculo(tipo("PRACTICAS_LABORALES"), aprendizaje().getLineas(), params),
				new BigDecimal("500000"), Contrato.FASE_PRACTICA);
		assertEquals(2, lineas.size());
	}

	@Test
	void categoriaColumnaGanaSobreNombreNoLegacy() {
		// R3: a tipo whose name is not in the legacy switch but whose categoria is
		// set must resolve from the DB column, not the name. The line set is driven
		// by the injected matrix.
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(
				new ContextoCalculo(tipo("NUEVO_TIPO_CATALOGO", "LABORAL"), laboral().getLineas(), params),
				new BigDecimal("1000000"), null);
		assertEquals(12, lineas.size(), "categoria=LABORAL debe producir el set laboral completo");
		assertTrue(lineas.stream().anyMatch(tieneConcepto("Prima de Servicios")));

		List<ContratoPrestacionCalculada> aprend = calculadora.calcular(
				new ContextoCalculo(tipo("NUEVO_TIPO_CATALOGO", "APRENDIZAJE"), aprendizaje().getLineas(), params),
				new BigDecimal("500000"), Contrato.FASE_PRACTICA);
		assertEquals(2, aprend.size(), "categoria=APRENDIZAJE debe producir salud + ARL en fase práctica");
		assertEquals("Salud (Aprendizaje)", aprend.get(0).getConcepto());
	}

	@Test
	void categoriaNulaCaeAlNombreLegacyYRenombrado() {
		// R3 fallback: legacy names (pre-codigo rows) AND the renamed ROADMAP names
		// keep categorizing identically when categoria is null/blank.
		ContextoCalculo laboralFijo = new ContextoCalculo(tipo("LABORAL_FIJO"), laboral().getLineas(), params);
		ContextoCalculo terminoFijo = new ContextoCalculo(tipo("TERMINO_FIJO"), laboral().getLineas(), params);
		ContextoCalculo practicas = new ContextoCalculo(tipo("PRACTICAS_LABORALES"), aprendizaje().getLineas(), params);
		assertEquals(12, calculadora.calcular(laboralFijo, new BigDecimal("1000000"), null).size());
		assertEquals(12, calculadora.calcular(terminoFijo, new BigDecimal("1000000"), null).size());
		assertTrue(calculadora.aplicaCalculo(tipo("PRACTICAS_LABORALES")));
		assertEquals(2, calculadora.calcular(practicas,
				new BigDecimal("500000"), Contrato.FASE_PRACTICA).size());
	}

	@Test
	void aplicarFalseDescartaLaLinea() {
		// R6/R8: a matrix row with aplica=false must drop its line on recalc.
		List<LineaMatriz> lineas = laboral().getLineas();
		LineaMatriz salud = lineas.stream().filter(l -> "SALUD".equals(l.getCodigo())).findFirst().orElseThrow();
		salud.setAplica(Boolean.FALSE);
		List<ContratoPrestacionCalculada> resultado = calculadora.calcular(
				new ContextoCalculo(tipo("LABORAL_FIJO", "LABORAL"), lineas, params),
				new BigDecimal("1000000"), null);
		assertEquals(11, resultado.size(), "La linea SALUD con aplica=false debe descartarse");
		assertTrue(resultado.stream().noneMatch(tieneConcepto("Salud")));
	}

	@Test
	void overrideGanaSobreParamYPorcentaje() {
		// R6: matrix porcentajeOverride takes precedence over param-bound and
		// prestacion percentages.
		List<LineaMatriz> lineas = laboral().getLineas();
		lineas.stream().filter(l -> "SALUD".equals(l.getCodigo())).findFirst()
				.orElseThrow().setPorcentajeOverride(new BigDecimal("10"));
		lineas.stream().filter(l -> "PRIMA_SERVICIOS".equals(l.getCodigo())).findFirst()
				.orElseThrow().setPorcentajeOverride(new BigDecimal("9"));
		List<ContratoPrestacionCalculada> resultado = calculadora.calcular(
				new ContextoCalculo(tipo("LABORAL_FIJO", "LABORAL"), lineas, params),
				new BigDecimal("1000000"), null);
		ContratoPrestacionCalculada salud = linea(resultado, "Salud");
		assertEquals(new BigDecimal("10"), salud.getPorcentaje());
		assertEquals(new BigDecimal("100000.00"), salud.getValorMensual());
		ContratoPrestacionCalculada prima = linea(resultado, "Prima de Servicios");
		assertEquals(new BigDecimal("9"), prima.getPorcentaje());
		assertEquals(new BigDecimal("90000.00"), prima.getValorMensual());
	}

	@Test
	void contextoSimuladoLaboralUsaOverrideSobreElParametro() {
		// CC3 (task 2.4): the synthetic context the simulator builds — a tipo with
		// categoria=LABORAL plus lines without prestacion.porcentaje but with the
		// requested override — resolves each line from the override (same percent
		// as the param here: the value the frontend sends as the default).
		LineaMatriz salud = linea("Salud", "SALUD", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null);
		salud.setPorcentajeOverride(new BigDecimal("8.5"));
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(
				new ContextoCalculo(tipo("SIMULACION", "LABORAL"), List.of(salud), params),
				new BigDecimal("1000000"), null);

		assertEquals(1, lineas.size());
		ContratoPrestacionCalculada resultado = lineas.get(0);
		assertEquals("Salud", resultado.getConcepto());
		assertEquals("LABORAL", resultado.getTipo());
		assertEquals(new BigDecimal("8.5"), resultado.getPorcentaje());
		assertEquals(new BigDecimal("85000.00"), resultado.getValorMensual());
	}

	@Test
	void contextoSimuladoRedondeaMediaArribaSobreElSalario() {
		// CC3 (task 2.4): rounding pin for the simulator — 1000003 * 8.5% rounds
		// HALF_UP to 85000.26 (the same math the simulator contract exposes).
		LineaMatriz salud = linea("Salud", "SALUD", Prestacion.TIPO_LABORAL, "EMPLEADOR", null, null);
		salud.setPorcentajeOverride(new BigDecimal("8.5"));
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(
				new ContextoCalculo(tipo("SIMULACION", "LABORAL"), List.of(salud), params),
				new BigDecimal("1000003"), null);

		ContratoPrestacionCalculada resultado = lineas.get(0);
		assertEquals(new BigDecimal("85000.26"), resultado.getValorMensual());
	}

	@Test
	void sinTipoNoCalcula() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(null,
				new BigDecimal("1000000"), null);
		assertTrue(lineas.isEmpty());
		assertFalse(calculadora.aplicaCalculo(null));
	}

	@Test
	void contextoConTipoNuloNoCalcula() {
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(
				new ContextoCalculo(null, laboral().getLineas(), params),
				new BigDecimal("1000000"), null);
		assertTrue(lineas.isEmpty());
	}
}
