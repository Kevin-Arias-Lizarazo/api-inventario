package com.art.inventario.puerto.salida;

import java.util.List;

import com.art.inventario.dominio.LineaMatriz;
import com.art.inventario.dominio.TipoContratoPrestacion;

public interface TipoContratoPrestacionPersistencia {

	List<TipoContratoPrestacion> listar();

	List<TipoContratoPrestacion> listarPorTipoContrato(Long tipoContratoId);

	/**
	 * Returns the matrix rows for a contract type joined with the associated
	 * prestacion data, ready for the calculator ({@link LineaMatriz}). This is the
	 * catalog-driven line source for the prestaciones recalc (PR3).
	 */
	List<LineaMatriz> listarPorTipoConDetalle(Long tipoContratoId);

	TipoContratoPrestacion obtener(Long id);

	TipoContratoPrestacion guardar(TipoContratoPrestacion relacion);

	void eliminar(Long id);

	void eliminarPorTipoContrato(Long tipoContratoId);

	boolean existsByTipoContratoIdAndPrestacionId(Long tipoContratoId, Long prestacionId);
}
