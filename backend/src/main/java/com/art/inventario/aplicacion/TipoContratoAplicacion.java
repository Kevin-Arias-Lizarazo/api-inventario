package com.art.inventario.aplicacion;

import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.excepcion.ConflictoExcepcion;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.puerto.entrada.TipoContratoCasoDeUso;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

@Service
public class TipoContratoAplicacion implements TipoContratoCasoDeUso {

	private final TipoContratoPersistencia persistencia;
	private final TipoContratoPrestacionPersistencia matriz;
	private final CambiosNotificador notificador;

	public TipoContratoAplicacion(TipoContratoPersistencia persistencia, TipoContratoPrestacionPersistencia matriz,
			CambiosNotificador notificador) {
		this.persistencia = persistencia;
		this.matriz = matriz;
		this.notificador = notificador;
	}

	@Override
	public List<TipoContrato> listar() {
		return persistencia.listar();
	}

	@Override
	public PaginaResultado<TipoContrato> listarPagina(ConsultaPaginada consulta) {
		return persistencia.listarPagina(consulta);
	}

	@Override
	public TipoContrato obtener(Long id) {
		return persistencia.obtener(id);
	}

	@Override
	@Transactional
	public TipoContrato crear(TipoContrato tipoContrato) {
		validarNombre(tipoContrato);
		if (persistencia.existeNombre(tipoContrato.getNombre(), null)) {
			throw new DatosInvalidosExcepcion("Ya existe un tipo de contrato con ese nombre");
		}
		validarCodigo(tipoContrato, null);
		validarCategoria(tipoContrato);
		if (tipoContrato.getDescripcion() == null) {
			tipoContrato.setDescripcion("");
		}
		TipoContrato creado = persistencia.guardar(tipoContrato);
		notificador.publicar(CambiosNotificador.RECURSO_TIPOS_CONTRATO);
		return creado;
	}

	@Override
	@Transactional
	public TipoContrato actualizar(Long id, TipoContrato datos) {
		TipoContrato actual = persistencia.obtener(id);
		validarNombre(datos);
		if (persistencia.existeNombre(datos.getNombre(), id)) {
			throw new DatosInvalidosExcepcion("Ya existe un tipo de contrato con ese nombre");
		}
		validarCodigo(datos, id);
		validarCategoria(datos);
		actual.setNombre(datos.getNombre());
		actual.setDescripcion(datos.getDescripcion());
		actual.setActivo(datos.isActivo());
		actual.setCodigo(datos.getCodigo());
		actual.setCategoria(datos.getCategoria());
		TipoContrato guardado = persistencia.guardar(actual);
		notificador.publicar(CambiosNotificador.RECURSO_TIPOS_CONTRATO);
		return guardado;
	}

	@Override
	@Transactional
	public void eliminar(Long id) {
		persistencia.obtener(id);
		if (!matriz.listarPorTipoContrato(id).isEmpty()) {
			throw new ConflictoExcepcion("No se puede eliminar: el tipo de contrato tiene prestaciones asociadas");
		}
		persistencia.eliminar(id);
		notificador.publicar(CambiosNotificador.RECURSO_TIPOS_CONTRATO);
	}

	private void validarNombre(TipoContrato tipoContrato) {
		if (tipoContrato.getNombre() == null || tipoContrato.getNombre().isBlank()) {
			throw new DatosInvalidosExcepcion("El nombre es obligatorio");
		}
	}

	private void validarCodigo(TipoContrato tipoContrato, Long excluirId) {
		if (tipoContrato.getCodigo() != null && !tipoContrato.getCodigo().isBlank()) {
			if (persistencia.existeCodigo(tipoContrato.getCodigo(), excluirId)) {
				throw new DatosInvalidosExcepcion("Ya existe un tipo de contrato con ese código");
			}
		}
	}

	private static final java.util.Set<String> CATEGORIAS_VALIDAS = java.util.Set.of(
			"LABORAL", "PRESTACION_SERVICIOS", "APRENDIZAJE");

	private void validarCategoria(TipoContrato tipoContrato) {
		if (tipoContrato.getCategoria() != null && !tipoContrato.getCategoria().isBlank()) {
			if (!CATEGORIAS_VALIDAS.contains(tipoContrato.getCategoria())) {
				throw new DatosInvalidosExcepcion(
						"Categoría inválida. Valores permitidos: LABORAL, PRESTACION_SERVICIOS, APRENDIZAJE");
			}
		}
	}
}
