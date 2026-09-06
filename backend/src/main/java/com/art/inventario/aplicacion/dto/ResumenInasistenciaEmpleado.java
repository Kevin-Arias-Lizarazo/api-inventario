package com.art.inventario.aplicacion.dto;

import java.util.ArrayList;
import java.util.List;

/**
 * Resumen de inasistencias de un empleado en un rango de fechas inclusivo.
 * Separa los días con minuta (asistencia) de los días sin minuta (inasistencia).
 */
public class ResumenInasistenciaEmpleado {

	private Long empleadoId;
	private String empleadoNombre;
	private List<String> diasConMinuta = new ArrayList<>();
	private List<String> diasSinMinuta = new ArrayList<>();

	public Long getEmpleadoId() {
		return empleadoId;
	}

	public void setEmpleadoId(Long empleadoId) {
		this.empleadoId = empleadoId;
	}

	public String getEmpleadoNombre() {
		return empleadoNombre;
	}

	public void setEmpleadoNombre(String empleadoNombre) {
		this.empleadoNombre = empleadoNombre;
	}

	public List<String> getDiasConMinuta() {
		return diasConMinuta;
	}

	public void setDiasConMinuta(List<String> diasConMinuta) {
		this.diasConMinuta = diasConMinuta;
	}

	public List<String> getDiasSinMinuta() {
		return diasSinMinuta;
	}

	public void setDiasSinMinuta(List<String> diasSinMinuta) {
		this.diasSinMinuta = diasSinMinuta;
	}

	public int getTotalConMinuta() {
		return diasConMinuta.size();
	}

	public int getTotalSinMinuta() {
		return diasSinMinuta.size();
	}
}
