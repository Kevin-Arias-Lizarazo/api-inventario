import { Link } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import Alertas from '../pages/Alertas';
import Icono from '../components/Iconos';
import { GRUPOS, GRUPO_ADMIN } from '../secciones';

export default function Home({ nivel }) {
  const grupos = nivel === 'ADMIN' ? [...GRUPOS, GRUPO_ADMIN] : GRUPOS;
  const secciones = grupos.filter((g) => g.id !== 'general');

  return (
    <section>
      <Dashboard />
      <Alertas />
      <h2>Secciones</h2>
      <div className="grid-secciones">
        {secciones.map((g) => (
          <div className="tarjeta-seccion" key={g.id}>
            <h3 className="tarjeta-seccion-titulo">
              <Icono nombre={g.icono} tamano={20} />
              {g.label}
            </h3>
            <ul className="lista-enlaces">
              {g.items.map((i) => (
                <li key={i.to}>
                  <Link to={i.to} className="enlace-con-icono">
                    <Icono nombre={i.icono} tamano={15} />
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
