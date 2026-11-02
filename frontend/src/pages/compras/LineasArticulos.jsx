import SelectorProducto from '../../components/SelectorProducto';
import { fmtMoneda } from '../../formato';
import { TIPOS, inicialLinea, subtotalLinea, totalLineas } from './utilidades';

/**
 * Editable item lines of the purchase form: quantity, unit cost (invoice price), live subtotal
 * and live total. Leaving every cost empty registers the purchase without prices ("Falta factura").
 */
export default function LineasArticulos({ lineas, setForm }) {
  function cambiarLinea(idx, cambios) {
    setForm((f) => ({
      ...f,
      lineas: f.lineas.map((l, i) => (i === idx ? { ...l, ...cambios } : l)),
    }));
  }

  const total = totalLineas(lineas);

  return (
    <>
      {lineas.map((l, i) => {
        const subtotal = subtotalLinea(l);
        return (
          <div key={i} className="linea-articulo">
            <div className="campo">
              <label>Tipo</label>
              <select
                value={l.tipo}
                onChange={(e) => {
                  const nuevo = inicialLinea(e.target.value);
                  cambiarLinea(i, { tipo: e.target.value, productoId: nuevo.productoId, nombre: nuevo.nombre, descripcion: nuevo.descripcion });
                }}
              >
                {TIPOS.map((t) => (
                  <option key={t.valor} value={t.valor}>
                    {t.etiqueta}
                  </option>
                ))}
              </select>
            </div>
            {l.tipo === 'ROPA' ? (
              <div className="campo">
                <label>Descripción *</label>
                <input
                  type="text"
                  value={l.descripcion}
                  onChange={(e) => cambiarLinea(i, { descripcion: e.target.value })}
                  required
                />
              </div>
            ) : (
              <SelectorProducto
                tipo={l.tipo}
                seleccionado={l.nombre}
                onUsar={(a) => cambiarLinea(i, { productoId: a.productoId, nombre: a.nombre })}
              />
            )}
            <div className="campo">
              <label>Cantidad *</label>
              <input
                type="number"
                min="1"
                value={l.cantidad}
                onChange={(e) => cambiarLinea(i, { cantidad: e.target.value })}
                required
              />
            </div>
            <div className="campo">
              <label>Costo unitario</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={l.costoUnitario}
                onChange={(e) => cambiarLinea(i, { costoUnitario: e.target.value })}
              />
            </div>
            <div className="campo">
              <label>Subtotal</label>
              <output>{subtotal === null ? '—' : fmtMoneda(subtotal)}</output>
            </div>
            <button
              type="button"
              className="btn btn-peligro btn-sm"
              onClick={() => setForm((f) => ({ ...f, lineas: f.lineas.filter((_, j) => j !== i) }))}
            >
              Quitar
            </button>
          </div>
        );
      })}
      <div className="acciones">
        <button
          type="button"
          className="btn btn-borde"
          onClick={() => setForm((f) => ({ ...f, lineas: [...f.lineas, inicialLinea()] }))}
        >
          + Agregar artículo
        </button>
        <strong>Total: {total === null ? 'Sin precios (falta factura)' : fmtMoneda(total)}</strong>
      </div>
    </>
  );
}
