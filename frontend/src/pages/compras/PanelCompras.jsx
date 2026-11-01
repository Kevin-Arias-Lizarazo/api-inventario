import { Tabla, Badge, Paginacion, FilterBar, Cargando } from '../../components/ui';
import { fmtFecha } from '../../formato';
import { filtrosComprasIniciales } from './utilidades';

/** "Compras" tab: filters, paged table and pagination. `paginado` is the page's useListaPaginada result. */
export default function PanelCompras({
  paginado,
  proveedores,
  cargando,
  error,
  onDevolver,
  onVerDevoluciones,
  onEditar,
  onEliminar,
}) {
  const columnas = [
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (c) => fmtFecha(c.fecha) },
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      orden: 'proveedor.nombre',
      render: (c) => (c.proveedor ? c.proveedor.nombre : <span className="sin-dato">&mdash;</span>),
    },
    { clave: 'articulos', titulo: 'Artículos', render: (c) => (c.lineas || []).length },
    {
      clave: 'estado',
      titulo: 'Estado',
      render: (c) =>
        c.facturaId ? <Badge tipo="verde">Facturada</Badge> : <Badge tipo="amarillo">Sin facturar</Badge>,
    },
    { clave: 'observacion', titulo: 'Observación' },
    {
      clave: 'acciones',
      titulo: '',
      render: (c) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => onDevolver(c)}>
            Devolver
          </button>
          <button type="button" className="btn btn-borde" onClick={() => onVerDevoluciones(c)}>
            Devoluciones
          </button>
          {!c.facturaId && (
            <button type="button" className="btn btn-borde" onClick={() => onEditar(c)}>
              Editar
            </button>
          )}
          <button type="button" className="btn btn-peligro" onClick={() => onEliminar(c)}>
            Eliminar
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <FilterBar
        campos={[
          {
            tipo: 'select',
            clave: 'facturada',
            etiqueta: 'Filtrar por estado',
            opciones: [
              { valor: '', etiqueta: 'Todos los estados' },
              { valor: 'false', etiqueta: 'Sin facturar' },
              { valor: 'true', etiqueta: 'Facturadas' },
            ],
          },
          {
            tipo: 'select',
            clave: 'proveedorId',
            etiqueta: 'Filtrar por proveedor',
            opciones: [
              { valor: '', etiqueta: 'Todos los proveedores' },
              ...proveedores.map((p) => ({ valor: String(p.id), etiqueta: p.nombre })),
            ],
          },
          { tipo: 'date', clave: 'fecha', etiqueta: 'Filtrar por fecha' },
          { tipo: 'search', clave: 'q', etiqueta: 'Buscar…' },
        ]}
        filtros={paginado.filtros}
        onCambio={(nuevos) => paginado.setFiltros({ ...nuevos, q: (nuevos.q || '').trim() })}
        onLimpiar={() => paginado.setFiltros(filtrosComprasIniciales)}
      />

      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <>
          {paginado.cargando && <Cargando />}
          {!paginado.cargando && paginado.error && <p className="texto-error">{paginado.error}</p>}
          {!paginado.cargando && !paginado.error && (
            <Tabla
              columnas={columnas}
              filas={paginado.lista}
              vacio="No hay compras registradas."
              orden={paginado.orden}
              dir={paginado.dir}
              onOrdenar={paginado.ordenarPor}
            />
          )}
          <Paginacion
            pagina={paginado.pagina}
            total={paginado.total}
            totalPaginas={paginado.totalPaginas}
            tamano={paginado.tamano}
            onPagina={paginado.setPagina}
            onTamano={paginado.setTamano}
          />
        </>
      )}
    </>
  );
}
