import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, hoy, primerDiaMes } from '../api';
import { useEventos } from '../eventos-contexto';
import { Badge, Cargando } from '../components/ui';
import { fmtMoneda } from '../formato';

// Inventory page for each category returned by the dashboard.
const RUTA_CATEGORIA = {
  MATERIAL: '/inventario/materiales',
  CONSUMIBLE: '/inventario/consumibles',
  EPP: '/inventario/epp',
  HERRAMIENTA: '/inventario/herramientas',
};

export default function Dashboard() {
  const { suscribir } = useEventos();
  const [data, setData] = useState(null);
  const [desde, setDesde] = useState(primerDiaMes);
  const [hasta, setHasta] = useState(hoy());
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (desde) q.set('desde', desde);
      if (hasta) q.set('hasta', hasta);
      setData(await get(`/api/dashboard?${q}`));
      setError(null);
    } catch (e) { setError(e.message); }
  }, [desde, hasta]);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => suscribir(
    ['materiales', 'consumibles', 'epp', 'herramientas', 'compras', 'ajustes'],
    () => cargar()
  ), [suscribir, cargar]);

  if (error) return <p className="texto-error">{error}</p>;
  if (!data) return <Cargando />;

  return (
    <section>
      <div className="pagina-cabecera">
        <h2>Dashboard</h2>
        <div className="filtros">
          <input type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} />
          <input type="date" aria-label="Hasta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          <button type="button" className="btn btn-borde" onClick={cargar}>Actualizar</button>
        </div>
      </div>
      <div className="panel-valor">
        <div className="valor-item"><span>Valor inventario</span><strong>{fmtMoneda(data.valorInventario)}</strong></div>
        <Link className="valor-item" to="/inventario/herramientas"><span>Productos</span><strong>{data.totalProductos}</strong></Link>
        <div className="valor-item"><span>Sin costo</span><strong>{data.productosSinCosto}</strong></div>
        {/* The alerts panel has no route of its own: it is rendered below this dashboard on the home page. */}
        <a className="valor-item" href="#alertas-reposicion">
          <span>Alertas stock</span><strong><Badge tipo="rojo">{data.alertasReposicion}</Badge></strong>
        </a>
        <a className="valor-item" href="#alertas-vencimientos">
          <span>EPP por vencer</span><strong><Badge tipo="amarillo">{data.alertasVencimientoEpp}</Badge></strong>
        </a>
        <Link className="valor-item" to="/compras"><span>Gasto en compras (rango)</span><strong>{fmtMoneda(data.gastoFacturasRango)}</strong></Link>
        <Link className="valor-item" to="/compras"><span>Compras (rango)</span><strong>{data.comprasRango}</strong></Link>
      </div>
      <h3>Valor por categoría</h3>
      <div className="panel-valor">
        {(data.valorPorCategoria || []).map((c) => {
          const contenido = (
            <>
              <span>{c.tipo} ({c.cantidad})</span>
              <strong>{fmtMoneda(c.valor)}</strong>
            </>
          );
          const ruta = RUTA_CATEGORIA[c.tipo];
          return ruta ? (
            <Link className="valor-item" key={c.tipo} to={ruta}>{contenido}</Link>
          ) : (
            <div className="valor-item" key={c.tipo}>{contenido}</div>
          );
        })}
      </div>
    </section>
  );
}
