package com.art.inventario.dominio;

import java.util.List;

/**
 * Pre-assembled calculation context for the prestaciones calculator (D12).
 * Carries everything the pure {@code CalculadoraPrestaciones} needs for a
 * single recalc: the contract type (for category + null checks), the detailed
 * matrix lines for that type (line set + per-line math) and the legal parameter
 * snapshot. Assembled by {@code ContratoAplicacion}; the calculator itself stays
 * Spring-free so it remains a pure, unit-testable POJO.
 */
public final class ContextoCalculo {

	private TipoContrato tipoContrato;
	private List<LineaMatriz> lineas;
	private ParametroLegal parametros;

	public ContextoCalculo() {
	}

	public ContextoCalculo(TipoContrato tipoContrato, List<LineaMatriz> lineas, ParametroLegal parametros) {
		this.tipoContrato = tipoContrato;
		this.lineas = lineas == null ? List.of() : lineas;
		this.parametros = parametros;
	}

	public TipoContrato getTipoContrato() {
		return tipoContrato;
	}

	public void setTipoContrato(TipoContrato tipoContrato) {
		this.tipoContrato = tipoContrato;
	}

	public List<LineaMatriz> getLineas() {
		return lineas;
	}

	public void setLineas(List<LineaMatriz> lineas) {
		this.lineas = lineas == null ? List.of() : lineas;
	}

	public ParametroLegal getParametros() {
		return parametros;
	}

	public void setParametros(ParametroLegal parametros) {
		this.parametros = parametros;
	}
}
