package com.art.inventario.aplicacion.dto;

import java.math.BigDecimal;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Request payload for POST /api/simulador-costo/calcular (spec R1): the gross
 * salary and the concepts to include, each with a user-editable percentage.
 * Pure input carrier — no persistence, no domain behavior.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public class SolicitudSimulacionCosto {

	private BigDecimal salario;
	private List<Concepto> conceptos;

	public SolicitudSimulacionCosto() {
	}

	public BigDecimal getSalario() {
		return salario;
	}

	public void setSalario(BigDecimal salario) {
		this.salario = salario;
	}

	public List<Concepto> getConceptos() {
		return conceptos;
	}

	public void setConceptos(List<Concepto> conceptos) {
		this.conceptos = conceptos;
	}

	public static class Concepto {

		private String codigo;
		private BigDecimal porcentaje;

		public Concepto() {
		}

		public String getCodigo() {
			return codigo;
		}

		public void setCodigo(String codigo) {
			this.codigo = codigo;
		}

		public BigDecimal getPorcentaje() {
			return porcentaje;
		}

		public void setPorcentaje(BigDecimal porcentaje) {
			this.porcentaje = porcentaje;
		}
	}
}