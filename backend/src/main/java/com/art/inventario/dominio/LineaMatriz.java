package com.art.inventario.dominio;

import java.math.BigDecimal;

/**
 * A detailed matrix row for a contract type: the tipo_contrato_prestacion
 * overrides ({@code aplica}, {@code obligatoria}, {@code porcentajeOverride})
 * joined with the associated prestacion's own data (nombre, codigo, categoria,
 * tipo, quienPaga, porcentaje, valorBase). This is the per-line input the
 * prestaciones calculator consumes (design D12 / LineaMatriz).
 *
 * <p>{@code aplica} and {@code obligatoria} are nullable and default to true
 * (null means legacy/unset = applies, matching D1). The calculator drives the
 * line set from {@code aplica} and the math from {@code prestaciones.*} with
 * {@code porcentajeOverride} taking precedence (R6).
 */
public final class LineaMatriz {

	private Long id;
	private Long tipoContratoId;
	private Long prestacionId;
	private Boolean aplica;
	private Boolean obligatoria;
	private BigDecimal porcentajeOverride;
	private String nombre;
	private String codigo;
	private String categoria;
	private String tipo;
	private String quienPaga;
	private BigDecimal porcentaje;
	private BigDecimal valorBase;

	public LineaMatriz() {
	}

	public Long getId() {
		return id;
	}

	public void setId(Long id) {
		this.id = id;
	}

	public Long getTipoContratoId() {
		return tipoContratoId;
	}

	public void setTipoContratoId(Long tipoContratoId) {
		this.tipoContratoId = tipoContratoId;
	}

	public Long getPrestacionId() {
		return prestacionId;
	}

	public void setPrestacionId(Long prestacionId) {
		this.prestacionId = prestacionId;
	}

	public Boolean getAplicaRaw() {
		return aplica;
	}

	public void setAplica(Boolean aplica) {
		this.aplica = aplica;
	}

	public Boolean isAplica() {
		return aplica == null ? Boolean.TRUE : aplica;
	}

	public Boolean getObligatoriaRaw() {
		return obligatoria;
	}

	public void setObligatoria(Boolean obligatoria) {
		this.obligatoria = obligatoria;
	}

	public Boolean isObligatoria() {
		return obligatoria == null ? Boolean.TRUE : obligatoria;
	}

	public BigDecimal getPorcentajeOverride() {
		return porcentajeOverride;
	}

	public void setPorcentajeOverride(BigDecimal porcentajeOverride) {
		this.porcentajeOverride = porcentajeOverride;
	}

	public String getNombre() {
		return nombre;
	}

	public void setNombre(String nombre) {
		this.nombre = nombre;
	}

	public String getCodigo() {
		return codigo;
	}

	public void setCodigo(String codigo) {
		this.codigo = codigo;
	}

	public String getCategoria() {
		return categoria;
	}

	public void setCategoria(String categoria) {
		this.categoria = categoria;
	}

	public String getTipo() {
		return tipo;
	}

	public void setTipo(String tipo) {
		this.tipo = tipo;
	}

	public String getQuienPaga() {
		return quienPaga;
	}

	public void setQuienPaga(String quienPaga) {
		this.quienPaga = quienPaga;
	}

	public BigDecimal getPorcentaje() {
		return porcentaje;
	}

	public void setPorcentaje(BigDecimal porcentaje) {
		this.porcentaje = porcentaje;
	}

	public BigDecimal getValorBase() {
		return valorBase;
	}

	public void setValorBase(BigDecimal valorBase) {
		this.valorBase = valorBase;
	}
}
