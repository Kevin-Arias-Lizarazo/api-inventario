import SelectorProducto from '../../components/SelectorProducto';
import { TIPOS, inicialLinea } from './utilidades';

/**
 * Editable item lines shared by the purchase and invoice forms.
 * `conCosto` adds the unit cost field used by invoices.
 */
export default function LineasArticulos({ lineas, setForm, conCosto = false }) {
  function cambiarLinea(idx, campo, valor) {
    setForm((f) => ({
      ...f,
      lineas: f.lineas.map((l, i) => (i === idx ? { ...l, [campo]: valor } : l)),
    }));
  }

  return (
    <>
      {lineas.map((l, i) => (
        <div key={i} className="linea-articulo">
          <div className="campo">
            <label>Tipo</label>
            <select
              value={l.tipo}
              onChange={(e) => {
                const nuevo = inicialLinea(e.target.value);
                cambiarLinea(i, 'tipo', e.target.value);
                cambiarLinea(i, 'productoId', nuevo.productoId);
                cambiarLinea(i, 'nombre', nuevo.nombre);
                cambiarLinea(i, 'descripcion', nuevo.descripcion);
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
                onChange={(e) => cambiarLinea(i, 'descripcion', e.target.value)}
                required
              />
            </div>
          ) : (
            <SelectorProducto
              tipo={l.tipo}
              seleccionado={l.nombre}
              onUsar={(a) => {
                cambiarLinea(i, 'productoId', a.productoId);
                cambiarLinea(i, 'nombre', a.nombre);
              }}
            />
          )}
          <div className="campo">
            <label>Cantidad *</label>
            <input
              type="number"
              min="1"
              value={l.cantidad}
              onChange={(e) => cambiarLinea(i, 'cantidad', e.target.value)}
              required
            />
          </div>
          {conCosto && (
            <div className="campo">
              <label>Costo unitario *</label>
              <input
                type="number"
                min="0"
                value={l.costoUnitario}
                onChange={(e) => cambiarLinea(i, 'costoUnitario', e.target.value)}
                required
              />
            </div>
          )}
          <button
            type="button"
            className="btn btn-peligro btn-sm"
            onClick={() => setForm((f) => ({ ...f, lineas: f.lineas.filter((_, j) => j !== i) }))}
          >
            Quitar
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-borde"
        onClick={() => setForm((f) => ({ ...f, lineas: [...f.lineas, inicialLinea()] }))}
      >
        + Agregar artículo
      </button>
    </>
  );
}
