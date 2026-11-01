import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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

const TAMANOS = [15, 30, 50, 100];

/**
 * Reads the list state saved in the URL. Keys: pagina, tamano, orden, dir and one "f.<filtro>"
 * per filter, all behind an optional prefix so two lists on one page do not collide.
 */
function leerEstadoUrl(params, pre) {
  const filtros = {};
  for (const [clave, valor] of params) {
    if (clave.startsWith(`${pre}f.`)) filtros[clave.slice(pre.length + 2)] = valor;
  }
  const pagina = Number.parseInt(params.get(`${pre}pagina`) ?? '', 10);
  const tamano = Number.parseInt(params.get(`${pre}tamano`) ?? '', 10);
  const dir = params.get(`${pre}dir`);
  return {
    filtros,
    pagina: Number.isInteger(pagina) && pagina > 0 ? pagina - 1 : null,
    tamano: TAMANOS.includes(tamano) ? tamano : null,
    orden: params.get(`${pre}orden`),
    dir: dir === 'asc' || dir === 'desc' ? dir : null,
  };
}

/**
 * Paged list bound to a backend /paginado endpoint, refreshed over SSE.
 * opciones.enUrl: true (or a prefix string) mirrors page, size, sort and filters in the URL,
 * so the back button and shared links restore the same view.
 */
export function useListaPaginada(recurso, url, tamanoInicial = 30, filtros = {}, opciones = {}) {
  const { suscribir } = useEventos();
  const { ordenInicial = '', dirInicial = '', habilitado = true, enUrl = false } = opciones || {};
  const pre = !enUrl ? null : enUrl === true ? '' : `${enUrl}.`;
  const [params, setParams] = useSearchParams();
  const [inicio] = useState(() => (pre === null ? null : leerEstadoUrl(params, pre)));
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [pagina, setPagina] = useState(inicio?.pagina ?? 0);
  const [tamano, setTamano] = useState(inicio?.tamano ?? tamanoInicial);
  const [total, setTotal] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(0);
  const [filtrosEstado, setFiltrosEstado] = useState(() => ({ ...(filtros || {}), ...(inicio?.filtros || {}) }));
  const [orden, setOrden] = useState(inicio?.orden ?? ordenInicial);
  const [dir, setDir] = useState(inicio?.dir ?? dirInicial);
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

  // Mirror the (debounced) state into the URL. replace: true keeps typing out of the history.
  useEffect(() => {
    if (pre === null) return;
    const nuevos = new URLSearchParams(params);
    for (const clave of [...nuevos.keys()]) {
      if (clave.startsWith(`${pre}f.`)) nuevos.delete(clave);
    }
    Object.entries(filtrosDeb).forEach(([clave, valor]) => {
      if (valor !== '' && valor !== null && valor !== undefined) nuevos.set(`${pre}f.${clave}`, String(valor));
    });
    const poner = (clave, valor, porDefecto) => {
      if (valor === porDefecto || valor === '' || valor === null) nuevos.delete(`${pre}${clave}`);
      else nuevos.set(`${pre}${clave}`, String(valor));
    };
    poner('pagina', pagina + 1, 1);
    poner('tamano', tamano, tamanoInicial);
    poner('orden', ordenDeb, ordenInicial);
    poner('dir', dirDeb, dirInicial);
    if (nuevos.toString() !== params.toString()) setParams(nuevos, { replace: true });
  }, [pre, params, setParams, filtrosDeb, ordenDeb, dirDeb, pagina, tamano, tamanoInicial, ordenInicial, dirInicial]);

  const limpiarFiltros = useCallback(() => setFiltrosEstado({}), []);

  // Header click: same column flips the direction, a new column starts ascending.
  const ordenarPor = useCallback(
    (campo) => {
      if (orden === campo) {
        setDir((d) => (d === 'desc' ? 'asc' : 'desc'));
      } else {
        setOrden(campo);
        setDir('asc');
      }
    },
    [orden]
  );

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
    ordenarPor,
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