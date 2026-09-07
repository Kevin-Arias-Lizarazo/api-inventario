package com.art.inventario.puerto.entrada;

import java.util.List;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.AsignacionMaterial;

public interface AsignacionMaterialCasoDeUso {

	List<AsignacionMaterial> listar();

	PaginaResultado<AsignacionMaterial> listarPagina(int pagina, int tamano);

	PaginaResultado<AsignacionMaterial> listarPagina(ConsultaPaginada consulta);

	AsignacionMaterial obtener(Long id);

	AsignacionMaterial crear(AsignacionMaterial asignacion);

	AsignacionMaterial actualizar(Long id, AsignacionMaterial datos);

	void eliminar(Long id);
}