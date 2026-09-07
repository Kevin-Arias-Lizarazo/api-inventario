package com.art.inventario.persistencia.consulta;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import com.art.inventario.persistencia.entidad.EntidadAsignacionMaterial;

public interface AsignacionMaterialConsultaJpa extends JpaRepository<EntidadAsignacionMaterial, Long>,
		JpaSpecificationExecutor<EntidadAsignacionMaterial> {
}