import { hoy } from '../../api';

// Pure helpers shared by the purchases page and its modals.

export const TIPOS = [
  { valor: 'HERRAMIENTA', etiqueta: 'Herramienta' },
  { valor: 'EPP', etiqueta: 'EPP' },
  { valor: 'CONSUMIBLE', etiqueta: 'Consumible' },
  { valor: 'MATERIAL', etiqueta: 'Material' },
  { valor: 'ROPA', etiqueta: 'Ropa' },
];

export const proveedorObj = (id) => (id ? { id: Number(id) } : null);

export const inicialLinea = (tipo = 'HERRAMIENTA') => ({
  tipo,
  productoId: '',
  nombre: '',
  descripcion: '',
  cantidad: '',
  costoUnitario: '',
});

export const inicialCompra = () => ({ fecha: hoy(), observacion: '', proveedorId: '', lineas: [inicialLinea()] });

export const inicialFactura = () => ({
  numero: '',
  fecha: hoy(),
  observacion: '',
  proveedorId: '',
  crearCompra: false,
  compraId: '',
  lineas: [inicialLinea()],
});

export const inicialDevolucion = () => ({ fecha: hoy(), observacion: '', lineas: [] });

export const filtrosComprasIniciales = { facturada: '', proveedorId: '', fecha: '', q: '' };
export const filtrosFacturasIniciales = { estadoPago: '', proveedorId: '', fecha: '', q: '' };

/** True when a non-clothing line has no product picked yet. */
export const faltaProducto = (lineas) => lineas.some((l) => l.tipo !== 'ROPA' && !l.productoId);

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
  const sinFacturar = (compras || []).filter((c) => !c.facturaId).length;
  return { catalogo, valor: { total, sinPrecio, sinFacturar } };
}

/** Request body for POST/PUT /api/compras. */
export function cuerpoCompra(form) {
  return {
    fecha: form.fecha,
    observacion: form.observacion,
    proveedor: proveedorObj(form.proveedorId),
    lineas: form.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.tipo === 'ROPA' ? null : Number(l.productoId),
      descripcion: l.tipo === 'ROPA' ? l.descripcion : null,
      cantidad: Number(l.cantidad),
    })),
  };
}

/** Request body for POST/PUT /api/facturas. */
export function cuerpoFactura(form, editando) {
  return {
    numero: form.numero,
    fecha: form.fecha,
    observacion: form.observacion,
    proveedor: proveedorObj(form.proveedorId),
    crearCompra: editando ? false : form.crearCompra,
    compraId: form.compraId ? Number(form.compraId) : null,
    lineas: form.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.tipo === 'ROPA' ? null : Number(l.productoId),
      descripcion: l.tipo === 'ROPA' ? l.descripcion : null,
      cantidad: Number(l.cantidad),
      costoUnitario: Number(l.costoUnitario),
    })),
  };
}

/** Edit form for an existing purchase. */
export function formDesdeCompra(item, catalogos) {
  return {
    fecha: item.fecha,
    observacion: item.observacion || '',
    proveedorId: item.proveedor ? String(item.proveedor.id) : '',
    lineas: item.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.productoId || '',
      nombre: catalogos[l.tipo + ':' + l.productoId] || '',
      descripcion: l.descripcion || '',
      cantidad: String(l.cantidad),
    })),
  };
}

/** Edit form for an existing invoice. */
export function formDesdeFactura(item, catalogos) {
  return {
    numero: item.numero || '',
    fecha: item.fecha,
    observacion: item.observacion || '',
    proveedorId: item.proveedor ? String(item.proveedor.id) : '',
    crearCompra: false,
    compraId: '',
    lineas: item.lineas.map((l) => ({
      tipo: l.tipo,
      productoId: l.productoId || '',
      nombre: catalogos[l.tipo + ':' + l.productoId] || '',
      descripcion: l.descripcion || '',
      cantidad: String(l.cantidad),
      costoUnitario: String(l.costoUnitario),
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
        descripcion: catalogos[l.tipo + ':' + l.productoId] || l.descripcion || '',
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
