import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';
import LineasArticulos from './LineasArticulos';

/**
 * Create/edit purchase form (the purchase is the supplier invoice). State lives in the page;
 * this only renders it. `editando` is the purchase being edited (or null).
 */
export default function ModalCompra({ abierto, editando, form, setForm, errores, proveedores, onGuardar, onCerrar }) {
  const notas = editando?.notasMigracion || [];
  const sinPrecio = editando?.estadoPago === 'SIN_PRECIO';
  return (
    <Modal titulo={editando ? `Editar compra #${editando.id}` : 'Nueva compra'} abierto={abierto} onCerrar={onCerrar} ancho={960}>
      <form className="form" onSubmit={onGuardar}>
        {notas.length > 0 && (
          <div className="texto-aviso" role="alert">
            <strong>Revisar (migración de facturas):</strong>
            <ul>
              {notas.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        )}
        {sinPrecio && (
          <p className="texto-aviso">
            Esta compra no tiene factura todavía: registra el n° de factura y el costo unitario de cada artículo.
          </p>
        )}
        <div className="form-grid">
          <div className="campo">
            <label>Proveedor</label>
            <select value={form.proveedorId} onChange={(e) => setForm({ ...form, proveedorId: e.target.value })}>
              <option value="">Informal (sin proveedor)</option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label>N° factura</label>
            <input type="text" value={form.numeroFactura} onChange={(e) => setForm({ ...form, numeroFactura: e.target.value })} />
          </div>
          <div className="campo">
            <label>Fecha *</label>
            <input
              type="date"
              value={form.fecha}
              onChange={(e) => setForm({ ...form, fecha: e.target.value })}
              required
            />
          </div>
        </div>
        <div className="campo">
          <label>Observación</label>
          <input
            type="text"
            value={form.observacion}
            onChange={(e) => setForm({ ...form, observacion: e.target.value })}
          />
        </div>

        <div className="separador">
          <h4>Artículos</h4>
        </div>
        <LineasArticulos lineas={form.lineas} setForm={setForm} />

        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario">
            {editando ? 'Guardar cambios' : 'Registrar compra'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
