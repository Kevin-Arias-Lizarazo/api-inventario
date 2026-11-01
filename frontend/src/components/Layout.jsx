import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-contexto';
import { NAV, NAV_ADMIN } from '../secciones';

const ETIQUETA_NIVEL = { ADMIN: 'Admin', SUPERVISOR: 'Supervisor', USUARIO: 'Usuario', LECTOR: 'Lector' };

function seccionActiva(nav, path) {
  return nav.find((s) => {
    const base = s.prefijo || s.to;
    if (s.end) return path === s.to;
    return path === base || path.startsWith(base + '/') || path.startsWith(base + '?');
  }) || nav[0];
}

function esCampoEditable(el) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export default function Layout({ nivel }) {
  const { usuario, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [q, setQ] = useState('');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const campoBusqueda = useRef(null);
  const path = location.pathname + location.search;

  const nav = nivel === 'ADMIN' ? [...NAV, NAV_ADMIN] : NAV;
  const activo = seccionActiva(nav, path);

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
        <nav aria-label="Secciones">
          {nav.map((s) => {
            const esActivo = activo === s;
            return (
              <div key={s.to} className="grupo-sector">
                <NavLink
                  to={s.to}
                  end={s.end}
                  className={`nav-item ${esActivo ? 'nav-item-activo' : ''}`}
                  aria-current={esActivo ? 'true' : undefined}
                >
                  <span className="nav-label">{s.label}</span>
                  {s.descripcion && <span className="nav-descripcion">{s.descripcion}</span>}
                </NavLink>
                {esActivo && s.items.length > 0 && (
                  <div className="submenu">
                    {s.items.map((i) => (
                      <NavLink
                        key={i.to}
                        to={i.to}
                        end={i.end}
                        className={({ isActive }) =>
                          `submenu-item ${isActive ? 'submenu-item-activo' : ''}`
                        }
                      >
                        {i.label}
                      </NavLink>
                    ))}
                  </div>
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
          <NavLink to="/mi-cuenta" className="btn btn-borde btn-bloque">
            Mi cuenta
          </NavLink>
          <button type="button" className="btn btn-borde btn-bloque" onClick={() => logout()}>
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
            ☰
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
          <NavLink to="/buscar" className="btn btn-borde">Búsqueda</NavLink>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
