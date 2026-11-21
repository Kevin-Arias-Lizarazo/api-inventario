import { useCallback, useEffect, useMemo, useRef } from 'react';
import { EventosContexto } from './eventos-contexto';
import { useAuth } from './auth/auth-contexto';
import { crearConexionSse } from './sse-conexion';

export function EventosProveedor({ children }) {
  const subsRef = useRef([]);
  const { usuario } = useAuth();
  const hayUsuario = !!usuario;

  useEffect(() => {
    // No stream for an anonymous page: the API would answer 401 and EventSource would give up.
    if (!hayUsuario) return undefined;
    const conexion = crearConexionSse({
      crearFuente: (url) => new EventSource(url),
      programar: (fn, ms) => window.setTimeout(fn, ms),
      cancelar: (id) => window.clearTimeout(id),
      alMensaje: (ev) => {
        try {
          const d = JSON.parse(ev.data);
          if (!d.recurso) return;
          for (const s of subsRef.current) {
            if (s.recurso === d.recurso) s.fn();
          }
        } catch {
          /* ignorar */
        }
      },
      // Events published while the stream was down are lost: reload every subscribed view once.
      alReconectar: () => {
        for (const fn of new Set(subsRef.current.map((s) => s.fn))) fn();
      },
    });
    conexion.iniciar();
    const reanudar = () => conexion.reanudar();
    window.addEventListener('auth:renovada', reanudar);
    return () => {
      window.removeEventListener('auth:renovada', reanudar);
      conexion.detener();
    };
  }, [hayUsuario]);

  const suscribir = useCallback((recurso, fn) => {
    const recursos = Array.isArray(recurso) ? recurso : [recurso];
    const registros = recursos.map((r) => ({ recurso: r, fn }));
    subsRef.current.push(...registros);
    return () => {
      subsRef.current = subsRef.current.filter((s) => !registros.includes(s));
    };
  }, []);

  const valor = useMemo(() => ({ suscribir }), [suscribir]);
  return <EventosContexto.Provider value={valor}>{children}</EventosContexto.Provider>;
}
