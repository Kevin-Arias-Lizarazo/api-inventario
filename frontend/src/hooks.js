import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from './api';
import { useEventos } from './eventos-contexto';

export function useLista(recurso, url) {
  const { suscribir } = useEventos();
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const ultimaRef = useRef(0);

  const recargar = useCallback(
    async ({ silencioso = false } = {}) => {
      ultimaRef.current = Date.now();
      if (!silencioso) setCargando(true);
      try {
        setLista(await get(url));
        setError(null);
      } catch (e) {
        if (!silencioso) setError(e.message);
      } finally {
        if (!silencioso) setCargando(false);
      }
    },
    [url]
  );

  useEffect(() => {
    recargar();
  }, [recargar]);

  useEffect(
    () =>
      suscribir(recurso, () => {
        if (Date.now() - ultimaRef.current < 400) return;
        recargar({ silencioso: true });
      }),
    [recurso, suscribir, recargar]
  );

  return { lista, cargando, error, recargar };
}

export function useListaPaginada(recurso, url, tamanoInicial = 30, filtros = {}, opciones = {}) {
  const { suscribir } = useEventos();
  const { ordenInicial = '', dirInicial = '', habilitado = true } = opciones || {};
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [pagina, setPagina] = useState(0);
  const [tamano, setTamano] = useState(tamanoInicial);
  const [total, setTotal] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(0);
  const [filtrosEstado, setFiltrosEstado] = useState(filtros || {});
  const [orden, setOrden] = useState(ordenInicial);
  const [dir, setDir] = useState(dirInicial);
  const ultimaRef = useRef(0);
  const urlRef = useRef(url);
  const tamanoRef = useRef(tamano);
  const filtrosDeb = useDebounce(filtrosEstado, 300);
  const filtrosDebRef = useRef(filtrosDeb);
  const ordenDeb = useDebounce(orden, 300);
  const dirDeb = useDebounce(dir, 300);
  const ordenDebRef = useRef(ordenDeb);
  const dirDebRef = useRef(dirDeb);

  useEffect(() => {
    if (urlRef.current !== url) {
      urlRef.current = url;
      setPagina(0);
    }
  }, [url]);

  // Reset to first page when the debounced filters change.
  useEffect(() => {
    if (filtrosDebRef.current !== filtrosDeb) {
      filtrosDebRef.current = filtrosDeb;
      setPagina(0);
    }
  }, [filtrosDeb]);

  // Reset to first page when the debounced order changes.
  useEffect(() => {
    const changed = ordenDebRef.current !== ordenDeb || dirDebRef.current !== dirDeb;
    if (changed) {
      ordenDebRef.current = ordenDeb;
      dirDebRef.current = dirDeb;
      setPagina(0);
    }
  }, [ordenDeb, dirDeb]);

  // Reset to first page when the page size changes (avoids landing on an
  // empty window after shrinking tamano).
  useEffect(() => {
    if (tamanoRef.current !== tamano) {
      tamanoRef.current = tamano;
      setPagina(0);
    }
  }, [tamano]);

  const construirConsulta = useCallback(
    (p, t) => {
      const params = new URLSearchParams();
      Object.entries(filtrosDeb).forEach(([clave, valor]) => {
        if (valor !== '' && valor !== null && valor !== undefined) {
          params.set(clave, String(valor));
        }
      });
      if (ordenDeb) params.set('orden', ordenDeb);
      if (dirDeb) params.set('dir', dirDeb);
      params.set('pagina', p);
      params.set('tamano', t);
      return params.toString();
    },
    [filtrosDeb, ordenDeb, dirDeb]
  );

  const cargar = useCallback(
    async (p, t, { silencioso = false } = {}) => {
      if (!habilitado) return;
      ultimaRef.current = Date.now();
      if (!silencioso) setCargando(true);
      const sep = url.includes('?') ? '&' : '?';
      try {
        const d = await get(`${url}${sep}${construirConsulta(p, t)}`);
        setLista(d.contenido);
        setTotal(d.total);
        setTotalPaginas(d.totalPaginas);
        setError(null);
      } catch (e) {
        if (!silencioso) setError(e.message);
      } finally {
        if (!silencioso) setCargando(false);
      }
    },
    [url, construirConsulta, habilitado]
  );

  useEffect(() => {
    if (!habilitado) return;
    cargar(pagina, tamano);
  }, [cargar, pagina, tamano, habilitado]);

  useEffect(() => {
    if (!habilitado) return undefined;
    return suscribir(recurso, () => {
      if (Date.now() - ultimaRef.current < 400) return;
      cargar(pagina, tamano, { silencioso: true });
    });
  }, [recurso, suscribir, pagina, tamano, cargar, habilitado]);

  const limpiarFiltros = useCallback(() => setFiltrosEstado({}), []);

  return {
    lista,
    cargando,
    error,
    pagina,
    tamano,
    total,
    totalPaginas,
    filtros: filtrosEstado,
    setFiltros: setFiltrosEstado,
    limpiarFiltros,
    orden,
    setOrden,
    dir,
    setDir,
    setPagina,
    setTamano,
    recargar: () => cargar(pagina, tamano),
  };
}

export function useDebounce(valor, ms = 300) {
  const [deb, setDeb] = useState(valor);
  useEffect(() => {
    const id = setTimeout(() => setDeb(valor), ms);
    return () => clearTimeout(id);
  }, [valor, ms]);
  return deb;
}