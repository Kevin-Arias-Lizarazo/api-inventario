package com.art.inventario.controlador;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto;
import com.art.inventario.puerto.entrada.SimuladorCostoCasoDeUso;

/**
 * CC3 (task 3.1): standalone employer-cost simulator. Pure calculation — the
 * POST returns 200 with the computed lines and never persists anything (R4).
 */
@RestController
@RequestMapping("/api/simulador-costo")
public class SimuladorCostoControlador {

	private final SimuladorCostoCasoDeUso servicio;

	public SimuladorCostoControlador(SimuladorCostoCasoDeUso servicio) {
		this.servicio = servicio;
	}

	@PostMapping("/calcular")
	public ResponseEntity<ResultadoSimulacionCosto> calcular(@RequestBody SolicitudSimulacionCosto solicitud) {
		return ResponseEntity.ok(servicio.calcular(solicitud));
	}
}