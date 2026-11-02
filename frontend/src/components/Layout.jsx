import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-contexto';
import { GRUPOS, GRUPO_ADMIN, itemDeRuta } from '../secciones';
import Icono from './Iconos';

const ETIQUETA_NIVEL = { ADMIN: 'Admin', SUPERVISOR: 'Supervisor', USUARIO: 'Usuario', LECTOR: 'Lector' };
const CLAVE_PLEGADOS = 'menu-grupos-plegados';

function esCampoEditable(el) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

function leerPlegados() {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_PLEGADOS) || '[]');
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}

export default function Layout({ nivel }) {
  const { usuario, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [q, setQ] = useState('');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [plegados, setPlegados] = useState(leerPlegados);
  const campoBusqueda = useRef(null);
  const path = location.pathname + location.search;

  const grupos = nivel === 'ADMIN' ? [...GRUPOS, GRUPO_ADMIN] : GRUPOS;
  const actual = itemDeRuta(grupos, path);

  // On small screens the side menu is a drawer: close it after every navigation.
  useEffect(() => {
    setMenuAbierto(false);
  }, [path]);

  // "/" jumps to the search box (unless the user is typing somewhere); Escape closes the drawer.
  useEffect(() => {
    const teclado = (e) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !esCampoEditable(document.activeElement)) {
        e.preventDefault();
        campoBusqueda.current?.focus();
      } else if (e.key === 'Escape') {
        setMenuAbierto(false);
      }
    };
    document.addEventListener('keydown', teclado);
    return () => document.removeEventListener('keydown', teclado);
  }, []);

  function alternarGrupo(id) {
    setPlegados((previos) => {
      const nuevos = new Set(previos);
      if (nuevos.has(id)) nuevos.delete(id);
      else nuevos.add(id);
      try {
        localStorage.setItem(CLAVE_PLEGADOS, JSON.stringify([...nuevos]));
      } catch {
        /* storage unavailable: the choice lasts until reload */
      }
      return nuevos;
    });
  }

  function buscar(e) {
    e.preventDefault();
    navigate(q.trim() ? `/buscar?q=${encodeURIComponent(q.trim())}` : '/buscar');
  }

  return (
    <div className={`app ${menuAbierto ? 'menu-abierto' : ''}`}>
      <a className="saltar-contenido" href="#contenido-principal">
        Saltar al contenido
      </a>
      <aside className="barra-lateral" id="menu-principal">
        <div className="logo">
          <span className="logo-icono">INV</span>
          <div>
            <strong>Inventario</strong>
            <small>Gestión integral</small>
          </div>
        </div>
        <nav aria-label="Secciones" className="menu-grupos">
          {grupos.map((g) => {
            const contieneActual = actual?.grupo === g;
            // The group of the current page always stays open.
            const abierto = contieneActual || !plegados.has(g.id);
            const idLista = `grupo-${g.id}`;
            return (
              <div key={g.id} className={`menu-grupo ${contieneActual ? 'menu-grupo-actual' : ''}`}>
                <button
                  type="button"
                  className="menu-grupo-titulo"
                  aria-expanded={abierto}
                  aria-controls={idLista}
                  onClick={() => alternarGrupo(g.id)}
                  disabled={contieneActual}
                  title={contieneActual ? 'Contiene la página actual' : undefined}
                >
                  <Icono nombre={g.icono} />
                  <span>{g.label}</span>
                  <Icono nombre="flecha" tamano={14} className={`menu-flecha ${abierto ? 'menu-flecha-abierta' : ''}`} />
                </button>
                {abierto && (
                  <ul id={idLista} className="menu-items">
                    {g.items.map((i) => {
                      const activo = actual?.item === i;
                      return (
                        <li key={i.to}>
                          <NavLink
                            to={i.to}
                            end={i.end}
                            className={`menu-item ${activo ? 'menu-item-activo' : ''}`}
                            aria-current={activo ? 'page' : undefined}
                          >
                            <Icono nombre={i.icono} tamano={16} />
                            <span>{i.label}</span>
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
        <div className="barra-pie">
          <div className="usuario-actual">
            <strong>{usuario.username}</strong>
            <span>{ETIQUETA_NIVEL[usuario.nivel] || usuario.nivel}</span>
          </div>
          <NavLink to="/mi-cuenta" className="btn btn-borde btn-bloque btn-con-icono">
            <Icono nombre="cuenta" tamano={16} />
            Mi cuenta
          </NavLink>
          <button type="button" className="btn btn-borde btn-bloque btn-con-icono" onClick={() => logout()}>
            <Icono nombre="salir" tamano={16} />
            Cerrar sesión
          </button>
        </div>
      </aside>
      <div className="menu-velo" onClick={() => setMenuAbierto(false)} aria-hidden="true" />
      <main className="contenido" id="contenido-principal" tabIndex={-1}>
        <header className="barra-superior">
          <button
            type="button"
            className="btn btn-borde btn-menu"
            aria-label={menuAbierto ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={menuAbierto}
            aria-controls="menu-principal"
            onClick={() => setMenuAbierto((v) => !v)}
          >
            <Icono nombre="menu" tamano={20} />
          </button>
          <form className="busqueda-superior" onSubmit={buscar} role="search">
            <input
              ref={campoBusqueda}
              type="search"
              placeholder="Buscar en el inventario…  ( / )"
              aria-label="Buscar en el inventario"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </form>
          <NavLink to="/buscar" className="btn btn-borde btn-con-icono">
            <Icono nombre="buscar" tamano={16} />
            Búsqueda
          </NavLink>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
