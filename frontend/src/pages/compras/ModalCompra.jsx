import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';
import LineasArticulos from './LineasArticulos';

/** Create/edit purchase form. State lives in the page; this only renders it. */
export default function ModalCompra({ abierto, editando, form, setForm, errores, proveedores, onGuardar, onCerrar }) {
  return (
    <Modal titulo={editando ? 'Editar compra' : 'Nueva compra'} abierto={abierto} onCerrar={onCerrar} ancho={820}>
      <form className="form" onSubmit={onGuardar}>
        <div className="form-grid">
          <div className="campo">
            <label>Fecha *</label>
            <input
              type="date"
              value={form.fecha}
              onChange={(e) => setForm({ ...form, fecha: e.target.value })}
              required
            />
          </div>
          <div className="campo">
            <label>Proveedor</label>
            <select value={form.proveedorId} onChange={(e) => setForm({ ...form, proveedorId: e.target.value })}>
              <option value="">Sin proveedor</option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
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
