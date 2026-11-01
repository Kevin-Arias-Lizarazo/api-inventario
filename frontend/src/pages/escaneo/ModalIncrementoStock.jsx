import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';

/** Manual stock increase for an item that failed for lack of stock, then the lot is re-confirmed. */
export default function ModalIncrementoStock({ incremento, form, setForm, errores, onConfirmar, onCerrar }) {
  const esConsumible = incremento?.codigo?.startsWith('C');
  return (
    <Modal titulo={`Incrementar stock — ${incremento?.codigo || ''}`} abierto={!!incremento} onCerrar={onCerrar}>
      <form className="form" onSubmit={onConfirmar}>
        <p className="texto-aviso">
          No hay stock o disponibilidad suficiente para {incremento?.codigo}. Si las
          unidades físicas fueron entregadas, registre el incremento manualmente.
        </p>
        <div className="campo">
          <label>Cantidad a sumar *</label>
          <input
            type="number"
            min={esConsumible ? '0.1' : '1'}
            step={esConsumible ? '0.1' : '1'}
            value={form.cantidad}
            onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
            required
          />
        </div>
        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario">
            Incrementar y reconfirmar
          </button>
        </div>
      </form>
    </Modal>
  );
}
