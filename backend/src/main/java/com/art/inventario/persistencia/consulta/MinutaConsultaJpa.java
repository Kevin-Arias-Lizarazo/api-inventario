package com.art.inventario.persistencia.consulta;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.art.inventario.persistencia.entidad.EntidadMinuta;

public interface MinutaConsultaJpa extends JpaRepository<EntidadMinuta, Long>,
		JpaSpecificationExecutor<EntidadMinuta> {

	boolean existsByEmpleadoId(Long empleadoId);

	boolean existsByProyectoId(Long proyectoId);

	/**
	 * Devuelve las parejas (empleadoId, fecha) de las minutas que caen en el
	 * rango [desde, hasta], opcionalmente restringidas a un empleado.
	 */
	@Query("select distinct m.empleado.id, m.fecha from EntidadMinuta m "
			+ "where m.empleado.id is not null and m.fecha between :desde and :hasta "
			+ "and (:empleadoId is null or m.empleado.id = :empleadoId)")
	List<Object[]> empleadoFechasEnRango(@Param("desde") String desde, @Param("hasta") String hasta,
			@Param("empleadoId") Long empleadoId);
}