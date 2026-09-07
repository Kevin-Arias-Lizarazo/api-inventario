package com.art.inventario.persistencia.entidad;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "asignaciones_materiales")
public class EntidadAsignacionMaterial {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	private Integer cantidad;
	private String fecha;
	private String observacion;

	/**
	 * V&iacute;nculo d&eacute;bil con el MovimientoMaterial EGRESO creado por la
	 * asignaci&oacute;n (D1). Columna simple sin FK: los movimientos son
	 * independientemente borrables y el v&iacute;nculo se auto-repara.
	 */
	private Long movimientoId;

	@ManyToOne
	@JoinColumn(name = "material_id")
	private EntidadMaterial material;

	@ManyToOne
	@JoinColumn(name = "proyecto_id")
	private EntidadProyecto proyecto;

	public Long getId() {
		return id;
	}

	public void setId(Long id) {
		this.id = id;
	}

	public Integer getCantidad() {
		return cantidad;
	}

	public void setCantidad(Integer cantidad) {
		this.cantidad = cantidad;
	}

	public String getFecha() {
		return fecha;
	}

	public void setFecha(String fecha) {
		this.fecha = fecha;
	}

	public String getObservacion() {
		return observacion;
	}

	public void setObservacion(String observacion) {
		this.observacion = observacion;
	}

	public Long getMovimientoId() {
		return movimientoId;
	}

	public void setMovimientoId(Long movimientoId) {
		this.movimientoId = movimientoId;
	}

	public EntidadMaterial getMaterial() {
		return material;
	}

	public void setMaterial(EntidadMaterial material) {
		this.material = material;
	}

	public EntidadProyecto getProyecto() {
		return proyecto;
	}

	public void setProyecto(EntidadProyecto proyecto) {
		this.proyecto = proyecto;
	}
}