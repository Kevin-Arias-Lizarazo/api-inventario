package com.art.inventario.configuracion;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.dominio.Prestacion;
import com.art.inventario.dominio.TipoContrato;
import com.art.inventario.dominio.TipoContratoPrestacion;
import com.art.inventario.puerto.salida.ParametroLegalPersistencia;
import com.art.inventario.puerto.salida.PrestacionPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPersistencia;
import com.art.inventario.puerto.salida.TipoContratoPrestacionPersistencia;

/**
 * Idempotent seed for the Fase A catalogs: contract types, benefits
 * (prestaciones) grouped by category, the contract-type/benefit matrix and the
 * 2026 legal parameters. Mirrors the insert-if-absent pattern of
 * {@link InicializadorNivelesAcceso}: it only inserts rows whose natural key is
 * missing, so re-runs on an already-seeded database insert nothing.
 * <p>
 * Since PR1 (Fase A.1) the seed also carries the new catalog fields
 * (codigo/categoria on tipos; codigo/categoria/quienPaga/porcentaje/valorBase
 * on prestaciones; umbralAuxilioTransporteSmmlv/exencion on the 2026
 * parameter). For rows that predate the change the seed backfills the new
 * columns via {@code COALESCE} (only fills nulls, never overwrites an existing
 * admin value), and the matrix rows are backfilled with the same
 * {@link JdbcTemplate} pattern as {@link MigracionCantidadFirmada}.
 */
@Component
@Order(2)
public class InicializadorCatalogosPrestaciones implements ApplicationRunner {

	private static final Logger log = LoggerFactory.getLogger(InicializadorCatalogosPrestaciones.class);

	private final TipoContratoPersistencia tipos;
	private final PrestacionPersistencia prestaciones;
	private final TipoContratoPrestacionPersistencia matriz;
	private final ParametroLegalPersistencia parametros;
	private final JdbcTemplate jdbc;

	public InicializadorCatalogosPrestaciones(TipoContratoPersistencia tipos, PrestacionPersistencia prestaciones,
			TipoContratoPrestacionPersistencia matriz, ParametroLegalPersistencia parametros, JdbcTemplate jdbc) {
		this.tipos = tipos;
		this.prestaciones = prestaciones;
		this.matriz = matriz;
		this.parametros = parametros;
		this.jdbc = jdbc;
	}

	@Override
	@Transactional
	public void run(ApplicationArguments args) {
		List<TipoContrato> tiposExistentes = tipos.listar();
		Set<String> nombresTipos = tiposExistentes.stream().map(TipoContrato::getNombre).collect(Collectors.toSet());
		Map<String, TipoContrato> tiposPorNombre = new LinkedHashMap<>();
		for (TipoContrato t : datosTipos()) {
			TipoContrato registro;
			if (nombresTipos.contains(t.getNombre())) {
				registro = tiposExistentes.stream()
						.filter(x -> x.getNombre().equals(t.getNombre()))
						.findFirst()
						.orElse(t);
				// PR1 backfill: fill only the new nullable columns, never overwrite an
				// existing value (preserves admin edits). D2 / D4.
				jdbc.update("UPDATE tipos_contrato SET codigo = COALESCE(codigo, ?), "
						+ "categoria = COALESCE(categoria, ?) WHERE nombre = ?",
						t.getCodigo(), t.getCategoria(), t.getNombre());
			} else {
				registro = tipos.guardar(t);
			}
			tiposPorNombre.put(registro.getNombre(), registro);
		}

		List<Prestacion> prestacionesExistentes = prestaciones.listar();
		Set<String> nombresPrestaciones = prestacionesExistentes.stream()
				.map(Prestacion::getNombre)
				.collect(Collectors.toSet());
		Map<String, Prestacion> prestacionesPorNombre = new LinkedHashMap<>();
		for (Prestacion p : datosPrestaciones()) {
			Prestacion registro;
			if (nombresPrestaciones.contains(p.getNombre())) {
				registro = prestacionesExistentes.stream()
						.filter(x -> x.getNombre().equals(p.getNombre()))
						.findFirst()
						.orElse(p);
				// PR1 backfill: fill only the new nullable columns, never overwrite.
				jdbc.update("UPDATE prestaciones SET codigo = COALESCE(codigo, ?), "
						+ "categoria = COALESCE(categoria, ?), "
						+ "quien_paga = COALESCE(quien_paga, ?), "
						+ "porcentaje = COALESCE(porcentaje, ?), "
						+ "valor_base = COALESCE(valor_base, ?) WHERE nombre = ?",
						p.getCodigo(), p.getCategoria(), p.getQuienPaga(), p.getPorcentaje(), p.getValorBase(),
						p.getNombre());
			} else {
				registro = prestaciones.guardar(p);
			}
			prestacionesPorNombre.put(registro.getNombre(), registro);
		}

		sembrarMatriz(tiposPorNombre, prestacionesPorNombre);

		// PR1 backfill for legacy matrix rows: null means "applies by default" (D1),
		// so every row created before this change keeps behaving as before.
		int matrizBackfilled = jdbc.update(
				"UPDATE tipo_contrato_prestacion SET aplica = 1, obligatoria = 1 WHERE aplica IS NULL");
		if (matrizBackfilled > 0) {
			log.info("InicializadorCatalogosPrestaciones: backfilled {} matrix rows with aplica/obligatoria",
					matrizBackfilled);
		}

		if (!parametros.existeAnio(2026)) {
			parametros.guardar(parametro2026());
		} else {
			// PR1 backfill: fill only null new columns on the existing 2026 row.
			ParametroLegal semilla = parametro2026();
			int parametrosBackfilled = jdbc.update(
					"UPDATE parametros_legales SET umbral_auxilio_transporte_smmlv = "
							+ "COALESCE(umbral_auxilio_transporte_smmlv, ?), "
							+ "exencion_parafiscales_trabajadores = COALESCE(exencion_parafiscales_trabajadores, ?) "
							+ "WHERE anio = 2026",
					semilla.getUmbralAuxilioTransporteSmmlv(), semilla.getExencionParafiscalesTrabajadores());
			if (parametrosBackfilled > 0) {
				log.info("InicializadorCatalogosPrestaciones: backfilled {} parametro(s) 2026 with new fields",
						parametrosBackfilled);
			}
		}
	}

	private void sembrarMatriz(Map<String, TipoContrato> tiposPorNombre,
			Map<String, Prestacion> prestacionesPorNombre) {
		List<String> laboral = List.of(
				"Salud", "Pensión", "ARL", "Caja de Compensación", "SENA", "ICBF",
				"Dotación", "Auxilio de Transporte", "Prima de Servicios",
				"Cesantías", "Intereses sobre Cesantías", "Vacaciones");
		List<String> prestacionServicios = List.of(
				"Salud (P.S.)", "Pensión (P.S.)", "ARL (P.S.)");
		List<String> aprendizaje = List.of(
				"Salud (Aprendizaje)", "ARL (Aprendizaje)");

		sembrarMatrizPara(tiposPorNombre.get("TERMINO_INDEFINIDO"), laboral, prestacionesPorNombre);
		sembrarMatrizPara(tiposPorNombre.get("TERMINO_FIJO"), laboral, prestacionesPorNombre);
		sembrarMatrizPara(tiposPorNombre.get("OBRA_LABOR"), laboral, prestacionesPorNombre);
		sembrarMatrizPara(tiposPorNombre.get("PRESTACION_SERVICIOS"), prestacionServicios, prestacionesPorNombre);
		sembrarMatrizPara(tiposPorNombre.get("APRENDIZAJE"), aprendizaje, prestacionesPorNombre);
		sembrarMatrizPara(tiposPorNombre.get("PRACTICAS_LABORALES"), aprendizaje, prestacionesPorNombre);
	}

	private void sembrarMatrizPara(TipoContrato tipo, List<String> nombresPrestaciones,
			Map<String, Prestacion> prestacionesPorNombre) {
		if (tipo == null) {
			return;
		}
		Set<Long> yaExistentes = matriz.listarPorTipoContrato(tipo.getId()).stream()
				.map(TipoContratoPrestacion::getPrestacionId)
				.collect(Collectors.toSet());
		for (String nombre : nombresPrestaciones) {
			Prestacion p = prestacionesPorNombre.get(nombre);
			if (p != null && !yaExistentes.contains(p.getId())) {
				TipoContratoPrestacion relacion = new TipoContratoPrestacion(tipo.getId(), p.getId());
				relacion.setAplica(Boolean.TRUE);
				relacion.setObligatoria(Boolean.TRUE);
				matriz.guardar(relacion);
			}
		}
	}

	private static List<TipoContrato> datosTipos() {
		return List.of(
				tipo("TERMINO_INDEFINIDO", "Contrato laboral a término indefinido", "LABORAL_INDEFINIDO", "LABORAL"),
				tipo("TERMINO_FIJO", "Contrato laboral a término fijo", "LABORAL_FIJO", "LABORAL"),
				tipo("OBRA_LABOR", "Contrato por obra o labor determinada", "LABORAL_OBRA", "LABORAL"),
				tipo("PRESTACION_SERVICIOS", "Contrato de prestación de servicios", "PRESTACION_SERVICIOS",
						"PRESTACION_SERVICIOS"),
				tipo("APRENDIZAJE", "Contrato de aprendizaje (SENA)", "APRENDIZAJE", "APRENDIZAJE"),
				tipo("PRACTICAS_LABORALES", "Prácticas laborales / pasantía", "PRACTICAS_LABORALES", "APRENDIZAJE"));
	}

	private static TipoContrato tipo(String nombre, String descripcion, String codigo, String categoria) {
		TipoContrato t = new TipoContrato(nombre, descripcion, true);
		t.setCodigo(codigo);
		t.setCategoria(categoria);
		return t;
	}

	private static List<Prestacion> datosPrestaciones() {
		return List.of(
				prestacion("Salud", Prestacion.TIPO_LABORAL, "SALUD", Prestacion.CAT_SEGURIDAD_SOCIAL,
						Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Pensión", Prestacion.TIPO_LABORAL, "PENSION", Prestacion.CAT_SEGURIDAD_SOCIAL,
						Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("ARL", Prestacion.TIPO_LABORAL, "ARL", Prestacion.CAT_SEGURIDAD_SOCIAL,
						Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Caja de Compensación", Prestacion.TIPO_LABORAL, "CAJA_COMPENSACION",
						Prestacion.CAT_PARAFISCAL, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("SENA", Prestacion.TIPO_LABORAL, "SENA", Prestacion.CAT_PARAFISCAL,
						Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("ICBF", Prestacion.TIPO_LABORAL, "ICBF", Prestacion.CAT_PARAFISCAL,
						Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Dotación", Prestacion.TIPO_LABORAL, "DOTACION", Prestacion.CAT_PRESTACION,
						Prestacion.PAGA_EMPLEADOR, null, new BigDecimal("90000")),
				prestacion("Auxilio de Transporte", Prestacion.TIPO_LABORAL, "AUXILIO_TRANSPORTE",
						Prestacion.CAT_PRESTACION, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Prima de Servicios", Prestacion.TIPO_LABORAL, "PRIMA_SERVICIOS",
						Prestacion.CAT_PRESTACION, Prestacion.PAGA_EMPLEADOR, new BigDecimal("8.33"), null),
				prestacion("Cesantías", Prestacion.TIPO_LABORAL, "CESANTIAS",
						Prestacion.CAT_PRESTACION, Prestacion.PAGA_EMPLEADOR, new BigDecimal("8.33"), null),
				prestacion("Intereses sobre Cesantías", Prestacion.TIPO_LABORAL, "INTERESES_CESANTIAS",
						Prestacion.CAT_PRESTACION, Prestacion.PAGA_EMPLEADOR, new BigDecimal("1"), null),
				prestacion("Vacaciones", Prestacion.TIPO_LABORAL, "VACACIONES",
						Prestacion.CAT_PRESTACION, Prestacion.PAGA_EMPLEADOR, new BigDecimal("4.17"), null),
				prestacion("Salud (P.S.)", Prestacion.TIPO_PRESTACION_SERVICIOS, "SALUD_PS",
						Prestacion.CAT_SEGURIDAD_SOCIAL, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Pensión (P.S.)", Prestacion.TIPO_PRESTACION_SERVICIOS, "PENSION_PS",
						Prestacion.CAT_SEGURIDAD_SOCIAL, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("ARL (P.S.)", Prestacion.TIPO_PRESTACION_SERVICIOS, "ARL_PS",
						Prestacion.CAT_SEGURIDAD_SOCIAL, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("Salud (Aprendizaje)", Prestacion.TIPO_APRENDIZAJE, "SALUD_APRENDIZAJE",
						Prestacion.CAT_SEGURIDAD_SOCIAL, Prestacion.PAGA_EMPLEADOR, null, null),
				prestacion("ARL (Aprendizaje)", Prestacion.TIPO_APRENDIZAJE, "ARL_APRENDIZAJE",
						Prestacion.CAT_SEGURIDAD_SOCIAL, Prestacion.PAGA_EMPLEADOR, null, null));
	}

	private static Prestacion prestacion(String nombre, String tipo, String codigo, String categoria,
			String quienPaga, BigDecimal porcentaje, BigDecimal valorBase) {
		Prestacion p = new Prestacion(nombre, tipo, true, true);
		p.setCodigo(codigo);
		p.setCategoria(categoria);
		p.setQuienPaga(quienPaga);
		p.setPorcentaje(porcentaje);
		p.setValorBase(valorBase);
		return p;
	}

	private static ParametroLegal parametro2026() {
		ParametroLegal p = new ParametroLegal();
		p.setAnio(2026);
		p.setSmlmv(new BigDecimal("1520000"));
		p.setAuxilioTransporte(new BigDecimal("200000"));
		p.setPorcentajeSalud(new BigDecimal("8.5"));
		p.setPorcentajePension(new BigDecimal("12"));
		p.setPorcentajeArl(new BigDecimal("0.522"));
		p.setPorcentajeCaja(new BigDecimal("4"));
		p.setPorcentajeSena(new BigDecimal("2"));
		p.setPorcentajeIcbf(new BigDecimal("3"));
		p.setUmbralAuxilioTransporteSmmlv(new BigDecimal("2"));
		p.setExencionParafiscalesTrabajadores(Boolean.FALSE);
		return p;
	}
}