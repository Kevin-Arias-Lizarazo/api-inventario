import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api';
import { useLista, useListaPaginada } from '../hooks';
import { Tabla, Paginacion, Cargando, Badge } from '../components/ui';
import { fmtFecha, fmtNumero } from '../formato';

// SSE resources that change the history; module-level so the subscription is not rebuilt each render.
const RECURSOS = ['asignaciones-herramientas', 'asignaciones-materiales', 'asignaciones-consumibles', 'entregas-epp'];

const TIPOS = [
  { valor: '', etiqueta: 'Todos los tipos' },
  { valor: 'HERRAMIENTA', etiqueta: 'Herramientas' },
  { valor: 'MATERIAL', etiqueta: 'Materiales' },
  { valor: 'CONSUMIBLE', etiqueta: 'Consumibles' },
  { valor: 'EPP', etiqueta: 'EPP' },
];

// Product catalog per kind (plain GET lists; read-only, no creation from here).
const CATALOGOS = {
  HERRAMIENTA: '/api/herramientas',
  MATERIAL: '/api/materiales',
  CONSUMIBLE: '/api/consumibles',
  EPP: '/api/epp',
};

const ETIQUETA_TIPO = {
  HERRAMIENTA: { texto: 'Herramienta', badge: 'azul' },
  MATERIAL: { texto: 'Material', badge: 'amarillo' },
  CONSUMIBLE: { texto: 'Consumible', badge: 'gris' },
  EPP: { texto: 'EPP', badge: 'verde' },
};

const ESTADOS = {
  ACTIVA: { texto: 'Activa', badge: 'azul' },
  DEVUELTA: { texto: 'Devuelta', badge: 'gris' },
  ENTREGADA: { texto: 'Entregada', badge: 'verde' },
  ANULADA: { texto: 'Anulada', badge: 'rojo' },
};

function useProductos(tipo) {
  const [productos, setProductos] = useState([]);
  useEffect(() => {
    const url = CATALOGOS[tipo];
    if (!url) {
      setProductos([]);
      return undefined;
    }
    let activo = true;
    get(url)
      .then((d) => {
        if (activo) setProductos(d || []);
      })
      .catch(() => {
        if (activo) setProductos([]);
      });
    return () => {
      activo = false;
    };
  }, [tipo]);
  return productos;
}

export default function HistorialAsignaciones() {
  const {
    lista,
    cargando,
    error,
    pagina,
    tamano,
    total,
    totalPaginas,
    setPagina,
    setTamano,
    filtros,
    setFiltros,
    limpiarFiltros,
    orden,
    dir,
    ordenarPor,
  } = useListaPaginada(RECURSOS, '/api/historial-asignaciones', 30, {}, {
    enUrl: true,
    ordenInicial: 'fecha',
    dirInicial: 'desc',
  });

  const { lista: empleados } = useLista('empleados', '/api/empleados');
  const { lista: proyectos } = useLista('proyectos', '/api/proyectos');
  const productos = useProductos(filtros.tipo ?? '');

  const cambiar = (clave, valor) => setFiltros({ ...filtros, [clave]: valor });

  const columnas = [
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (e) => fmtFecha(e.fecha) },
    {
      clave: 'tipo',
      titulo: 'Tipo',
      orden: 'tipo',
      render: (e) => {
        const t = ETIQUETA_TIPO[e.tipo];
        return <Badge tipo={t?.badge}>{t?.texto ?? e.tipo}</Badge>;
      },
    },
    {
      clave: 'producto',
      titulo: 'Ítem',
      orden: 'producto.nombre',
      render: (e) => {
        if (!e.producto) return <span className="sin-dato">&mdash;</span>;
        const nombre = e.producto.nombre || `#${e.producto.id}`;
        return (
          <>
            {e.tipo === 'HERRAMIENTA' ? (
              <Link to={`/inventario/herramientas/${e.producto.id}`}>{nombre}</Link>
            ) : (
              nombre
            )}
            {e.producto.codigo ? <small> · {e.producto.codigo}</small> : null}
          </>
        );
      },
    },
    { clave: 'cantidad', titulo: 'Cantidad', render: (e) => fmtNumero(e.cantidad) },
    {
      clave: 'destinatario',
      titulo: 'Destinatario',
      orden: 'destinatario.nombre',
      render: (e) => {
        const d = e.destinatario;
        if (!d) return <span className="sin-dato">&mdash;</span>;
        const nombre = d.nombre || `#${d.id}`;
        return d.tipo === 'EMPLEADO' ? (
          <Link to={`/empleados/${d.id}`}>{nombre}</Link>
        ) : (
          <>
            {nombre} <small>(proyecto)</small>
          </>
        );
      },
    },
    { clave: 'detalle', titulo: 'Detalle', render: (e) => e.detalle || <span className="sin-dato">&mdash;</span> },
    {
      clave: 'estado',
      titulo: 'Estado',
      render: (e) => {
        const s = ESTADOS[e.estado];
        return <Badge tipo={s?.badge}>{s?.texto ?? e.estado}</Badge>;
      },
    },
  ];

  return (
    <section>
      <div className="pagina-cabecera">
        <h2>Histórico de asignaciones</h2>
      </div>

      <div className="minuta-filtros">
        <select
          aria-label="Tipo"
          value={filtros.tipo ?? ''}
          onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value, productoId: '' })}
        >
          {TIPOS.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.etiqueta}
            </option>
          ))}
        </select>
        <select
          aria-label="Ítem"
          value={filtros.productoId ?? ''}
          disabled={!filtros.tipo}
          onChange={(e) => cambiar('productoId', e.target.value)}
        >
          <option value="">{filtros.tipo ? 'Todos los ítems' : 'Elija un tipo primero'}</option>
          {productos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
              {p.codigo ? ` · ${p.codigo}` : ''}
            </option>
          ))}
        </select>
        <select
          aria-label="Empleado"
          value={filtros.empleadoId ?? ''}
          onChange={(e) => cambiar('empleadoId', e.target.value)}
        >
          <option value="">Todos los empleados</option>
          {empleados.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.nombre}
            </option>
          ))}
        </select>
        <select
          aria-label="Proyecto"
          value={filtros.proyectoId ?? ''}
          onChange={(e) => cambiar('proyectoId', e.target.value)}
        >
          <option value="">Todos los proyectos</option>
          {proyectos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Desde"
          title="Desde"
          value={filtros.fechaDesde ?? ''}
          onChange={(e) => cambiar('fechaDesde', e.target.value)}
        />
        <input
          type="date"
          aria-label="Hasta"
          title="Hasta"
          value={filtros.fechaHasta ?? ''}
          onChange={(e) => cambiar('fechaHasta', e.target.value)}
        />
        <input
          type="search"
          aria-label="Buscar en el histórico"
          placeholder="Buscar ítem, código, destinatario o detalle…"
          value={filtros.q ?? ''}
          onChange={(e) => cambiar('q', e.target.value)}
        />
        <label>
          <input
            type="checkbox"
            aria-label="Incluir anuladas"
            checked={filtros.incluirAnuladas === 'true'}
            onChange={(e) => cambiar('incluirAnuladas', e.target.checked ? 'true' : '')}
          />{' '}
          Incluir anuladas
        </label>
        <button type="button" className="btn btn-borde" onClick={limpiarFiltros}>
          Limpiar
        </button>
      </div>

      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <Tabla
          columnas={columnas}
          filas={lista}
          vacio="No hay asignaciones ni entregas con estos filtros."
          orden={orden}
          dir={dir}
          onOrdenar={ordenarPor}
          claveFila={(e) => `${e.tipo}-${e.id}`}
          atributosFila={(e) =>
            e.estado === 'ANULADA' ? { title: `Anulada${e.motivoAnulacion ? `: ${e.motivoAnulacion}` : ''}` } : {}
          }
        />
      )}
      <Paginacion
        pagina={pagina}
        total={total}
        totalPaginas={totalPaginas}
        tamano={tamano}
        onPagina={setPagina}
        onTamano={setTamano}
      />
    </section>
  );
}
