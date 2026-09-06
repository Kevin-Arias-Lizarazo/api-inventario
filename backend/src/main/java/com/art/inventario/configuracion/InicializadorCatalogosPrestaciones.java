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
		Map<String, TipoContrato> tiposPorNombre = sembrarTipos();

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

	/**
	 * Seeds the contract types keyed by their PR1 {@code codigo} (D4): the codigo
	 * survives the name rename, so an existing row found by codigo (or by its
	 * pre-PR1 legacy {@code nombre}) is renamed IN PLACE keeping its id — persisted
	 * contracts keep resolving (R4). Never overwrites a non-null codigo/categoria
	 * (preserves admin edits). PRACTICAS_LABORALES is soft-dropped (D5): no longer
	 * seeded, deactivated so it disappears from active listings while existing rows
	 * keep their FK.
	 */
	private Map<String, TipoContrato> sembrarTipos() {
		Map<String, TipoContrato> porCodigo = new LinkedHashMap<>();
		Map<String, TipoContrato> porNombre = new LinkedHashMap<>();
		for (TipoContrato t : tipos.listar()) {
			if (t.getCodigo() != null && !t.getCodigo().isBlank()) {
				porCodigo.putIfAbsent(t.getCodigo(), t);
			}
			if (t.getNombre() != null) {
				porNombre.putIfAbsent(t.getNombre(), t);
			}
		}
		Map<String, TipoContrato> tiposPorNombre = new LinkedHashMap<>();
		for (TipoContrato semilla : datosTipos()) {
			TipoContrato existente = porCodigo.get(semilla.getCodigo());
			if (existente == null) {
				// Pre-PR1 rows were keyed by legacy nombre (codigo still null).
				String nombreLegacy = LEGACY_NOMBRES_POR_CODIGO.get(semilla.getCodigo());
				if (nombreLegacy != null) {
					existente = porNombre.get(nombreLegacy);
				}
			}
			if (existente == null) {
				// Idempotent re-run after the rename: the ROADMAP nombre already exists.
				existente = porNombre.get(semilla.getNombre());
			}
			TipoContrato registro;
			if (existente != null) {
				// PR2 in-place rename (D4/R4): same id, ROADMAP nombre; fill only blank
				// codigo/categoria.
				existente.setNombre(semilla.getNombre());
				existente.setDescripcion(semilla.getDescripcion());
				if (existente.getCodigo() == null || existente.getCodigo().isBlank()) {
					existente.setCodigo(semilla.getCodigo());
				}
				if (existente.getCategoria() == null || existente.getCategoria().isBlank()) {
					existente.setCategoria(semilla.getCategoria());
				}
				registro = tipos.guardar(existente);
			} else {
				registro = tipos.guardar(semilla);
			}
			tiposPorNombre.put(registro.getNombre(), registro);
		}

		// D5: PRACTICAS_LABORALES stops being seeded and is deactivated. The row is
		// kept (FK + matrix rows intact); only active tipos are listed afterwards.
		int desactivados = jdbc.update("UPDATE tipos_contrato SET activo = 0 "
				+ "WHERE (codigo = 'PRACTICAS_LABORALES' OR nombre = 'PRACTICAS_LABORALES') AND activo = 1");
		if (desactivados > 0) {
			log.info("InicializadorCatalogosPrestaciones: soft-drop {} tipo(s) PRACTICAS_LABORALES",
					desactivados);
		}
		return tiposPorNombre;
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

		sembrarMatrizPara(tiposPorNombre.get("LABORAL_INDEFINIDO"), laboral, prestacionesPorNombre, true);
		sembrarMatrizPara(tiposPorNombre.get("LABORAL_FIJO"), laboral, prestacionesPorNombre, true);
		sembrarMatrizPara(tiposPorNombre.get("LABORAL_OBRA"), laboral, prestacionesPorNombre, true);
		// Q2: LABORAL_OCASIONAL gets the full laboral matrix.
		sembrarMatrizPara(tiposPorNombre.get("LABORAL_OCASIONAL"), laboral, prestacionesPorNombre, true);
		// D9: the OPS rows are seeded aplica=false — the calculator's short-circuit
		// is the real guarantee; the matrix state mirrors it.
		sembrarMatrizPara(tiposPorNombre.get("PRESTACION_SERVICIOS"), prestacionServicios,
				prestacionesPorNombre, false);
		// D5: PRACTICAS_LABORALES no longer seeded; its matrix rows stay attached.
		sembrarMatrizPara(tiposPorNombre.get("APRENDIZAJE"), aprendizaje, prestacionesPorNombre, true);

		// D9 alignment for pre-PR3 databases: rows inserted before this change were
		// backfilled with aplica=1 (PR1). Flip the OPS rows to aplica=0 once,
		// idempotently, so the matrix reflects the OPS zero-line rule.
		TipoContrato ops = tiposPorNombre.get("PRESTACION_SERVICIOS");
		if (ops != null) {
			int opsActualizados = jdbc.update(
					"UPDATE tipo_contrato_prestacion SET aplica = 0 WHERE tipo_contrato_id = ? "
							+ "AND aplica = 1 AND prestacion_id IN "
							+ "(SELECT id FROM prestaciones WHERE codigo IN ('SALUD_PS','PENSION_PS','ARL_PS'))",
					ops.getId());
			if (opsActualizados > 0) {
				log.info("InicializadorCatalogosPrestaciones: alineadas {} filas OPS de la matriz a aplica=0 (D9)",
						opsActualizados);
			}
		}
	}

	private void sembrarMatrizPara(TipoContrato tipo, List<String> nombresPrestaciones,
			Map<String, Prestacion> prestacionesPorNombre, boolean aplicaPorDefecto) {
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
				relacion.setAplica(Boolean.valueOf(aplicaPorDefecto));
				relacion.setObligatoria(Boolean.TRUE);
				matriz.guardar(relacion);
			}
		}
	}

	/**
	 * Pre-PR1 (and pre-codigo-backfill) rows were keyed by legacy {@code nombre}.
	 * D4: the seed renames them in place keyed by codigo, but must still find them.
	 */
	private static final Map<String, String> LEGACY_NOMBRES_POR_CODIGO = Map.of(
			"LABORAL_INDEFINIDO", "TERMINO_INDEFINIDO",
			"LABORAL_FIJO", "TERMINO_FIJO",
			"LABORAL_OBRA", "OBRA_LABOR");

	private static List<TipoContrato> datosTipos() {
		return List.of(
				tipo("LABORAL_INDEFINIDO", "Contrato laboral a término indefinido", "LABORAL_INDEFINIDO", "LABORAL"),
				tipo("LABORAL_FIJO", "Contrato laboral a término fijo", "LABORAL_FIJO", "LABORAL"),
				tipo("LABORAL_OBRA", "Contrato por obra o labor determinada", "LABORAL_OBRA", "LABORAL"),
				tipo("LABORAL_OCASIONAL", "Contrato ocasional de corta duración", "LABORAL_OCASIONAL", "LABORAL"),
				tipo("PRESTACION_SERVICIOS", "Contrato de prestación de servicios", "PRESTACION_SERVICIOS",
						"PRESTACION_SERVICIOS"),
				tipo("APRENDIZAJE", "Contrato de aprendizaje (SENA)", "APRENDIZAJE", "APRENDIZAJE"));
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