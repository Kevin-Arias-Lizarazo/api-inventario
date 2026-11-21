import Modal from '../../components/Modal';
import { Microsofto, Badge } from '../../components/ui';
import { fmtFecha, fmtMoneda } from '../../formato';
import { ESTADOS_PAGO } from './utilidades';

/**
 * Payments of one purchase (payments belong to the whole document): total / pagado / saldo,
 * list with "Anular" and a form to register a new payment. State lives in the parent.
 */
export default function ModalPagos({ abierto, compra, form, setForm, errores, onGuardar, onAnular, onCerrar }) {
  if (!compra) return null;
  const estado = ESTADOS_PAGO[compra.estadoPago] || ESTADOS_PAGO.PENDIENTE;
  const sinPrecio = compra.estadoPago === 'SIN_PRECIO';
  const pagos = compra.pagos || [];
  return (
    <Modal
      titulo={`Pagos de la compra ${compra.numeroFactura ? `N° ${compra.numeroFactura}` : `#${compra.id}`}`}
      abierto={abierto}
      onCerrar={onCerrar}
      ancho={720}
    >
      <div className="panel-valor">
        <div className="valor-item"><span>Total</span><strong>{sinPrecio ? '—' : fmtMoneda(compra.total)}</strong></div>
        <div className="valor-item"><span>Pagado</span><strong>{fmtMoneda(compra.pagado)}</strong></div>
        <div className="valor-item"><span>Saldo</span><strong>{fmtMoneda(compra.saldo)}</strong></div>
        <div className="valor-item"><span>Estado</span><strong><Badge tipo={estado.badge}>{estado.etiqueta}</Badge></strong></div>
      </div>

      {pagos.length === 0 ? (
        <p className="vacio">Esta compra no tiene pagos.</p>
      ) : (
        <div className="tabla-envoltura">
          <table className="tabla">
            <thead>
              <tr><th>Fecha</th><th>Monto</th><th>Observación</th><th /></tr>
            </thead>
            <tbody>
              {pagos.map((p) => (
                <tr key={p.id}>
                  <td>{fmtFecha(p.fecha)}</td>
                  <td>{fmtMoneda(p.monto)}</td>
                  <td>{p.observacion || <span className="sin-dato">&mdash;</span>}</td>
                  <td>
                    <button type="button" className="btn btn-peligro btn-sm" onClick={() => onAnular(p)}>
                      Anular
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sinPrecio && (
        <p className="texto-aviso">Falta la factura: registra los costos de la compra antes de pagarla.</p>
      )}
      {!sinPrecio && (compra.saldo || 0) > 0 && (
        <form className="form" onSubmit={onGuardar}>
          <div className="separador"><h4>Registrar pago</h4></div>
          <div className="form-grid">
            <div className="campo"><label>Fecha *</label>
              <input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} required />
            </div>
            <div className="campo"><label>Monto *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={(compra.saldo || 0) / 100}
                value={form.monto}
                onChange={(e) => setForm({ ...form, monto: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="campo"><label>Observación</label>
            <input type="text" value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} />
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={onCerrar}>Cerrar</button>
            <button type="submit" className="btn btn-primario">Registrar pago</button>
          </div>
        </form>
      )}
      {(sinPrecio || (compra.saldo || 0) <= 0) && <Microsofto errores={errores} />}
    </Modal>
  );
}
