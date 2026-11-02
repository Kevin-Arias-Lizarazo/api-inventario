import { NavLink, useLocation } from 'react-router-dom';
import Icono from './Iconos';

export default function SeccionTabs({ items }) {
  const location = useLocation();
  const actual = location.pathname + location.search;

  // A group with a single page needs no tabs.
  if (!items || items.length < 2) return null;

  return (
    <nav className="seccion-tabs" aria-label="Subsecciones">
      {items.map((i) => {
        const activo = i.end ? actual === i.to : actual.startsWith(i.to.split('?')[0]);
        return (
          <NavLink
            key={i.to}
            to={i.to}
            end={i.end}
            className={`seccion-tab ${activo ? 'seccion-tab-activo' : ''}`}
            aria-current={activo ? 'page' : undefined}
          >
            {i.icono && <Icono nombre={i.icono} tamano={15} />}
            {i.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
