package com.art.inventario.aplicacion;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.stereotype.Service;

import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto;
import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto.Linea;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto.Concepto;
import com.art.inventario.dominio.ContextoCalculo;
import com.art.inventario.dominio.ContratoPrestacionCalculada;
import com.art.inventario.dominio.LineaMatriz;
import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.puerto.entrada.SimuladorCostoCasoDeUso;
import com.art.inventario.puerto.salida.ParametroLegalPersistencia;

/**
 * CC3: standalone employer-cost simulator (spec R1). Pure calculation with no
 * persistence and no side effects (R4): it builds a synthetic LABORAL
 * calculation context from the request, reuses the {@link
 * CalculadoraPrestaciones} engine, and returns a dedicated DTO.
 *
 * <p>The requested percentages always take precedence over the legal
 * parameters (they become the matrix {@code porcentajeOverride}); the legal
 * snapshot is still required to keep the output consistent with whatever
 * parameter year the installation uses (same gate as {@code ContratoAplicacion}).
 */
@Service
public class SimuladorCostoAplicacion implements SimuladorCostoCasoDeUso {

	// Whitelist (spec R1): the only concepts the simulator computes.
	private static final Set<String> CODIGOS_PERMITIDOS = Set.of(
			"SALUD", "PENSION", "ARL", "CAJA_COMPENSACION", "ICBF", "SENA");

	// Frozen display names, mirrored from the seeded catalog. The engine echoes
	// the matrix nombre as concepto — the reverse map recovers the codigo for
	// the response contract.
	private static final Map<String, String> CONCEPTO_POR_CODIGO = Map.of(
			"SALUD", "Salud",
			"PENSION", "Pensión",
			"ARL", "ARL",
			"CAJA_COMPENSACION", "Caja de Compensación",
			"ICBF", "ICBF",
			"SENA", "SENA");

	private final CalculadoraPrestaciones calculadora;
	private final ParametroLegalPersistencia parametroLegalPersistencia;

	public SimuladorCostoAplicacion(CalculadoraPrestaciones calculadora,
			ParametroLegalPersistencia parametroLegalPersistencia) {
		this.calculadora = calculadora;
		this.parametroLegalPersistencia = parametroLegalPersistencia;
	}

	@Override
	public ResultadoSimulacionCosto calcular(SolicitudSimulacionCosto solicitud) {
		validar(solicitud);
		ParametroLegal parametros = parametroVigente();
		ContextoCalculo contexto = contextoSintetico(solicitud, parametros);
		List<ContratoPrestacionCalculada> lineas = calculadora.calcular(contexto,
				solicitud.getSalario(), null);
		return resultado(solicitud.getSalario(), lineas);
	}

	/**
	 * R5: request validation — salario must be positive, at least one concept,
	 * codigos from the whitelist without duplicates, percentages within 0-100.
	 */
	private void validar(SolicitudSimulacionCosto solicitud) {
		if (solicitud == null || solicitud.getSalario() == null
				|| solicitud.getSalario().compareTo(BigDecimal.ZERO) <= 0) {
			throw new DatosInvalidosExcepcion("El salario debe ser mayor que cero");
		}
		if (solicitud.getConceptos() == null || solicitud.getConceptos().isEmpty()) {
			throw new DatosInvalidosExcepcion("Debe incluir al menos un concepto");
		}
		Set<String> vistos = new HashSet<>();
		for (Concepto c : solicitud.getConceptos()) {
			String codigo = c == null ? null : c.getCodigo();
			if (codigo == null || !CODIGOS_PERMITIDOS.contains(codigo)) {
				throw new DatosInvalidosExcepcion("Código de concepto no permitido: " + codigo);
			}
			if (!vistos.add(codigo)) {
				throw new DatosInvalidosExcepcion("El código de concepto está duplicado: " + codigo);
			}
			BigDecimal porcentaje = c.getPorcentaje();
			if (porcentaje == null || porcentaje.compareTo(BigDecimal.ZERO) <= 0
					|| porcentaje.compareTo(new BigDecimal("100")) > 0) {
				throw new DatosInvalidosExcepcion(
						"El porcentaje del concepto " + codigo + " debe estar entre 0 y 100");
			}
		}
	}

	/**
	 * Builds the synthetic calculation context: a LABORAL contract type plus one
	 * matrix row per requested concept, with the requested percentage as the
	 * override that the engine resolves first (R6 override precedence).
	 */
	private ContextoCalculo contextoSintetico(SolicitudSimulacionCosto solicitud,
			ParametroLegal parametros) {
		TipoContrato tipo = new TipoContrato("SIMULACION", "Simulación de costo", true);
		tipo.setCategoria("LABORAL");
		List<LineaMatriz> filas = new ArrayList<>();
		for (Concepto c : solicitud.getConceptos()) {
			LineaMatriz fila = new LineaMatriz();
			fila.setCodigo(c.getCodigo());
			fila.setNombre(CONCEPTO_POR_CODIGO.get(c.getCodigo()));
			fila.setTipo(Prestacion.TIPO_LABORAL);
			fila.setQuienPaga(Prestacion.PAGA_EMPLEADOR);
			fila.setAplica(true);
			fila.setObligatoria(true);
			fila.setPorcentajeOverride(c.getPorcentaje());
			filas.add(fila);
		}
		return new ContextoCalculo(tipo, filas, parametros);
	}

	/**
	 * Maps the engine lines back to the response DTO. The engine emits lines in
	 * its frozen codigo order, so the response order is stable regardless of
	 * request order (R4). Total = salario + all employer-paid lines (design D4).
	 */
	private ResultadoSimulacionCosto resultado(BigDecimal salario,
			List<ContratoPrestacionCalculada> lineas) {
		ResultadoSimulacionCosto r = new ResultadoSimulacionCosto();
		r.setSalario(salario);
		List<Linea> filas = new ArrayList<>();
		BigDecimal total = BigDecimal.ZERO;
		for (ContratoPrestacionCalculada l : lineas) {
			Linea fila = new Linea();
			fila.setCodigo(codigoDe(l.getConcepto()));
			fila.setConcepto(l.getConcepto());
			fila.setPorcentaje(l.getPorcentaje());
			fila.setValorMensual(l.getValorMensual());
			fila.setQuienPaga(l.getQuienPaga());
			filas.add(fila);
			if (CalculadoraPrestaciones.QUIEN_PAGA_EMPLEADOR.equals(l.getQuienPaga())
					&& l.getValorMensual() != null) {
				total = total.add(l.getValorMensual());
			}
		}
		r.setConceptos(filas);
		r.setTotalEmpleador(total.add(salario).setScale(2, RoundingMode.HALF_UP));
		return r;
	}

	private String codigoDe(String nombre) {
		for (Map.Entry<String, String> e : CONCEPTO_POR_CODIGO.entrySet()) {
			if (e.getValue().equals(nombre)) {
				return e.getKey();
			}
		}
		return null;
	}

	/**
	 * Same snapshot policy as ContratoAplicacion: the current year first, then
	 * the most recent year on file, otherwise the simulator cannot compute.
	 */
	private ParametroLegal parametroVigente() {
		Optional<ParametroLegal> deEsteAnio = parametroLegalPersistencia.porAnio(LocalDate.now().getYear());
		if (deEsteAnio.isPresent()) {
			return deEsteAnio.get();
		}
		List<ParametroLegal> todos = parametroLegalPersistencia.listar();
		if (todos.isEmpty()) {
			throw new DatosInvalidosExcepcion(
					"No hay parámetros legales configurados para calcular prestaciones");
		}
		return todos.stream()
				.max((a, b) -> Integer.compare(a.getAnio(), b.getAnio()))
				.orElseThrow();
	}
}