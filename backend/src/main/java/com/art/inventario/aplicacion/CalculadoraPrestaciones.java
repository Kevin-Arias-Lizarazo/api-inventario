package com.art.inventario.aplicacion;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.art.inventario.dominio.Contrato;
import com.art.inventario.dominio.ContratoPrestacionCalculada;
import com.art.inventario.dominio.ContextoCalculo;
import com.art.inventario.dominio.LineaMatriz;
import com.art.inventario.dominio.ParametroLegal;
import com.art.inventario.dominio.TipoContrato;

/**
 * Pure calculation engine for contract benefits (prestaciones). It has NO Spring
 * dependencies so it can be unit-tested in isolation.
 *
 * <p>PR3 (R6/R7): the engine is catalog-driven. Its single input is a
 * {@link ContextoCalculo} pre-assembled by {@link ContratoAplicacion}: the
 * contract type, the detailed matrix lines for that type, and the legal
 * parameter snapshot. The line set is driven by matrix rows where
 * {@code aplica} is true (minus codigo rules), and each line's math comes from
 * {@code prestaciones.{porcentaje,valorBase,quienPaga,obligatoria}} with the
 * matrix {@code porcentajeOverride} taking precedence; {@code parametros_legales}
 * supplies SMLMV/auxilio/ARL/umbral/exencion (D7 params not consumed yet).
 * Null catalog values fall back to the legacy constants map (R6).
 *
 * <ul>
 * <li><b>PRESTACION_SERVICIOS</b> (OPS): generates zero calculated lines.
 * {@code aplicaCalculo} remains true so recalculation completes without error,
 * but the result is always an empty list — the contractor's social-security
 * contributions are their own responsibility, outside the employer's
 * calculation scope (D9, belt-and-suspenders on top of the seeded
 * {@code aplica=false} matrix rows).</li>
 * <li><b>APRENDIZAJE</b>: health always (100% employer) + ARL only during the
 * practical phase (D10 codigo rule; base = the apprentice stipend, the
 * contract's monthly remuneration).</li>
 * </ul>
 *
 * <p>Line ordering is a frozen codigo precedence map (D8), not matrix row id
 * order: existing databases inserted matrix rows in seed-list order which
 * differs from the calculator's historical output order. Unknown codigos are
 * appended sorted by nombre.
 */
public final class CalculadoraPrestaciones {

	public static final String QUIEN_PAGA_EMPLEADOR = "EMPLEADOR";
	public static final String QUIEN_PAGA_CONTRATISTA = "CONTRATISTA";

	// D8: frozen codigo precedence map — reproduces the historical output order
	// (Prima first, then Cesantías, ..., Salud/Pensión/ARL, ..., SENA; Aprendizaje
	// lines last) regardless of matrix row id order or seed-list order.
	private static final List<String> ORDEN_LINEAS = List.of(
			"PRIMA_SERVICIOS", "CESANTIAS", "INTERESES_CESANTIAS", "VACACIONES",
			"DOTACION", "AUXILIO_TRANSPORTE",
			"SALUD", "PENSION", "ARL",
			"CAJA_COMPENSACION", "ICBF", "SENA",
			"SALUD_APRENDIZAJE", "ARL_APRENDIZAJE");

	// R6 legacy fallback: codigo -> percentage used when no catalog value
	// (prestacion.porcentaje) and no param binding is present. Matches the
	// pre-PR3 hardcoded constants.
	private static final Map<String, BigDecimal> LEGACY_PORCENTAJE_POR_CODIGO;
	static {
		Map<String, BigDecimal> m = new HashMap<>();
		m.put("PRIMA_SERVICIOS", new BigDecimal("8.33"));
		m.put("CESANTIAS", new BigDecimal("8.33"));
		m.put("INTERESES_CESANTIAS", new BigDecimal("1"));
		m.put("VACACIONES", new BigDecimal("4.17"));
		LEGACY_PORCENTAJE_POR_CODIGO = Map.copyOf(m);
	}

	private static final int ESCALA = 2;

	/**
	 * Computes the list of calculated-benefit snapshot lines for a contract.
	 *
	 * @param contexto            matrix lines + tipo + legal params (D12)
	 * @param remuneracionMensual the contract's monthly remuneration
	 * @param faseAprendizaje     the learning-contract phase (LECTIVA/PRACTICA)
	 * @return the computed lines (never null)
	 */
	public List<ContratoPrestacionCalculada> calcular(ContextoCalculo contexto,
			BigDecimal remuneracionMensual, String faseAprendizaje) {
		List<ContratoPrestacionCalculada> lineas = new ArrayList<>();
		if (contexto == null || contexto.getTipoContrato() == null
				|| contexto.getParametros() == null || remuneracionMensual == null) {
			return lineas;
		}
		Categoria categoria = categoriaDe(contexto.getTipoContrato());
		// OPS short-circuit (D9): PRESTACION_SERVICIOS never generates lines. Kept
		// as belt-and-suspenders on top of the seeded aplica=false matrix rows.
		if (categoria == Categoria.PRESTACION_SERVICIOS) {
			return lineas;
		}
		// Unrecognized categories (DESCONOCIDO) keep producing nothing, matching
		// the pre-PR3 switch which had no case for them.
		if (categoria == Categoria.DESCONOCIDO) {
			return lineas;
		}
		contexto.getLineas().stream()
				.filter(l -> l != null && l.isAplica())
				.filter(l -> codigoAplica(l, faseAprendizaje))
				.sorted(ordenLineas())
				.forEach(l -> {
					ContratoPrestacionCalculada calculada = calcularLinea(l, remuneracionMensual,
							contexto.getParametros());
					if (calculada != null) {
						lineas.add(calculada);
					}
				});
		return lineas;
	}

	public boolean aplicaCalculo(TipoContrato tipoContrato) {
		return tipoContrato != null && categoriaDe(tipoContrato) != Categoria.DESCONOCIDO;
	}

	/**
	 * Codigo rules on top of the matrix line set (design Data Flow): ARL_APRENDIZAJE
	 * is emitted only during the practical phase (D10). The phase is a contract
	 * attribute, not a tipo attribute, so it is modeled as a code rule keyed by
	 * codigo instead of a matrix dimension.
	 */
	private boolean codigoAplica(LineaMatriz l, String faseAprendizaje) {
		return !("ARL_APRENDIZAJE".equals(l.getCodigo())
				&& !Contrato.FASE_PRACTICA.equals(faseAprendizaje));
	}

	private Comparator<LineaMatriz> ordenLineas() {
		return Comparator
				.comparingInt((LineaMatriz l) -> {
					int i = ORDEN_LINEAS.indexOf(l.getCodigo());
					return i < 0 ? Integer.MAX_VALUE : i;
				})
				.thenComparing(l -> l.getNombre() == null ? "" : l.getNombre());
	}

	/**
	 * Computes a single line from its matrix row + prestacion detail (R6):
	 * {@code porcentaje = override ?? paramBinding(codigo) ?? prestacion.porcentaje
	 * ?? legacyConstant(codigo)}; {@code valorBase != null} (or the auxilio codigo)
	 * produces a fixed-value line instead of a percentage line over the
	 * remuneration. Returns null (line skipped) when no value source exists.
	 */
	private ContratoPrestacionCalculada calcularLinea(LineaMatriz l, BigDecimal remuneracion,
			ParametroLegal p) {
		String concepto = l.getNombre();
		String tipo = l.getTipo();
		String quienPaga = l.getQuienPaga() == null || l.getQuienPaga().isBlank()
				? QUIEN_PAGA_EMPLEADOR
				: l.getQuienPaga();
		boolean obligatoria = l.isObligatoria();

		// D6: AUXILIO_TRANSPORTE reads params.auxilioTransporte as a fixed value.
		if ("AUXILIO_TRANSPORTE".equals(l.getCodigo())) {
			return valorFijo(concepto, tipo, quienPaga, valorNoNulo(p.getAuxilioTransporte()), obligatoria);
		}
		if (l.getValorBase() != null) {
			return valorFijo(concepto, tipo, quienPaga, l.getValorBase(), obligatoria);
		}
		BigDecimal porcentaje = resolverPorcentaje(l, p);
		if (porcentaje == null) {
			// Defensive skip: no override, no param binding, no catalog percentage,
			// no legacy constant → the line cannot be computed.
			return null;
		}
		return construir(concepto, tipo, quienPaga, remuneracion, porcentaje, obligatoria);
	}

	private BigDecimal resolverPorcentaje(LineaMatriz l, ParametroLegal p) {
		if (l.getPorcentajeOverride() != null) {
			return l.getPorcentajeOverride();
		}
		BigDecimal param = porcentajeParametro(l.getCodigo(), p);
		if (param != null) {
			return param;
		}
		if (l.getPorcentaje() != null) {
			return l.getPorcentaje();
		}
		return LEGACY_PORCENTAJE_POR_CODIGO.get(l.getCodigo());
	}

	/**
	 * D6: param-bound codigos read their percentage from parametros_legales.
	 */
	private BigDecimal porcentajeParametro(String codigo, ParametroLegal p) {
		return switch (codigo) {
		case "SALUD", "SALUD_APRENDIZAJE" -> p.getPorcentajeSalud();
		case "PENSION" -> p.getPorcentajePension();
		case "ARL", "ARL_APRENDIZAJE" -> p.getPorcentajeArl();
		case "CAJA_COMPENSACION" -> p.getPorcentajeCaja();
		case "SENA" -> p.getPorcentajeSena();
		case "ICBF" -> p.getPorcentajeIcbf();
		default -> null;
		};
	}

	private ContratoPrestacionCalculada valorFijo(String concepto, String tipo, String quienPaga,
			BigDecimal valor, boolean obligatoria) {
		ContratoPrestacionCalculada c = new ContratoPrestacionCalculada();
		c.setConcepto(concepto);
		c.setTipo(tipo);
		c.setQuienPaga(quienPaga);
		c.setValorMensual(redondear(valor));
		c.setValorAnual(redondear(valor.multiply(BigDecimal.valueOf(12))));
		c.setObligatoria(obligatoria);
		return c;
	}

	private ContratoPrestacionCalculada construir(String concepto, String tipo, String quienPaga,
			BigDecimal base, BigDecimal porcentaje, boolean obligatoria) {
		ContratoPrestacionCalculada c = new ContratoPrestacionCalculada();
		c.setConcepto(concepto);
		c.setTipo(tipo);
		c.setQuienPaga(quienPaga);
		c.setBase(redondear(base));
		c.setPorcentaje(porcentaje);
		BigDecimal mensual = base.multiply(porcentaje).divide(BigDecimal.valueOf(100), ESCALA, RoundingMode.HALF_UP);
		c.setValorMensual(mensual);
		c.setValorAnual(mensual.multiply(BigDecimal.valueOf(12)));
		c.setObligatoria(obligatoria);
		return c;
	}

	private enum Categoria {
		LABORAL, PRESTACION_SERVICIOS, APRENDIZAJE, DESCONOCIDO
	}

	/**
	 * Resolves the category of a contract type (R3). The {@code tipos_contrato}
	 * {@code categoria} column is the single source of truth: a non-blank value
	 * always wins. Legacy rows created before the catalog column carry a null/blank
	 * {@code categoria} and fall back to the name mapping — both the pre-codigo
	 * names (TERMINO_*, OBRA_LABOR, PRACTICAS_LABORALES) and the PR2 ROADMAP names
	 * keep categorizing identically.
	 */
	private Categoria categoriaDe(TipoContrato tipo) {
		if (tipo == null) {
			return Categoria.DESCONOCIDO;
		}
		String categoria = tipo.getCategoria();
		if (categoria != null && !categoria.isBlank()) {
			return switch (categoria) {
			case "LABORAL" -> Categoria.LABORAL;
			case "PRESTACION_SERVICIOS" -> Categoria.PRESTACION_SERVICIOS;
			case "APRENDIZAJE" -> Categoria.APRENDIZAJE;
			default -> Categoria.DESCONOCIDO;
			};
		}
		String nombre = tipo.getNombre();
		if (nombre == null) {
			return Categoria.DESCONOCIDO;
		}
		return switch (nombre) {
		case "TERMINO_INDEFINIDO", "TERMINO_FIJO", "OBRA_LABOR",
				"LABORAL_INDEFINIDO", "LABORAL_FIJO", "LABORAL_OBRA", "LABORAL_OCASIONAL" -> Categoria.LABORAL;
		case "PRESTACION_SERVICIOS" -> Categoria.PRESTACION_SERVICIOS;
		case "APRENDIZAJE", "PRACTICAS_LABORALES" -> Categoria.APRENDIZAJE;
		default -> Categoria.DESCONOCIDO;
		};
	}

	private static BigDecimal valorNoNulo(BigDecimal valor) {
		return valor == null ? BigDecimal.ZERO : valor;
	}

	private static BigDecimal redondear(BigDecimal valor) {
		return valor.setScale(ESCALA, RoundingMode.HALF_UP);
	}
}