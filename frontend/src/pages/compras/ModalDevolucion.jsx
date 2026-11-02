import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';

/** Partial return form for one purchase. */
export default function ModalDevolucion({ abierto, compra, form, setForm, errores, onGuardar, onCerrar }) {
  return (
    <Modal
      titulo={compra ? `Devolución de compra #${compra.id}` : 'Devolución'}
      abierto={abierto}
      onCerrar={onCerrar}
      ancho={640}
    >
      <form className="form" onSubmit={onGuardar}>
        <p className="texto-aviso">
          Baja stock de lo devuelto (parcial OK). No modifica el costo ni el total de la compra.
        </p>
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
            <label>Observación</label>
            <input
              type="text"
              value={form.observacion}
              onChange={(e) => setForm({ ...form, observacion: e.target.value })}
            />
          </div>
        </div>
        {(form.lineas || []).map((l, i) => (
          <div key={i} className="linea-articulo form-grid">
            <div className="campo">
              <label>{l.descripcion || l.tipo}</label>
              <small className="sin-dato">Comprado: {l.cantidadMax}</small>
            </div>
            <div className="campo">
              <label>Devolver</label>
              <input
                type="number"
                min="0"
                max={l.cantidadMax}
                value={l.cantidad}
                onChange={(e) => {
                  const lineas = [...form.lineas];
                  lineas[i] = { ...lineas[i], cantidad: e.target.value };
                  setForm({ ...form, lineas });
                }}
              />
            </div>
          </div>
        ))}
        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario">
            Registrar devolución
          </button>
        </div>
      </form>
    </Modal>
  );
}
