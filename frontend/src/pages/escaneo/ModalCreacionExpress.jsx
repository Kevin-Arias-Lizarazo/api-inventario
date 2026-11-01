import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';

/** Express creation of an unregistered item code (only on explicit user action). */
export default function ModalCreacionExpress({ creacion, form, setForm, errores, onConfirmar, onCerrar }) {
  return (
    <Modal titulo={`Creación express — ${creacion?.codigo || ''}`} abierto={!!creacion} onCerrar={onCerrar}>
      <form className="form" onSubmit={onConfirmar}>
        <p className="texto-aviso">
          El código {creacion?.codigo} no está registrado. Complete el formulario para
          crearlo; después podrá confirmar el lote.
        </p>
        <div className="campo">
          <label>Nombre *</label>
          <input
            type="text"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            required
          />
        </div>
        <div className="campo">
          <label>Marca</label>
          <input type="text" value={form.marca} onChange={(e) => setForm({ ...form, marca: e.target.value })} />
        </div>
        {creacion?.codigo?.startsWith('C') ? (
          <div className="campo">
            <label>Unidad *</label>
            <input
              type="text"
              value={form.unidad}
              placeholder="ej. bulto, unidad, litro"
              onChange={(e) => setForm({ ...form, unidad: e.target.value })}
              required
            />
          </div>
        ) : (
          <div className="campo">
            <label>Cantidad total *</label>
            <input
              type="number"
              min="1"
              step="1"
              value={form.cantidadTotal}
              onChange={(e) => setForm({ ...form, cantidadTotal: e.target.value })}
              required
            />
          </div>
        )}
        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario">
            Crear ítem
          </button>
        </div>
      </form>
    </Modal>
  );
}
