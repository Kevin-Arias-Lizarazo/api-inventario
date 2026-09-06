package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import com.art.inventario.configuracion.InicializadorCatalogosPrestaciones;
import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.puerto.salida.ParametroLegalPersistencia;
import com.art.inventario.puerto.salida.PrestacionPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

@SpringBootTest
class CatalogoSeedBackfillTest {

	@Autowired
	private InicializadorCatalogosPrestaciones inicializador;

	@Autowired
	private TipoContratoPersistencia tipos;

	@Autowired
	private PrestacionPersistencia prestaciones;

	@Autowired
	private TipoContratoPrestacionPersistencia matriz;

	@Autowired
	private ParametroLegalPersistencia parametros;

	@Test
	void seedTiposCarryNewFields() {
		inicializador.run(null);

		TipoContrato laboralFijo = tipos.porNombre("LABORAL_FIJO").orElseThrow();
		assertNotNull(laboralFijo.getCodigo(), "LABORAL_FIJO debe tener codigo");
		assertEquals("LABORAL_FIJO", laboralFijo.getCodigo());
		assertNotNull(laboralFijo.getCategoria(), "LABORAL_FIJO debe tener categoria");
		assertEquals("LABORAL", laboralFijo.getCategoria());

		TipoContrato aprendizaje = tipos.porNombre("APRENDIZAJE").orElseThrow();
		assertEquals("APRENDIZAJE", aprendizaje.getCodigo());
		assertEquals("APRENDIZAJE", aprendizaje.getCategoria());

		TipoContrato ops = tipos.porNombre("PRESTACION_SERVICIOS").orElseThrow();
		assertEquals("PRESTACION_SERVICIOS", ops.getCodigo());
		assertEquals("PRESTACION_SERVICIOS", ops.getCategoria());
	}

	@Test
	void seedPrestacionesCarryNewFields() {
		inicializador.run(null);

		Prestacion salud = prestaciones.porNombre("Salud").orElseThrow();
		assertNotNull(salud.getCodigo(), "Salud debe tener codigo");
		assertEquals("SALUD", salud.getCodigo());
		assertEquals("SEGURIDAD_SOCIAL", salud.getCategoria());
		assertEquals("EMPLEADOR", salud.getQuienPaga());
		assertTrue(salud.getPorcentaje() == null,
				"Salud es param-driven: porcentaje null en la fila del catalogo");

		Prestacion dotacion = prestaciones.porNombre("Dotación").orElseThrow();
		assertEquals("DOTACION", dotacion.getCodigo());
		assertEquals("PRESTACION", dotacion.getCategoria());
		assertNotNull(dotacion.getValorBase(), "Dotacion debe tener valorBase");
		assertEquals(0, new BigDecimal("90000").compareTo(dotacion.getValorBase()));
		assertTrue(dotacion.getPorcentaje() == null,
				"Dotacion no debe tener porcentaje (es valor fijo por valorBase)");

		Prestacion auxTransporte = prestaciones.porNombre("Auxilio de Transporte").orElseThrow();
		assertEquals("AUXILIO_TRANSPORTE", auxTransporte.getCodigo());
		assertEquals("PRESTACION", auxTransporte.getCategoria());
		assertEquals("EMPLEADOR", auxTransporte.getQuienPaga());
		assertTrue(auxTransporte.getPorcentaje() == null,
				"Auxilio transporte es param-driven: no tiene porcentaje propio");
		assertTrue(auxTransporte.getValorBase() == null,
				"Auxilio transporte lee su valor de parametros_legales.auxilioTransporte (D6)");
	}

	@Test
	void seedMatrizRowsCarryNewFields() {
		inicializador.run(null);

		TipoContrato laboralFijo = tipos.porNombre("LABORAL_FIJO").orElseThrow();
		List<TipoContratoPrestacion> relaciones = matriz.listarPorTipoContrato(laboralFijo.getId());
		assertFalse(relaciones.isEmpty(), "LABORAL_FIJO debe tener relaciones en la matriz");

		for (TipoContratoPrestacion rel : relaciones) {
			assertNotNull(rel.getAplicaRaw(), "aplica no debe ser null en relaciones sembradas");
			assertTrue(rel.isAplica(), "aplica debe ser true en relaciones sembradas por defecto");
			assertNotNull(rel.getObligatoriaRaw(), "obligatoria no debe ser null");
			assertTrue(rel.isObligatoria(), "obligatoria debe ser true por defecto");
			assertTrue(rel.getPorcentajeOverride() == null,
					"porcentajeOverride debe ser null en semilla inicial");
		}
	}

	@Test
	void seedMatrizOpsAplicaFalse() {
		// D9: the PRESTACION_SERVICIOS rows are seeded aplica=false (belt and
		// suspenders on top of the calculator's OPS short-circuit).
		inicializador.run(null);

		TipoContrato ops = tipos.porNombre("PRESTACION_SERVICIOS").orElseThrow();
		List<TipoContratoPrestacion> relaciones = matriz.listarPorTipoContrato(ops.getId());
		assertFalse(relaciones.isEmpty(), "PRESTACION_SERVICIOS debe tener relaciones en la matriz");
		for (TipoContratoPrestacion rel : relaciones) {
			assertFalse(rel.isAplica(), "Las filas OPS de la matriz deben sembrarse con aplica=false (D9)");
		}
	}

	@Test
	void seedParametro2026CarryNewFields() {
		inicializador.run(null);

		ParametroLegal param = parametros.porAnio(2026).orElseThrow();
		assertNotNull(param.getUmbralAuxilioTransporteSmmlv(),
				"umbralAuxilioTransporteSmmlv no debe ser null");
		assertTrue(param.getUmbralAuxilioTransporteSmmlv().compareTo(BigDecimal.ZERO) > 0,
				"umbralAuxilioTransporteSmmlv debe ser > 0");
		assertNotNull(param.getExencionParafiscalesTrabajadores(),
				"exencionParafiscalesTrabajadores no debe ser null");
	}

	@Test
	void seedBackfillOnlyFillsNullsNeverOverwrites() {
		// First run: seed with full values
		inicializador.run(null);

		TipoContrato laboralFijo = tipos.porNombre("LABORAL_FIJO").orElseThrow();
		String codigoOriginal = laboralFijo.getCodigo();
		assertNotNull(codigoOriginal, "Codigo debe estar despues de la primera semilla");

		// Re-run: it must not change existing non-null values and must not duplicate
		// rows.
		inicializador.run(null);

		TipoContrato despues = tipos.porNombre("LABORAL_FIJO").orElseThrow();
		assertEquals(codigoOriginal, despues.getCodigo(),
				"Re-run no debe sobreescribir codigo existente");
		assertEquals(laboralFijo.getCategoria(), despues.getCategoria(),
				"Re-run no debe sobreescribir categoria existente");
	}
}