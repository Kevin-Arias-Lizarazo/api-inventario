package com.art.inventario.dominio;

import java.math.BigDecimal;

public final class TipoContratoPrestacion {

	private Long id;
	private Long tipoContratoId;
	private Long prestacionId;
	private Boolean aplica;
	private Boolean obligatoria;
	private BigDecimal porcentajeOverride;

	public TipoContratoPrestacion() {
	}

	public TipoContratoPrestacion(Long tipoContratoId, Long prestacionId) {
		this.tipoContratoId = tipoContratoId;
		this.prestacionId = prestacionId;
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

	/**
	 * Returns whether this matrix row applies. Null defaults to true (all seeded
	 * rows have aplica=true; null means legacy/unset = applies).
	 */
	public Boolean isAplica() {
		return aplica == null ? Boolean.TRUE : aplica;
	}

	public Boolean getAplicaRaw() {
		return aplica;
	}

	public void setAplica(Boolean aplica) {
		this.aplica = aplica;
	}

	/**
	 * Returns whether this matrix row is obligatory. Null defaults to true.
	 */
	public Boolean isObligatoria() {
		return obligatoria == null ? Boolean.TRUE : obligatoria;
	}

	public Boolean getObligatoriaRaw() {
		return obligatoria;
	}

	public void setObligatoria(Boolean obligatoria) {
		this.obligatoria = obligatoria;
	}

	public BigDecimal getPorcentajeOverride() {
		return porcentajeOverride;
	}

	public void setPorcentajeOverride(BigDecimal porcentajeOverride) {
		this.porcentajeOverride = porcentajeOverride;
	}
}
