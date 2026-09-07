package com.art.inventario.persistencia.adaptador;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import com.art.inventario.aplicacion.dto.ConsultaPaginada;
import com.art.inventario.aplicacion.dto.PaginaResultado;
import com.art.inventario.dominio.AsignacionMaterial;
import com.art.inventario.excepcion.NoEncontradoExcepcion;
import com.art.inventario.persistencia.Mapeador;
import com.art.inventario.persistencia.consulta.AsignacionMaterialConsultaJpa;
import com.art.inventario.persistencia.consulta.Especificaciones;
import com.art.inventario.persistencia.consulta.Especificaciones.CampoFiltro;
import com.art.inventario.persistencia.consulta.Especificaciones.TipoFiltro;
import com.art.inventario.persistencia.consulta.MaterialConsultaJpa;
import com.art.inventario.persistencia.consulta.ProyectoConsultaJpa;
import com.art.inventario.persistencia.entidad.EntidadAsignacionMaterial;
import com.art.inventario.persistencia.entidad.EntidadMaterial;
import com.art.inventario.persistencia.entidad.EntidadProyecto;
import com.art.inventario.puerto.salida.AsignacionMaterialPersistencia;

@Repository
@Transactional(readOnly = true)
public class AsignacionMaterialPersistenciaJpa implements AsignacionMaterialPersistencia {

	private static final Map<String, CampoFiltro> CAMPOS = Map.of(
			"materialId", new CampoFiltro("material.id", TipoFiltro.ID),
			"proyectoId", new CampoFiltro("proyecto.id", TipoFiltro.ID),
			"fecha", new CampoFiltro("fecha", TipoFiltro.FECHA));

	private static final List<String> BUSCABLES = List.of("observacion");

	private static final Set<String> ORDENABLES = Set.of("id", "fecha", "proyecto.nombre");

	private final AsignacionMaterialConsultaJpa consulta;
	private final MaterialConsultaJpa materialConsulta;
	private final ProyectoConsultaJpa proyectoConsulta;

	public AsignacionMaterialPersistenciaJpa(AsignacionMaterialConsultaJpa consulta,
			MaterialConsultaJpa materialConsulta, ProyectoConsultaJpa proyectoConsulta) {
		this.consulta = consulta;
		this.materialConsulta = materialConsulta;
		this.proyectoConsulta = proyectoConsulta;
	}

	@Override
	public List<AsignacionMaterial> listar() {
		return Mapeador.aDominioAsignacionesMateriales(consulta.findAll());
	}

	@Override
	public PaginaResultado<AsignacionMaterial> listarPagina(int pagina, int tamano) {
		Page<EntidadAsignacionMaterial> page = consulta.findAll(PageRequest.of(pagina, tamano));
		List<AsignacionMaterial> contenido = page.getContent().stream().map(Mapeador::aDominio).toList();
		return new PaginaResultado<>(contenido, pagina, tamano, page.getTotalElements(), page.getTotalPages());
	}

	@Override
	public PaginaResultado<AsignacionMaterial> listarPagina(ConsultaPaginada consultaPaginada) {
		Specification<EntidadAsignacionMaterial> spec = Especificaciones.<EntidadAsignacionMaterial>filtrar(
				consultaPaginada, CAMPOS, BUSCABLES);
		Sort sort = Especificaciones.ordenar(consultaPaginada, ORDENABLES, "id");
		Page<EntidadAsignacionMaterial> page = consulta.findAll(spec,
				PageRequest.of(consultaPaginada.getPagina(), consultaPaginada.getTamano(), sort));
		List<AsignacionMaterial> contenido = page.getContent().stream().map(Mapeador::aDominio).toList();
		return new PaginaResultado<>(contenido, consultaPaginada.getPagina(), consultaPaginada.getTamano(),
				page.getTotalElements(), page.getTotalPages());
	}

	@Override
	public AsignacionMaterial obtener(Long id) {
		return consulta.findById(id)
				.map(Mapeador::aDominio)
				.orElseThrow(() -> new NoEncontradoExcepcion("Asignación no encontrada"));
	}

	@Override
	@Transactional
	public AsignacionMaterial guardar(AsignacionMaterial asignacion) {
		EntidadMaterial material = resolverMaterial(
				asignacion.getMaterial() == null ? null : asignacion.getMaterial().getId());
		EntidadProyecto proyecto = resolverProyecto(
				asignacion.getProyecto() == null ? null : asignacion.getProyecto().getId());
		return Mapeador.aDominio(consulta.save(Mapeador.aEntidad(asignacion, material, proyecto)));
	}

	@Override
	@Transactional
	public void eliminar(Long id) {
		if (!consulta.existsById(id)) {
			throw new NoEncontradoExcepcion("Asignación no encontrada");
		}
		consulta.deleteById(id);
	}

	private EntidadMaterial resolverMaterial(Long materialId) {
		if (materialId == null) {
			return null;
		}
		return materialConsulta.findById(materialId)
				.orElseThrow(() -> new NoEncontradoExcepcion("Material no encontrado"));
	}

	private EntidadProyecto resolverProyecto(Long proyectoId) {
		if (proyectoId == null) {
			return null;
		}
		return proyectoConsulta.findById(proyectoId)
				.orElseThrow(() -> new NoEncontradoExcepcion("Proyecto no encontrado"));
	}
}