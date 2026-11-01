import Modal from '../../components/Modal';
import { Microsofto } from '../../components/ui';
import { fmtFecha } from '../../formato';

/** Optional manual split of a return among the employee's open assignments (R-EU-9). */
export default function ModalCuadrar({ cuadrar, asignaciones, form, setForm, errores, onGuardar, onCerrar }) {
  return (
    <Modal titulo={`Cuadrar devoluciones — ${cuadrar?.codigo || ''}`} abierto={!!cuadrar} onCerrar={onCerrar} ancho={680}>
      <p className="texto-aviso">
        Distribuya manualmente la devolución de {cuadrar?.codigo} entre las asignaciones abiertas
        del empleado. Si no cuadra nada, se usa el orden de entrega (FIFO).
      </p>
      <form className="form" onSubmit={onGuardar}>
        {asignaciones.length === 0 ? (
          <p className="sin-dato">No hay asignaciones abiertas de {cuadrar?.codigo} para este empleado.</p>
        ) : (
          <div className="form-grid">
            {asignaciones.map((a) => (
              <div key={a.id} className="campo">
                <label>
                  Asignación #{a.id} — {fmtFecha(a.fecha)} (+{a.cantidad})
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form[a.id] ?? ''}
                  placeholder="cantidad a devolver"
                  onChange={(e) => setForm({ ...form, [a.id]: e.target.value })}
                />
              </div>
            ))}
          </div>
        )}
        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="button" className="btn btn-borde" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primario" disabled={asignaciones.length === 0}>
            Guardar cuadre
          </button>
        </div>
      </form>
    </Modal>
  );
}
