import { hoy } from '../../api';

// Pure helpers shared by the purchases page and its modals.
// C6: a purchase IS the supplier invoice (prices, total, payments and balance per document).

export const TIPOS = [
  { valor: 'HERRAMIENTA', etiqueta: 'Herramienta' },
  { valor: 'EPP', etiqueta: 'EPP' },
  { valor: 'CONSUMIBLE', etiqueta: 'Consumible' },
  { valor: 'MATERIAL', etiqueta: 'Material' },
  { valor: 'ROPA', etiqueta: 'Ropa' },
];

export const ESTADOS_PAGO = {
  PENDIENTE: { etiqueta: 'Pendiente', badge: 'rojo' },
  PARCIAL: { etiqueta: 'Parcial', badge: 'amarillo' },
  PAGADA: { etiqueta: 'Pagada', badge: 'verde' },
  SIN_PRECIO: { etiqueta: 'Falta factura', badge: 'neutro' },
};

export const inicialLinea = (tipo = 'HERRAMIENTA') => ({
  tipo,
  productoId: '',
  nombre: '',
  descripcion: '',
  cantidad: '',
  costoUnitario: '',
});

export const inicialCompra = () => ({
  numeroFactura: '',
  fecha: hoy(),
  observacion: '',
  proveedorId: '',
  lineas: [inicialLinea()],
});

export const inicialPago = (saldo = '') => ({ fecha: hoy(), monto: saldo, observacion: '' });

export const inicialDevolucion = () => ({ fecha: hoy(), observacion: '', lineas: [] });

export const filtrosComprasIniciales = { estadoPago: '', proveedorId: '', fecha: '', q: '' };

/** True when a non-clothing line has no product picked yet. */
export const faltaProducto = (lineas) => lineas.some((l) => l.tipo !== 'ROPA' && !l.productoId);

const vacio = (v) => v === '' || v === null || v === undefined;

/** Prices are all-or-nothing: every line priced, or none (purchase without invoice yet). */
export const preciosIncompletos = (lineas) => {
  const con = lineas.filter((l) => !vacio(l.costoUnitario)).length;
  return con > 0 && con < lineas.length;
};

/** Amount in cents of a pesos value typed by the user (null when empty or invalid). */
const aCentavos = (v) => {
  if (vacio(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

/** Live subtotal of a form line, in pesos (null without price). Rounded half-up to the cent. */
export function subtotalLinea(l) {
  const costo = aCentavos(l.costoUnitario);
  const cantidad = Number(l.cantidad);
  if (costo === null || !Number.isFinite(cantidad)) return null;
  return Math.round(cantidad * costo) / 100;
}

/** Live total of the form lines, in pesos (null when no line has a price). */
export function totalLineas(lineas) {
  const subtotales = lineas.map(subtotalLinea).filter((s) => s !== null);
  if (subtotales.length === 0) return null;
  return subtotales.reduce((acc, s) => acc + Math.round(s * 100), 0) / 100;
}

/**
 * Builds the product-name catalog ("TIPO:id" -> nombre) and the inventory value summary
 * from the raw lists loaded by the page.
 */
export function resumirInventario({ compras, herramientas, epp, consumibles, materiales }) {
  const productos = [...(herramientas || []), ...(epp || []), ...(consumibles || []), ...(materiales || [])];
  const catalogo = {};
  (herramientas || []).forEach((p) => { catalogo['HERRAMIENTA:' + p.id] = p.nombre; });
  (epp || []).forEach((p) => { catalogo['EPP:' + p.id] = p.nombre; });
  (consumibles || []).forEach((p) => { catalogo['CONSUMIBLE:' + p.id] = p.nombre; });
  (materiales || []).forEach((p) => { catalogo['MATERIAL:' + p.id] = p.nombre; });
  const total = productos.reduce((acc, p) => acc + (p.stock || 0) * (p.ultimoCosto || 0), 0);
  const sinPrecio = productos.filter((p) => (p.stock || 0) > 0 && p.ultimoCosto == null).length;
  const sinFactura = (compras || []).filter((c) => c.estadoPago === 'SIN_PRECIO').length;
  const porPagar = (compras || []).reduce((acc, c) => acc + Math.round((c.saldo || 0) * 100), 0) / 100;
  return { catalogo, valor: { total, sinPrecio, sinFactura, porPagar } };
}

/** Request body for POST/PUT /api/compras (money in pesos; empty prices are sent as null). */
export function cuerpoCompra(form) {
  return {
    numeroFactura: form.numeroFactura || null,
    fecha: form.fecha,
    observacion: form.observacion,
    proveedorId: form.proveedorId ? Number(form.proveedorId) : null,
    lineas: form.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.tipo === 'ROPA' ? null : Number(l.productoId),
      descripcion: l.tipo === 'ROPA' ? l.descripcion : null,
      cantidad: Number(l.cantidad),
      costoUnitario: vacio(l.costoUnitario) ? null : Number(l.costoUnitario),
    })),
  };
}

/** Edit form for an existing purchase. */
export function formDesdeCompra(item, catalogos) {
  return {
    numeroFactura: item.numeroFactura || '',
    fecha: item.fecha,
    observacion: item.observacion || '',
    proveedorId: item.proveedor ? String(item.proveedor.id) : '',
    lineas: item.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.productoId || '',
      nombre: l.producto?.nombre || catalogos[l.tipo + ':' + l.productoId] || '',
      descripcion: l.descripcion || '',
      cantidad: String(l.cantidad),
      costoUnitario: l.costoUnitario == null ? '' : String(l.costoUnitario),
    })),
  };
}

/** Return form prefilled with the returnable (non-clothing) lines of a purchase. */
export function formDevolucionDesdeCompra(compra, catalogos) {
  return {
    fecha: hoy(),
    observacion: '',
    lineas: (compra.lineas || [])
      .filter((l) => l.tipo !== 'ROPA')
      .map((l) => ({
        tipo: l.tipo,
        productoId: l.productoId,
        descripcion: l.producto?.nombre || catalogos[l.tipo + ':' + l.productoId] || l.descripcion || '',
        cantidadMax: l.cantidad,
        cantidad: '',
      })),
  };
}

/** Lines of the return form with a positive quantity, shaped for the API. */
export function lineasDevolucion(form) {
  return form.lineas
    .filter((l) => Number(l.cantidad) > 0)
    .map((l) => ({
      tipo: l.tipo,
      productoId: l.productoId,
      descripcion: l.descripcion,
      cantidad: Number(l.cantidad),
    }));
}
