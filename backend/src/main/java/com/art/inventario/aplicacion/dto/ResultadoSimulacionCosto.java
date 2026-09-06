package com.art.inventario.aplicacion.dto;

import java.math.BigDecimal;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Response payload for POST /api/simulador-costo/calcular (spec R1): the
 * calculated concept lines plus the total employer cost. Dedicated DTO (design
 * D3) — the contract snapshot class leaks {@code id}/{@code contratoId}/
 * {@code fechaCalculo} as nulls and lacks {@code codigo}.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ResultadoSimulacionCosto {

	private BigDecimal salario;
	private List<Linea> conceptos;
	private BigDecimal totalEmpleador;

	public ResultadoSimulacionCosto() {
	}

	public BigDecimal getSalario() {
		return salario;
	}

	public void setSalario(BigDecimal salario) {
		this.salario = salario;
	}

	public List<Linea> getConceptos() {
		return conceptos;
	}

	public void setConceptos(List<Linea> conceptos) {
		this.conceptos = conceptos;
	}

	public BigDecimal getTotalEmpleador() {
		return totalEmpleador;
	}

	public void setTotalEmpleador(BigDecimal totalEmpleador) {
		this.totalEmpleador = totalEmpleador;
	}

	public static class Linea {

		private String codigo;
		private String concepto;
		private BigDecimal porcentaje;
		private BigDecimal valorMensual;
		private String quienPaga;

		public Linea() {
		}

		public String getCodigo() {
			return codigo;
		}

		public void setCodigo(String codigo) {
			this.codigo = codigo;
		}

		public String getConcepto() {
			return concepto;
		}

		public void setConcepto(String concepto) {
			this.concepto = concepto;
		}

		public BigDecimal getPorcentaje() {
			return porcentaje;
		}

		public void setPorcentaje(BigDecimal porcentaje) {
			this.porcentaje = porcentaje;
		}

		public BigDecimal getValorMensual() {
			return valorMensual;
		}

		public void setValorMensual(BigDecimal valorMensual) {
			this.valorMensual = valorMensual;
		}

		public String getQuienPaga() {
			return quienPaga;
		}

		public void setQuienPaga(String quienPaga) {
			this.quienPaga = quienPaga;
		}
	}
}