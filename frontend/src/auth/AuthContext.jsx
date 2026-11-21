import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorApi, MENSAJE_SESION_EXPIRADA, get, post } from '../api';
import { AuthContexto } from './auth-contexto';
import { clearAccessToken, setAccessToken, setCsrfToken } from './token';

export function AuthProveedor({ children }) {
  const [cargando, setCargando] = useState(true);
  const [usuario, setUsuario] = useState(null);
  const [instalacion, setInstalacion] = useState(false);
  // Message shown on the login screen (e.g. the session expired while working).
  const [aviso, setAviso] = useState(null);
  // True when the server could not be reached while starting; App offers a retry.
  const [sinConexion, setSinConexion] = useState(false);
  const usuarioRef = useRef(null);
  usuarioRef.current = usuario;

  const recargar = useCallback(async () => {
    try {
      const d = await get('/api/auth/me');
      setUsuario(d);
    } catch {
      setUsuario(null);
    }
  }, []);

  const iniciar = useCallback(async () => {
    setCargando(true);
    setSinConexion(false);
    try {
      const res = await fetch('/api/auth/csrf', { credentials: 'include' });
      const d = await res.json();
      setCsrfToken(d.token);
    } catch {
      /* retried lazily before the first write */
    }
    try {
      const estado = await get('/api/instalacion/estado');
      setInstalacion(!!estado.pendiente);
    } catch (err) {
      setInstalacion(false);
      // Server off or proxy down: say so instead of showing a login that cannot work.
      if (err instanceof ErrorApi && (err.estado === 0 || err.estado >= 502)) {
        setSinConexion(true);
        setCargando(false);
        return;
      }
    }
    await recargar();
    setCargando(false);
  }, [recargar]);

  useEffect(() => {
    iniciar();
  }, [iniciar]);

  useEffect(() => {
    const cerrar = () => {
      // Only a user who was working sees "session expired"; a fresh visit just shows the login.
      if (usuarioRef.current) setAviso(MENSAJE_SESION_EXPIRADA);
      clearAccessToken();
      setUsuario(null);
    };
    window.addEventListener('auth:cerrada', cerrar);
    return () => window.removeEventListener('auth:cerrada', cerrar);
  }, []);

  const login = useCallback(async (username, password) => {
    const r = await post('/api/auth/login', { username, password });
    setAccessToken(r.accessToken);
    setUsuario(r.usuario);
    setInstalacion(false);
    setAviso(null);
    return r.usuario;
  }, []);

  const logout = useCallback(async () => {
    usuarioRef.current = null; // a voluntary logout is not an expired session
    try {
      await post('/api/auth/logout', {});
    } catch {
      /* ignorar */
    }
    clearAccessToken();
    setUsuario(null);
  }, []);

  const recuperarAdmin = useCallback(async (secretoRoot, nuevaContrasenaAdmin) => {
    await post('/api/auth/cambiar-contrasena-usuario', {
      contrasena: nuevaContrasenaAdmin,
      secretoRoot,
    });
  }, []);

  const cambiarContrasena = useCallback(async (username, actual, nueva) => {
    await post('/api/auth/cambiar-contrasena', { username, actual, nueva });
  }, []);

  const valor = useMemo(
    () => ({
      cargando, usuario, instalacion, aviso, sinConexion, reintentar: iniciar,
      login, logout, recuperarAdmin, cambiarContrasena, recargar,
    }),
    [cargando, usuario, instalacion, aviso, sinConexion, iniciar, login, logout, recuperarAdmin, cambiarContrasena, recargar],
  );

  return <AuthContexto.Provider value={valor}>{children}</AuthContexto.Provider>;
}