package com.art.inventario.puerto.entrada;

import java.util.List;

import com.art.inventario.dominio.TipoContratoPrestacion;

/**
 * Matrix (tipo_contrato_prestacion) use case — PR4 (R10/D13). Restricts
 * creating/updating/deleting rows to ADMIN via SeguridadConfig; GET stays
 * available to any authenticated reader.
 */
public interface TipoContratoPrestacionCasoDeUso {

	List<TipoContratoPrestacion> listar();

	List<TipoContratoPrestacion> listarPorTipoContrato(Long tipoContratoId);

	TipoContratoPrestacion obtener(Long id);

	TipoContratoPrestacion crear(TipoContratoPrestacion relacion);

	TipoContratoPrestacion actualizar(Long id, TipoContratoPrestacion datos);

	void eliminar(Long id);
}