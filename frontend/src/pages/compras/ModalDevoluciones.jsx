import Modal from '../../components/Modal';
import { Cargando } from '../../components/ui';
import { fmtFecha } from '../../formato';

/** Read-only list of the returns registered for one purchase. */
export default function ModalDevoluciones({ abierto, compra, devoluciones, cargando, error, onEliminar, onCerrar }) {
  return (
    <Modal
      titulo={compra ? `Devoluciones de compra #${compra.id}` : 'Devoluciones'}
      abierto={abierto}
      onCerrar={onCerrar}
      ancho={720}
    >
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && devoluciones.length === 0 && <p className="vacio">Esta compra no tiene devoluciones.</p>}
      {!cargando && !error && devoluciones.length > 0 && (
        <div className="tabla-envoltura">
          <table className="tabla">
            <thead>
              <tr><th>Fecha</th><th>Observación</th><th>Artículos</th><th /></tr>
            </thead>
            <tbody>
              {devoluciones.map((d) => (
                <tr key={d.id}>
                  <td>{fmtFecha(d.fecha)}</td>
                  <td>{d.observacion || <span className="sin-dato">&mdash;</span>}</td>
                  <td>{(d.lineas || []).map((l) => `${l.cantidad}× ${l.descripcion || l.tipo}`).join('; ')}</td>
                  <td>
                    <button type="button" className="btn btn-peligro btn-sm" onClick={() => onEliminar(d)}>
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
