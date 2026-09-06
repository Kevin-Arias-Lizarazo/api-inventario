package com.art.inventario.controlador;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.puerto.entrada.TipoContratoPrestacionCasoDeUso;

/**
 * Matrix endpoint (PR4, D13): GET is available to any authenticated reader;
 * POST/PUT/DELETE are admin-gated in SeguridadConfig (R10).
 */
@RestController
@RequestMapping("/api/matriz-prestaciones")
public class TipoContratoPrestacionControlador {

	private final TipoContratoPrestacionCasoDeUso servicio;

	public TipoContratoPrestacionControlador(TipoContratoPrestacionCasoDeUso servicio) {
		this.servicio = servicio;
	}

	@GetMapping
	public ResponseEntity<List<TipoContratoPrestacion>> listar(
			@RequestParam(required = false) Long tipoContratoId) {
		if (tipoContratoId != null) {
			return ResponseEntity.ok(servicio.listarPorTipoContrato(tipoContratoId));
		}
		return ResponseEntity.ok(servicio.listar());
	}

	@PostMapping
	public ResponseEntity<TipoContratoPrestacion> crear(@RequestBody TipoContratoPrestacion relacion) {
		return ResponseEntity.status(HttpStatus.CREATED).body(servicio.crear(relacion));
	}

	@PutMapping("/{id}")
	public ResponseEntity<TipoContratoPrestacion> actualizar(@PathVariable Long id,
			@RequestBody TipoContratoPrestacion datos) {
		return ResponseEntity.ok(servicio.actualizar(id, datos));
	}

	@DeleteMapping("/{id}")
	public ResponseEntity<Void> eliminar(@PathVariable Long id) {
		servicio.eliminar(id);
		return ResponseEntity.noContent().build();
	}
}