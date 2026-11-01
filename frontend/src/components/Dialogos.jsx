import { useCallback, useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { registrarDialogos } from './dialogos-api';

const DURACION_MS = { exito: 4000, info: 5000, error: 7000 };
const DESTRUCTIVO = /^¿?\s*(eliminar|anular|borrar|restaurar|concluir|bloquear|revocar|quitar)/i;

/**
 * Hosts the in-app confirmation dialog and the toast stack.
 * Pages call confirmar()/avisar() from dialogos-api.js; nothing else needs a provider hook.
 */
export function DialogosProveedor({ children }) {
  const [pregunta, setPregunta] = useState(null);
  const [avisos, setAvisos] = useState([]);
  const siguienteId = useRef(1);
  const btnCancelar = useRef(null);
  const btnAceptar = useRef(null);

  const cerrarAviso = useCallback((id) => {
    setAvisos((lista) => lista.filter((a) => a.id !== id));
  }, []);

  useEffect(
    () =>
      registrarDialogos({
        confirmar: (mensaje, opciones = {}) =>
          new Promise((resolver) => {
            setPregunta({
              mensaje,
              titulo: opciones.titulo || 'Confirmar acción',
              aceptar: opciones.aceptar || 'Confirmar',
              peligro: opciones.peligro ?? DESTRUCTIVO.test(mensaje),
              resolver,
            });
          }),
        avisar: (mensaje, tipo = 'error') => {
          const id = siguienteId.current++;
          setAvisos((lista) => [...lista.slice(-3), { id, mensaje: String(mensaje), tipo }]);
          setTimeout(() => cerrarAviso(id), DURACION_MS[tipo] ?? 5000);
        },
      }),
    [cerrarAviso]
  );

  // Destructive actions start on "Cancelar" so a stray Enter never deletes anything.
  useEffect(() => {
    if (!pregunta) return;
    (pregunta.peligro ? btnCancelar : btnAceptar).current?.focus();
  }, [pregunta]);

  const responder = (valor) => {
    pregunta?.resolver(valor);
    setPregunta(null);
  };

  return (
    <>
      {children}
      <Modal titulo={pregunta?.titulo} abierto={!!pregunta} onCerrar={() => responder(false)} ancho={440}>
        <p className="dialogo-mensaje">{pregunta?.mensaje}</p>
        <div className="dialogo-acciones">
          <button type="button" className="btn btn-borde" ref={btnCancelar} onClick={() => responder(false)}>
            Cancelar
          </button>
          <button
            type="button"
            ref={btnAceptar}
            className={`btn ${pregunta?.peligro ? 'btn-peligro' : 'btn-primario'}`}
            onClick={() => responder(true)}
          >
            {pregunta?.aceptar}
          </button>
        </div>
      </Modal>
      <div className="avisos" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso aviso-${a.tipo}`} role={a.tipo === 'error' ? 'alert' : 'status'}>
            <span>{a.mensaje}</span>
            <button type="button" className="btn-icono" aria-label="Cerrar aviso" onClick={() => cerrarAviso(a.id)}>
              &times;
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
