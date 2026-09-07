package com.art.inventario.aplicacion;

import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.AsignacionMaterial;
import com.art.inventario.dominio.Material;
import com.art.inventario.dominio.MovimientoMaterial;
import com.art.inventario.excepcion.DatosInvalidosExcepcion;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.puerto.entrada.AsignacionMaterialCasoDeUso;
import com.art.inventario.puerto.entrada.MaterialCasoDeUso;
import com.art.inventario.puerto.salida.AsignacionMaterialPersistencia;
import com.art.inventario.puerto.salida.CambiosNotificador;
import com.art.inventario.puerto.salida.ProyectoPersistencia;

/**
 * Asignaciones de materiales a proyectos (AM-1..AM-7, MA-1). Todo cambio de
 * stock se delega en {@link MaterialCasoDeUso} (registrar/actualizar/eliminar
 * movimiento): &uacute;nico escritor, nunca se toca Material.stock aqu&iacute;.
 * Cada asignaci&oacute;n posee exactamente un EGRESO "Asignaci&oacute;n #id"
 * vinculado por movimientoId (D1); si el movimiento falta (borrado manual) se
 * auto-repara registrando el EGRESO completo (D4/D5). Publica SOLO
 * asignaciones-materiales: los m&eacute;todos de movimiento ya publican
 * materiales + movimientos-materiales (D6).
 */
@Service
public class AsignacionMaterialAplicacion implements AsignacionMaterialCasoDeUso {

	private final AsignacionMaterialPersistencia persistencia;
	private final MaterialCasoDeUso materialCasoDeUso;
	private final ProyectoPersistencia proyectoPersistencia;
	private final CambiosNotificador notificador;

	public AsignacionMaterialAplicacion(AsignacionMaterialPersistencia persistencia,
			MaterialCasoDeUso materialCasoDeUso, ProyectoPersistencia proyectoPersistencia,
			CambiosNotificador notificador) {
		this.persistencia = persistencia;
		this.materialCasoDeUso = materialCasoDeUso;
		this.proyectoPersistencia = proyectoPersistencia;
		this.notificador = notificador;
	}

	@Override
	public List<AsignacionMaterial> listar() {
		return persistencia.listar();
	}

	@Override
	public PaginaResultado<AsignacionMaterial> listarPagina(int pagina, int tamano) {
		return persistencia.listarPagina(PaginaResultado.paginaSegura(pagina), PaginaResultado.tamanoSeguro(tamano));
	}

	@Override
	public PaginaResultado<AsignacionMaterial> listarPagina(ConsultaPaginada consulta) {
		return persistencia.listarPagina(consulta);
	}

	@Override
	public AsignacionMaterial obtener(Long id) {
		return persistencia.obtener(id);
	}

	@Override
	@Transactional
	public AsignacionMaterial crear(AsignacionMaterial asignacion) {
		Long proyectoId = asignacion.getProyecto() == null ? null : asignacion.getProyecto().getId();
		Long materialId = asignacion.getMaterial() == null ? null : asignacion.getMaterial().getId();
		validarProyecto(proyectoId);
		Material material = resolverMaterial(materialId);
		validarCantidad(asignacion.getCantidad());
		validarStock(material, asignacion.getCantidad());
		asignacion.setMaterial(material);
		// Guardar primero permite usar el id en la observación del EGRESO (D3).
		AsignacionMaterial creada = persistencia.guardar(asignacion);
		MovimientoMaterial movimiento = materialCasoDeUso.registrarMovimiento(materialId,
				movimientoEgreso(creada.getCantidad(), creada.getFecha(), observacion(creada.getId())));
		creada.setMovimientoId(movimiento.getId());
		creada = persistencia.guardar(creada);
		notificar();
		return creada;
	}

	@Override
	@Transactional
	public AsignacionMaterial actualizar(Long id, AsignacionMaterial datos) {
		AsignacionMaterial actual = persistencia.obtener(id);
		Long proyectoId = datos.getProyecto() == null ? null : datos.getProyecto().getId();
		Long materialId = datos.getMaterial() == null ? null : datos.getMaterial().getId();
		validarProyecto(proyectoId);
		Material material = resolverMaterial(materialId);
		validarCantidad(datos.getCantidad());
		Long materialAnteriorId = actual.getMaterial() == null ? null : actual.getMaterial().getId();
		String observacion = observacion(actual.getId());
		if (materialAnteriorId != null && materialAnteriorId.equals(materialId)) {
			// Mismo material: el delta lo computa actualizarMovimiento (D4).
			Long movimientoId = actual.getMovimientoId();
			if (movimientoId == null) {
				MovimientoMaterial movimiento = materialCasoDeUso.registrarMovimiento(materialId,
						movimientoEgreso(datos.getCantidad(), datos.getFecha(), observacion));
				actual.setMovimientoId(movimiento.getId());
			} else {
				try {
					materialCasoDeUso.actualizarMovimiento(movimientoId,
							movimientoEgreso(datos.getCantidad(), datos.getFecha(), observacion));
				} catch (NoEncontradoExcepcion e) {
					// Movimiento borrado a mano: auto-reparación registrando el EGRESO completo.
					MovimientoMaterial movimiento = materialCasoDeUso.registrarMovimiento(materialId,
							movimientoEgreso(datos.getCantidad(), datos.getFecha(), observacion));
					actual.setMovimientoId(movimiento.getId());
				}
			}
		} else {
			// Swap de material: EGRESO nuevo primero, restauración del viejo después (D4).
			MovimientoMaterial movimiento = materialCasoDeUso.registrarMovimiento(materialId,
					movimientoEgreso(datos.getCantidad(), datos.getFecha(), observacion));
			Long movimientoViejo = actual.getMovimientoId();
			if (movimientoViejo != null) {
				try {
					materialCasoDeUso.eliminarMovimiento(movimientoViejo);
				} catch (NoEncontradoExcepcion e) {
					// Ya no existía: no hay doble restauración posible.
				}
			}
			actual.setMovimientoId(movimiento.getId());
		}
		actual.setCantidad(datos.getCantidad());
		actual.setFecha(datos.getFecha());
		actual.setObservacion(datos.getObservacion());
		actual.setMaterial(material);
		actual.setProyecto(datos.getProyecto());
		AsignacionMaterial guardada = persistencia.guardar(actual);
		notificar();
		return guardada;
	}

	@Override
	@Transactional
	public void eliminar(Long id) {
		AsignacionMaterial actual = persistencia.obtener(id);
		Long movimientoId = actual.getMovimientoId();
		if (movimientoId != null) {
			try {
				materialCasoDeUso.eliminarMovimiento(movimientoId);
			} catch (NoEncontradoExcepcion e) {
				// Movimiento ya ausente (AM-3): se procede y se limpia el vínculo.
			}
		}
		persistencia.eliminar(id);
		notificar();
	}

	private void notificar() {
		notificador.publicar(CambiosNotificador.RECURSO_ASIGNACIONES_MATERIALES);
	}

	private Material resolverMaterial(Long materialId) {
		if (materialId == null) {
			throw new DatosInvalidosExcepcion("Debe seleccionar un material");
		}
		try {
			return materialCasoDeUso.obtener(materialId);
		} catch (RuntimeException e) {
			throw new DatosInvalidosExcepcion("Material no encontrado");
		}
	}

	private void validarProyecto(Long proyectoId) {
		if (proyectoId == null) {
			throw new DatosInvalidosExcepcion("Debe seleccionar un proyecto");
		}
		try {
			proyectoPersistencia.obtener(proyectoId);
		} catch (RuntimeException e) {
			throw new DatosInvalidosExcepcion("Proyecto no encontrado");
		}
	}

	private void validarCantidad(Integer cantidad) {
		if (cantidad == null || cantidad <= 0) {
			throw new DatosInvalidosExcepcion("La cantidad debe ser mayor a cero");
		}
	}

	/**
	 * Pre-chequeo amigable de disponibilidad (D2). El chequeo definitivo lo hace
	 * registrarMovimiento/actualizarMovimiento dentro de la misma transacci&oacute;n.
	 */
	private void validarStock(Material material, Integer cantidad) {
		int stock = material.getStock() == null ? 0 : material.getStock();
		if (stock < cantidad) {
			throw new DatosInvalidosExcepcion("Stock insuficiente para realizar el egreso");
		}
	}

	private static MovimientoMaterial movimientoEgreso(Integer cantidad, String fecha, String observacion) {
		MovimientoMaterial movimiento = new MovimientoMaterial();
		movimiento.setTipo("EGRESO");
		movimiento.setCantidad(cantidad);
		movimiento.setFecha(fecha);
		movimiento.setObservacion(observacion);
		return movimiento;
	}

	private static String observacion(Long id) {
		return "Asignación #" + id;
	}
}