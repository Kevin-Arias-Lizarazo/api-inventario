package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.AsignacionMaterial;
import com.art.inventario.dominio.Material;
import com.art.inventario.dominio.MovimientoMaterial;
import com.art.inventario.dominio.Proyecto;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.puerto.entrada.AsignacionMaterialCasoDeUso;
import com.art.inventario.puerto.entrada.MaterialCasoDeUso;
import com.art.inventario.puerto.entrada.ProyectoCasoDeUso;

/**
 * PR1 Fase 3: round-trip real contra SQLite (estilo MatrizCrudTest). Verifica
 * AM-2 (crear registra EGRESO "Asignación #id" y persiste el v&iacute;nculo),
 * AM-4 (delta mismo material y swap de material ajustan stock v&iacute;a
 * movimientos), AM-3 (delete restaura el stock una vez y elimina el EGRESO) y
 * AM-5 (listarPagina filtra por materialId) con conteos de movimientos
 * consistentes.
 */
@SpringBootTest
class AsignacionMaterialCrudTest {

	private static final String PREFIJO = "AsignacionMaterial";

	@Autowired
	private AsignacionMaterialCasoDeUso servicioAsignaciones;

	@Autowired
	private MaterialCasoDeUso servicioMateriales;

	@Autowired
	private ProyectoCasoDeUso servicioProyectos;

	@BeforeEach
	void limpiarResiduosDeEjecucionesAnteriores() {
		servicioAsignaciones.listar().stream()
				.filter(a -> a.getMaterial() != null && a.getMaterial().getNombre() != null
						&& a.getMaterial().getNombre().startsWith(PREFIJO))
				.forEach(a -> servicioAsignaciones.eliminar(a.getId()));
		servicioMateriales.listar().stream()
				.filter(m -> m.getNombre() != null && m.getNombre().startsWith(PREFIJO))
				.forEach(m -> servicioMateriales.eliminar(m.getId()));
		servicioProyectos.listar(null).stream()
				.filter(p -> p.getNombre() != null && p.getNombre().startsWith(PREFIJO))
				.forEach(p -> servicioProyectos.eliminar(p.getId()));
	}

	@Test
	void roundTripCreaDeltaSwapYEliminaDejandoStockYMovimientosConsistentes() {
		Material materialA = crearMaterial("Material A", 10);
		Material materialB = crearMaterial("Material B", 10);
		Proyecto proyecto = crearProyecto();
		AsignacionMaterial asignacion = null;
		try {
			// POST: 3 unidades sobre material A (stock 10 → 7) con EGRESO vinculado.
			asignacion = servicioAsignaciones.crear(datos(materialA.getId(), proyecto.getId(), 3));
			Long asignacionId = asignacion.getId();
			assertNotNull(asignacionId);
			assertNotNull(asignacion.getMovimientoId(), "AM-2: el vínculo movimientoId debe persistirse");
			assertEquals(7, stock(materialA.getId()), "AM-1: crear descuenta stock vía EGRESO");
			assertEquals(1, movimientos(materialA.getId()).size());
			MovimientoMaterial egreso = movimientos(materialA.getId()).get(0);
			assertEquals("EGRESO", egreso.getTipo());
			assertEquals("Asignación #" + asignacion.getId(), egreso.getObservacion());

			// AM-5: el filtro por materialId encuentra la asignación.
			PaginaResultado<AsignacionMaterial> pagina = servicioAsignaciones
					.listarPagina(ConsultaPaginada.desdeParams(Map.of("materialId", String.valueOf(materialA.getId()))));
			assertTrue(pagina.getContenido().stream().anyMatch(a -> a.getId().equals(asignacionId)),
					"AM-5: filtrar por materialId debe devolver la asignación");

			// PUT mismo material 3 → 5: EGRESO +2 (stock 7 → 5), un solo movimiento.
			AsignacionMaterial delta = servicioAsignaciones.actualizar(asignacion.getId(),
					datos(materialA.getId(), proyecto.getId(), 5));
			assertEquals(5, delta.getCantidad());
			assertEquals(5, stock(materialA.getId()), "AM-4: delta mismo material ajusta stock");
			assertEquals(1, movimientos(materialA.getId()).size());
			assertEquals(5, movimientos(materialA.getId()).get(0).getCantidad());

			// PUT swap a material B (cantidad 4): stock A restaurado a 10, B 10 → 6.
			servicioAsignaciones.actualizar(asignacion.getId(), datos(materialB.getId(), proyecto.getId(), 4));
			assertEquals(10, stock(materialA.getId()), "AM-4: swap restaura el stock del material A");
			assertEquals(0, movimientos(materialA.getId()).size(), "Swap elimina el EGRESO del material A");
			assertEquals(6, stock(materialB.getId()), "AM-4: swap descuenta del material B");
			assertEquals(1, movimientos(materialB.getId()).size());

			// DELETE: 204 semántico → stock restaurado una sola vez y movimientos limpios.
			servicioAsignaciones.eliminar(asignacion.getId());
			assertEquals(10, stock(materialA.getId()));
			assertEquals(10, stock(materialB.getId()));
			assertEquals(0, movimientos(materialA.getId()).size(), "AM-3: eliminar remueve el EGRESO vinculado");
			assertEquals(0, movimientos(materialB.getId()).size());
			assertThrows(NoEncontradoExcepcion.class, () -> servicioAsignaciones.obtener(asignacionId));
			asignacion = null;

			// Sobre-asignación: 400 y nada persistido.
			AsignacionMaterial sobre = datos(materialA.getId(), proyecto.getId(), 999);
			assertThrows(DatosInvalidosExcepcion.class, () -> servicioAsignaciones.crear(sobre));
			assertTrue(servicioAsignaciones.listar().stream().noneMatch(a -> Integer.valueOf(999).equals(a.getCantidad())),
					"AM-1: sobre-asignación no debe persistir ninguna asignación");
		} finally {
			if (asignacion != null) {
				servicioAsignaciones.eliminar(asignacion.getId());
			}
			limpiarResiduosDeEjecucionesAnteriores();
		}
	}

	private Material crearMaterial(String nombre, Integer stock) {
		Material m = new Material();
		m.setNombre(PREFIJO + " " + nombre);
		m.setStock(stock);
		return servicioMateriales.crear(m);
	}

	private Proyecto crearProyecto() {
		Proyecto p = new Proyecto();
		p.setNombre(PREFIJO + " Proyecto");
		return servicioProyectos.crear(p);
	}

	private static AsignacionMaterial datos(Long materialId, Long proyectoId, Integer cantidad) {
		AsignacionMaterial a = new AsignacionMaterial();
		Material m = new Material();
		m.setId(materialId);
		a.setMaterial(m);
		Proyecto p = new Proyecto();
		p.setId(proyectoId);
		a.setProyecto(p);
		a.setCantidad(cantidad);
		a.setFecha("2026-09-06");
		a.setObservacion("asignación de prueba");
		return a;
	}

	private int stock(Long materialId) {
		return servicioMateriales.obtener(materialId).getStock();
	}

	private java.util.List<MovimientoMaterial> movimientos(Long materialId) {
		return servicioMateriales.listarMovimientos(materialId);
	}
}