package com.art.inventario.puerto.entrada;

import com.art.inventario.aplicacion.dto.ResultadoSimulacionCosto;
import com.art.inventario.aplicacion.dto.SolicitudSimulacionCosto;

/**
 * Use case for the standalone employer-cost simulator (spec R1): a pure
 * calculation over the request payload — no contracts, no persistence, no
 * side effects (R4).
 */
public interface SimuladorCostoCasoDeUso {

	ResultadoSimulacionCosto calcular(SolicitudSimulacionCosto solicitud);
}