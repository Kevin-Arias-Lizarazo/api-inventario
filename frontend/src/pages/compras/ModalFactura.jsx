import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';
import { fmtFecha } from '../../formato';
import LineasArticulos from './LineasArticulos';

/** Create/edit invoice form. State lives in the page; this only renders it. */
export default function ModalFactura({
  abierto,
  editando,
  form,
  setForm,
  errores,
  proveedores,
  comprasSinFacturar,
  onGuardar,
  onCerrar,
}) {
  return (
    <Modal titulo={editando ? 'Editar factura' : 'Nueva factura'} abierto={abierto} onCerrar={onCerrar} ancho={880}>
      <form className="form" onSubmit={onGuardar}>
        <div className="form-grid">
          <div className="campo">
            <label>N° factura (opcional)</label>
            <input type="text" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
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
        </div>
        <div className="campo">
          <label>Observación</label>
          <input
            type="text"
            value={form.observacion}
            onChange={(e) => setForm({ ...form, observacion: e.target.value })}
          />
        </div>

        {!editando && (
          <div className="opciones-factura">
            <label className="check">
              <input
                type="checkbox"
                checked={form.crearCompra}
                onChange={(e) =>
                  setForm({
                    ...form,
                    crearCompra: e.target.checked,
                    compraId: e.target.checked ? '' : form.compraId,
                  })
                }
              />
              Crear la compra y aumentar stock con esta factura
            </label>
            {!form.crearCompra && (
              <div className="campo">
                <label>O vincular una compra existente</label>
                <select value={form.compraId} onChange={(e) => setForm({ ...form, compraId: e.target.value })}>
                  <option value="">No vincular compra</option>
                  {comprasSinFacturar.map((c) => (
                    <option key={c.id} value={c.id}>
                      {fmtFecha(c.fecha)} · {c.proveedor ? c.proveedor.nombre : 'Sin proveedor'}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="separador">
          <h4>Artículos</h4>
        </div>
        <LineasArticulos lineas={form.lineas} setForm={setForm} conCosto />

        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario">
            {editando ? 'Guardar cambios' : 'Registrar factura'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
