package com.art.inventario.aplicacion;

import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.puerto.entrada.TipoContratoPrestacionCasoDeUso;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.PrestacionPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

/**
 * Matrix CRUD use case (PR4, D13): tipo and prestacion must exist, the pair
 * must not be duplicated, porcentajeOverride admits null or values >= 0, and
 * aplica/obligatoria default to true. Every write publishes the prestaciones
 * SSE resource so the calculator UI refreshes.
 */
@Service
public class TipoContratoPrestacionAplicacion implements TipoContratoPrestacionCasoDeUso {

	private final TipoContratoPrestacionPersistencia persistencia;
	private final TipoContratoPersistencia tipoContratoPersistencia;
	private final PrestacionPersistencia prestacionPersistencia;
	private final CambiosNotificador notificador;

	public TipoContratoPrestacionAplicacion(TipoContratoPrestacionPersistencia persistencia,
			TipoContratoPersistencia tipoContratoPersistencia, PrestacionPersistencia prestacionPersistencia,
			CambiosNotificador notificador) {
		this.persistencia = persistencia;
		this.tipoContratoPersistencia = tipoContratoPersistencia;
		this.prestacionPersistencia = prestacionPersistencia;
		this.notificador = notificador;
	}

	@Override
	public List<TipoContratoPrestacion> listar() {
		return persistencia.listar();
	}

	@Override
	public List<TipoContratoPrestacion> listarPorTipoContrato(Long tipoContratoId) {
		return persistencia.listarPorTipoContrato(tipoContratoId);
	}

	@Override
	public TipoContratoPrestacion obtener(Long id) {
		return persistencia.obtener(id);
	}

	@Override
	@Transactional
	public TipoContratoPrestacion crear(TipoContratoPrestacion relacion) {
		validarRelacion(relacion);
		validarOverride(relacion);
		if (persistencia.existsByTipoContratoIdAndPrestacionId(relacion.getTipoContratoId(),
				relacion.getPrestacionId())) {
			throw new DatosInvalidosExcepcion(
					"Ya existe una relación entre ese tipo de contrato y esa prestación");
		}
		aplicarDefaults(relacion);
		TipoContratoPrestacion creado = persistencia.guardar(relacion);
		notificador.publicar(CambiosNotificador.RECURSO_PRESTACIONES);
		return creado;
	}

	@Override
	@Transactional
	public TipoContratoPrestacion actualizar(Long id, TipoContratoPrestacion datos) {
		TipoContratoPrestacion actual = persistencia.obtener(id);
		validarRelacion(datos);
		validarOverride(datos);
		if (!mismoPar(actual, datos) && persistencia.existsByTipoContratoIdAndPrestacionId(
				datos.getTipoContratoId(), datos.getPrestacionId())) {
			throw new DatosInvalidosExcepcion(
					"Ya existe una relación entre ese tipo de contrato y esa prestación");
		}
		aplicarDefaults(datos);
		actual.setTipoContratoId(datos.getTipoContratoId());
		actual.setPrestacionId(datos.getPrestacionId());
		actual.setAplica(datos.getAplicaRaw());
		actual.setObligatoria(datos.getObligatoriaRaw());
		actual.setPorcentajeOverride(datos.getPorcentajeOverride());
		TipoContratoPrestacion guardado = persistencia.guardar(actual);
		notificador.publicar(CambiosNotificador.RECURSO_PRESTACIONES);
		return guardado;
	}

	@Override
	@Transactional
	public void eliminar(Long id) {
		persistencia.obtener(id);
		persistencia.eliminar(id);
		notificador.publicar(CambiosNotificador.RECURSO_PRESTACIONES);
	}

	private void validarRelacion(TipoContratoPrestacion relacion) {
		tipoContratoPersistencia.obtener(relacion.getTipoContratoId());
		prestacionPersistencia.obtener(relacion.getPrestacionId());
	}

	private void validarOverride(TipoContratoPrestacion relacion) {
		BigDecimal override = relacion.getPorcentajeOverride();
		if (override != null && override.signum() < 0) {
			throw new DatosInvalidosExcepcion("El porcentaje override no puede ser negativo");
		}
	}

	private void aplicarDefaults(TipoContratoPrestacion relacion) {
		if (relacion.getAplicaRaw() == null) {
			relacion.setAplica(Boolean.TRUE);
		}
		if (relacion.getObligatoriaRaw() == null) {
			relacion.setObligatoria(Boolean.TRUE);
		}
	}

	private boolean mismoPar(TipoContratoPrestacion actual, TipoContratoPrestacion datos) {
		return Objects.equals(actual.getTipoContratoId(), datos.getTipoContratoId())
				&& Objects.equals(actual.getPrestacionId(), datos.getPrestacionId());
	}
}