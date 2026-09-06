package com.art.inventario.dominio;

import java.math.BigDecimal;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public final class Prestacion {

	public static final String TIPO_LABORAL = "LABORAL";
	public static final String TIPO_PRESTACION_SERVICIOS = "PRESTACION_SERVICIOS";
	public static final String TIPO_APRENDIZAJE = "APRENDIZAJE";

	public static final String CAT_PRESTACION = "PRESTACION";
	public static final String CAT_SEGURIDAD_SOCIAL = "SEGURIDAD_SOCIAL";
	public static final String CAT_PARAFISCAL = "PARAFISCAL";

	public static final String PAGA_EMPLEADOR = "EMPLEADOR";
	public static final String PAGA_TRABAJADOR = "TRABAJADOR";
	public static final String PAGA_CONTRATISTA = "CONTRATISTA";

	private Long id;
	private String nombre;
	private String tipo;
	private Boolean obligatoria;
	private Boolean activo;
	private String codigo;
	private String categoria;
	private String quienPaga;
	private BigDecimal porcentaje;
	private BigDecimal valorBase;

	public Prestacion() {
	}

	public Prestacion(String nombre, String tipo, Boolean obligatoria, Boolean activo) {
		this.nombre = nombre;
		this.tipo = tipo;
		this.obligatoria = obligatoria;
		this.activo = activo;
	}

	public Long getId() {
		return id;
	}

	public void setId(Long id) {
		this.id = id;
	}

	public String getNombre() {
		return nombre;
	}

	public void setNombre(String nombre) {
		this.nombre = nombre;
	}

	public String getTipo() {
		return tipo;
	}

	public void setTipo(String tipo) {
		this.tipo = tipo;
	}

	public Boolean isObligatoria() {
		return obligatoria;
	}

	public void setObligatoria(Boolean obligatoria) {
		this.obligatoria = obligatoria;
	}

	public Boolean isActivo() {
		return activo;
	}

	public void setActivo(Boolean activo) {
		this.activo = activo;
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
