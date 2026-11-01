import Modal from '../../components/Modal';

/** Picker shown when a scanned destination code is not registered (R-EU-4): nothing is created. */
export default function ModalSelectorDestino({ selector, filtro, setFiltro, opciones, onElegir, onCerrar }) {
  return (
    <Modal titulo={`Destino no registrado: ${selector?.codigo || ''}`} abierto={!!selector} onCerrar={onCerrar}>
      <p className="texto-aviso">
        El código {selector?.codigo} no existe. Elija un{' '}
        {selector?.letra === 'E' ? 'empleado' : 'proyecto'} de la lista (no se crea nada).
      </p>
      <div className="campo">
        <input
          type="search"
          placeholder="Filtrar por nombre o código…"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          autoFocus
        />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        {opciones.map((x) => (
          <button key={x.id} type="button" className="btn btn-borde" onClick={() => onElegir(x)}>
            {x.codigo} — {x.nombre}
          </button>
        ))}
        {opciones.length === 0 && <p className="sin-dato">Sin resultados.</p>}
      </div>
    </Modal>
  );
}
