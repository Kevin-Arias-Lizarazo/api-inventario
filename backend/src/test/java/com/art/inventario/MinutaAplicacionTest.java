package com.art.inventario;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.art.inventario.aplicacion.MinutaAplicacion;
import com.art.inventario.aplicacion.dto.ResumenInasistenciaEmpleado;
import com.art.inventario.dominio.Empleado;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.puerto.entrada.MinutaCasoDeUso;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.ContratoPersistencia;
import com.art.inventario.puerto.salida.EmpleadoPersistencia;
import com.art.inventario.puerto.salida.MinutaPersistencia;
import com.art.inventario.puerto.salida.ProyectoPersistencia;

@ExtendWith(MockitoExtension.class)
class MinutaAplicacionTest {

	@Mock
	private MinutaPersistencia persistencia;
	@Mock
	private EmpleadoPersistencia empleadoPersistencia;
	@Mock
	private ProyectoPersistencia proyectoPersistencia;
	@Mock
	private ContratoPersistencia contratoPersistencia;
	@Mock
	private CambiosNotificador notificador;

	private MinutaCasoDeUso aplicacion;

	@BeforeEach
	void setUp() {
		aplicacion = new MinutaAplicacion(persistencia, empleadoPersistencia, proyectoPersistencia,
				contratoPersistencia, notificador);
	}

	@Test
	void rangoInclusivoReparteDiasConYSinMinuta() {
		// Rango [2026-08-01 .. 2026-08-20] = 20 días. Empleado 7 con minuta 10 días.
		java.util.List<Object[]> filas = java.util.List.<Object[]>of(
				new Object[] { 7L, "2026-08-01" },
				new Object[] { 7L, "2026-08-02" },
				new Object[] { 7L, "2026-08-03" },
				new Object[] { 7L, "2026-08-04" },
				new Object[] { 7L, "2026-08-05" },
				new Object[] { 7L, "2026-08-06" },
				new Object[] { 7L, "2026-08-07" },
				new Object[] { 7L, "2026-08-08" },
				new Object[] { 7L, "2026-08-09" },
				new Object[] { 7L, "2026-08-10" });
		when(persistencia.empleadoFechasEnRango(eq("2026-08-01"), eq("2026-08-20"), isNull())).thenReturn(filas);
		Empleado emp = new Empleado();
		emp.setId(7L);
		emp.setNombre("Ana");
		when(empleadoPersistencia.todos()).thenReturn(List.of(emp));

		List<ResumenInasistenciaEmpleado> resumenes = aplicacion.resumenInasistencias("2026-08-01", "2026-08-20", null);

		assertEquals(1, resumenes.size());
		ResumenInasistenciaEmpleado r = resumenes.get(0);
		assertEquals(10, r.getTotalConMinuta());
		assertEquals(10, r.getTotalSinMinuta());
		assertEquals(20, r.getDiasConMinuta().size() + r.getDiasSinMinuta().size());
	}

	@Test
	void empleadoSinMinutasVaTodaLaCuentaASin() {
		when(persistencia.empleadoFechasEnRango(eq("2026-08-01"), eq("2026-08-05"), isNull())).thenReturn(List.of());
		Empleado emp = new Empleado();
		emp.setId(3L);
		emp.setNombre("Luis");
		when(empleadoPersistencia.todos()).thenReturn(List.of(emp));

		List<ResumenInasistenciaEmpleado> resumenes = aplicacion.resumenInasistencias("2026-08-01", "2026-08-05", null);

		assertEquals(1, resumenes.size());
		assertEquals(0, resumenes.get(0).getTotalConMinuta());
		assertEquals(5, resumenes.get(0).getTotalSinMinuta());
	}

	@Test
	void filtroPorEmpleadoSoloReportaEseEmpleado() {
		java.util.List<Object[]> filas = java.util.List.<Object[]>of(new Object[] { 9L, "2026-08-01" });
		when(persistencia.empleadoFechasEnRango(eq("2026-08-01"), eq("2026-08-02"), eq(9L))).thenReturn(filas);
		Empleado emp = new Empleado();
		emp.setId(9L);
		emp.setNombre("Marta");
		when(empleadoPersistencia.obtener(9L)).thenReturn(emp);

		List<ResumenInasistenciaEmpleado> resumenes = aplicacion.resumenInasistencias("2026-08-01", "2026-08-02", 9L);

		assertEquals(1, resumenes.size());
		assertEquals(9L, resumenes.get(0).getEmpleadoId());
		assertEquals("Marta", resumenes.get(0).getEmpleadoNombre());
		assertEquals(1, resumenes.get(0).getTotalConMinuta());
		assertEquals(1, resumenes.get(0).getTotalSinMinuta());
	}

	@Test
	void hastaAntesDeDesdeLanza400() {
		assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.resumenInasistencias("2026-08-10", "2026-08-01", null));
	}

	@Test
	void faltaHastaLanza400() {
		assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.resumenInasistencias("2026-08-01", null, null));
	}

	@Test
	void faltaDesdeLanza400() {
		assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.resumenInasistencias(null, "2026-08-01", null));
	}

	@Test
	void fechaInvalidaLanza400() {
		assertThrows(DatosInvalidosExcepcion.class,
				() -> aplicacion.resumenInasistencias("01/08/2026", "2026-08-01", null));
	}
}
