package com.art.inventario.puerto.salida;

import java.util.List;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.AsignacionMaterial;

public interface AsignacionMaterialPersistencia {

	List<AsignacionMaterial> listar();

	PaginaResultado<AsignacionMaterial> listarPagina(int pagina, int tamano);

	PaginaResultado<AsignacionMaterial> listarPagina(ConsultaPaginada consultaPaginada);

	AsignacionMaterial obtener(Long id);

	AsignacionMaterial guardar(AsignacionMaterial asignacion);

	void eliminar(Long id);
}