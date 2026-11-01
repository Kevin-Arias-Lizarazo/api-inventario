// Pure helpers and labels for the barcode scanning page.

export const CLAVE_BUFFER = 'escaneo-lotes-v1';

export const ETIQUETA_TIPO = {
  ASIGNACION: 'Asignación',
  DEVOLUCION: 'Devolución',
};

export const MOTIVO_ETIQUETA = {
  ITEM_NO_REGISTRADO: 'Ítem no registrado',
  STOCK_INSUFICIENTE: 'Stock insuficiente',
  SIN_DISPONIBILIDAD: 'Sin disponibilidad',
  CONTRATO_INACTIVO: 'Contrato inactivo',
  PROYECTO_INACTIVO: 'Proyecto inactivo',
  TIPO_CRUZADO: 'Tipo cruzado',
  DESTINO_NO_REGISTRADO: 'Destino no registrado',
  CANTIDAD_INVALIDA: 'Cantidad inválida',
  EXCESO_DEVOLUCION: 'Exceso de devolución',
  ASIGNACION_REMAP_INVALIDA: 'Cuadre de devolución inválido',
  ERROR_INTERNO: 'Error interno',
};

export const ETIQUETA_ESTADO = {
  cerrado: 'Listo para confirmar',
  pendiente: 'Pendiente de acomodar',
  error: 'Error al confirmar',
};

/** Error reasons that can be solved by adding stock manually. */
export const MOTIVOS_STOCK = ['STOCK_INSUFICIENTE', 'SIN_DISPONIBILIDAD'];

let contadorId = 0;
export function nuevoId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  contadorId += 1;
  return `lote-${Date.now()}-${contadorId}`;
}

export const tipoDeCodigo = (codigo) => (codigo.startsWith('C') ? 'CONSUMIBLE' : 'HERRAMIENTA');

/** State a lot gets when it is closed: blocked while it has unregistered items. */
export const estadoCierre = (lote) =>
  lote && lote.pendientes && lote.pendientes.length > 0 ? 'pendiente' : 'cerrado';

/** Backend errors of a failed lot (empty when it has no result or succeeded). */
export const erroresDe = (lote) => (lote.resultado && !lote.resultado.ok ? lote.resultado.errores || [] : []);

/** Request payload for POST /api/escaneos/lote. */
export function loteAPayload(lote) {
  return {
    tipo: lote.tipo,
    destinoCodigo: lote.destinoCodigo,
    items: Object.entries(lote.items).map(([codigo, cantidad]) => {
      const asignaciones = lote.cuadrar?.[codigo];
      return asignaciones && asignaciones.length > 0 ? { codigo, cantidad, asignaciones } : { codigo, cantidad };
    }),
  };
}

/** New empty lot for a destination. */
export function nuevoLote(tipo, destinoCodigo) {
  return {
    id: nuevoId(),
    tipo,
    destinoCodigo,
    items: {},
    estado: 'abierto',
    pendientes: [],
    resultado: null,
    cuadrar: {},
  };
}

/**
 * Cross-type guard (R-EU-2): returns the error text when the scanned letter does not belong
 * in the lot, or null when it is accepted.
 */
export function errorTipoCruzado(lote, letra) {
  if (lote.tipo === 'DEVOLUCION' && letra !== 'H') {
    return 'En una devolución solo se escanean herramientas (H#).';
  }
  if (lote.tipo === 'ASIGNACION') {
    const esperada = lote.destinoCodigo.startsWith('E') ? 'H' : 'C';
    if (letra !== esperada) {
      return esperada === 'H'
        ? 'En este lote se escanean herramientas (H#); los consumibles (C#) no corresponden.'
        : 'En este lote se escanean consumibles (C#); las herramientas (H#) no corresponden.';
    }
  }
  return null;
}

/** Adds one unit of an unregistered code and marks the lot as pending (R-EU-3). */
export function agregarPendiente(l, codigo) {
  const yaPendiente = (l.pendientes || []).some((p) => p.codigo === codigo);
  return {
    ...l,
    items: { ...l.items, [codigo]: (l.items[codigo] || 0) + 1 },
    estado: 'pendiente',
    pendientes: yaPendiente
      ? l.pendientes
      : [...(l.pendientes || []), { codigo, motivo: 'ITEM_NO_REGISTRADO', mensaje: `Ítem no registrado: ${codigo}` }],
  };
}

/** Removes a resolved pending code; `estadoLibre` is the state when nothing is pending anymore. */
export function quitarPendiente(l, codigo, estadoLibre) {
  const pendientes = (l.pendientes || []).filter((p) => p.codigo !== codigo);
  return { ...l, pendientes, estado: pendientes.length === 0 ? estadoLibre : 'pendiente' };
}

/** Lot after a failed confirmation result. */
export function loteConResultado(original, r) {
  const pendientes = r.pendientes || [];
  return {
    ...original,
    estado: pendientes.length > 0 ? 'pendiente' : 'error',
    resultado: r,
    pendientes: pendientes.map((p) => ({ codigo: p.codigo, motivo: p.motivo, mensaje: p.mensaje })),
  };
}

/** Open tool assignments of an employee for one tool code (used to balance returns). */
export function asignacionesAbiertas(asignaciones, empleado, codigo) {
  return (asignaciones || []).filter(
    (a) => empleado && a.empleado?.id === empleado.id && a.herramienta?.codigo === codigo && (a.cantidad ?? 0) > 0
  );
}

/** Destinations matching the free-text filter by name or code. */
export function filtrarDestinos(lista, filtro) {
  const f = filtro.trim().toLowerCase();
  if (!f) return lista;
  return lista.filter(
    (x) => (x.nombre || '').toLowerCase().includes(f) || (x.codigo || '').toLowerCase().includes(f)
  );
}
