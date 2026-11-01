import { useEffect, useId, useRef } from 'react';

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open modals, innermost last: only the top one reacts to Escape and Tab.
const pila = [];

export default function Modal({ titulo, abierto, onCerrar, children, ancho }) {
  const idTitulo = useId();
  const caja = useRef(null);
  const pulsadoEnFondo = useRef(false);
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;

  useEffect(() => {
    if (!abierto) return undefined;
    const token = {};
    pila.push(token);
    const previo = document.activeElement;
    document.body.classList.add('sin-scroll');

    // Focus the first form field (or the dialog itself) unless a child already took focus.
    requestAnimationFrame(() => {
      const nodo = caja.current;
      if (!nodo || nodo.contains(document.activeElement)) return;
      const campo = nodo.querySelector('.modal-cuerpo input, .modal-cuerpo select, .modal-cuerpo textarea');
      (campo || nodo).focus();
    });

    const teclado = (e) => {
      if (pila[pila.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        cerrarRef.current();
        return;
      }
      if (e.key !== 'Tab' || !caja.current) return;
      const nodos = [...caja.current.querySelectorAll(ENFOCABLES)];
      if (nodos.length === 0) return;
      const primero = nodos[0];
      const ultimo = nodos[nodos.length - 1];
      if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener('keydown', teclado);

    return () => {
      document.removeEventListener('keydown', teclado);
      pila.splice(pila.indexOf(token), 1);
      if (pila.length === 0) document.body.classList.remove('sin-scroll');
      if (previo instanceof HTMLElement && document.contains(previo)) previo.focus();
    };
  }, [abierto]);

  if (!abierto) return null;
  return (
    <div
      className="modal-fondo"
      // Close only when the click both starts and ends on the backdrop, so selecting text
      // inside a field and releasing the mouse outside does not discard the form.
      onMouseDown={(e) => {
        pulsadoEnFondo.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pulsadoEnFondo.current && e.target === e.currentTarget) onCerrar();
        pulsadoEnFondo.current = false;
      }}
    >
      <div
        ref={caja}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        style={{ maxWidth: ancho || 560 }}
      >
        <div className="modal-cabecera">
          <h3 id={idTitulo}>{titulo}</h3>
          <button type="button" className="btn-icono" onClick={onCerrar} aria-label="Cerrar">
            &times;
          </button>
        </div>
        <div className="modal-cuerpo">{children}</div>
      </div>
    </div>
  );
}
