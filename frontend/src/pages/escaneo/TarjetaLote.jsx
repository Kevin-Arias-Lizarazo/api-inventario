import { Badge } from '../../components/ui';
import { ETIQUETA_TIPO, ETIQUETA_ESTADO, MOTIVO_ETIQUETA, MOTIVOS_STOCK, erroresDe } from './utilidades';

/** One closed lot waiting for confirmation, with its pending items and backend errors. */
export default function TarjetaLote({
  lote,
  indice,
  enviando,
  nombreDestino,
  nombreItem,
  onQuitar,
  onCuadrar,
  onCrear,
  onIncrementar,
  onConfirmar,
}) {
  const errores = erroresDe(lote);
  const erroresStock = errores.filter((e) => MOTIVOS_STOCK.includes(e.motivo));
  return (
    <div className="bloque-card">
      <div className="bloque-card-cabecera">
        <strong>
          Lote {indice + 1} — {ETIQUETA_TIPO[lote.tipo]} → {lote.destinoCodigo} ·{' '}
          {nombreDestino(lote)}
        </strong>
        <div className="acciones">
          <Badge tipo={lote.estado === 'pendiente' ? 'amarillo' : lote.estado === 'error' ? 'rojo' : 'azul'}>
            {ETIQUETA_ESTADO[lote.estado] || lote.estado}
          </Badge>
          <button type="button" className="btn-icono" onClick={() => onQuitar(lote.id)} aria-label="Quitar lote">
            &times;
          </button>
        </div>
      </div>
      <div className="bloque-items">
        {Object.entries(lote.items).map(([codigo, cant]) => (
          <span key={codigo} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span className="chip">
              {codigo} · {nombreItem(codigo)} ×{cant}
            </span>
            {lote.tipo === 'DEVOLUCION' && (
              <button
                type="button"
                className="btn btn-borde btn-mini"
                onClick={() => onCuadrar(lote.id, codigo)}
                title="Elegir manualmente qué asignación cierra esta devolución"
              >
                Cuadrar
              </button>
            )}
          </span>
        ))}
      </div>
      {(lote.pendientes || []).map((p) => (
        <p key={p.codigo} className="escaneo-mensaje info">
          <Badge tipo="amarillo">{MOTIVO_ETIQUETA[p.motivo] || p.motivo}</Badge>{' '}
          {p.codigo} — {p.mensaje}{' '}
          <button type="button" className="btn btn-borde btn-mini" onClick={() => onCrear(p.codigo, lote.id)}>
            Crear ítem {p.codigo}
          </button>
        </p>
      ))}
      {lote.resultado && (
        <div className={`bloque-resultado ${lote.resultado.ok ? 'ok' : 'error'}`}>
          <strong>
            {lote.resultado.ok ? '✓' : '✗'} {lote.resultado.mensaje}
          </strong>
          {lote.resultado.ok && <span> · {lote.resultado.registrosCreados} registro(s)</span>}
        </div>
      )}
      {errores.length > 0 && (
        <div className="bloque-items">
          {errores.map((err) => (
            <span key={`${err.codigo}-${err.motivo}`} className="chip">
              {err.codigo} · {MOTIVO_ETIQUETA[err.motivo] || err.motivo}: {err.mensaje}
            </span>
          ))}
        </div>
      )}
      <div className="bloque-destino">
        {erroresStock.length > 0 && (
          <button
            type="button"
            className="btn btn-borde"
            onClick={() => onIncrementar(erroresStock[0].codigo, lote.id)}
          >
            Incrementar stock
          </button>
        )}{' '}
        <button
          type="button"
          className="btn btn-primario"
          onClick={() => onConfirmar(lote.id)}
          disabled={enviando}
        >
          Confirmar lote
        </button>
      </div>
    </div>
  );
}
