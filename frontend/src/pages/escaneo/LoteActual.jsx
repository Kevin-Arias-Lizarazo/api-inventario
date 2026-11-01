import { Badge } from '../../components/ui';
import { ETIQUETA_TIPO } from './utilidades';

/** Summary of the lot currently being scanned. */
export default function LoteActual({ lote, modoDevolucion, nombreDestino, nombreItem }) {
  return (
    <div className="escaneo-bloque-actual">
      <strong>Lote actual:</strong>{' '}
      {lote ? (
        <>
          <Badge tipo={lote.tipo === 'DEVOLUCION' ? 'amarillo' : 'azul'}>{ETIQUETA_TIPO[lote.tipo]}</Badge>
          <span>
            → {lote.destinoCodigo} · {nombreDestino(lote)}
          </span>
          {Object.entries(lote.items).map(([codigo, cant]) => (
            <span key={codigo} className="chip">
              {codigo} · {nombreItem(codigo)} ×{cant}
            </span>
          ))}
          {lote.estado === 'pendiente' && <Badge tipo="amarillo">Pendiente de acomodar</Badge>}
        </>
      ) : (
        <span className="sin-dato">
          {modoDevolucion ? 'devolución armada: escanee el empleado…' : 'sin lote abierto'}
        </span>
      )}
    </div>
  );
}
