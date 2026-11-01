import { Tabla, Badge, Paginacion, FilterBar, Cargando } from '../../components/ui';
import { fmtFecha, fmtMoneda } from '../../formato';
import { filtrosFacturasIniciales } from './utilidades';

/** "Facturas" tab: filters, paged table and pagination. `paginado` is the page's useListaPaginada result. */
export default function PanelFacturas({ paginado, proveedores, cargando, error, onEditar, onEliminar }) {
  const columnas = [
    {
      clave: 'numero',
      titulo: 'N° factura',
      orden: 'numero',
      render: (f) => f.numero || <span className="sin-dato">&mdash;</span>,
    },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (f) => fmtFecha(f.fecha) },
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      orden: 'proveedor.nombre',
      render: (f) => (f.proveedor ? f.proveedor.nombre : <span className="sin-dato">Informal</span>),
    },
    { clave: 'articulos', titulo: 'Artículos', render: (f) => (f.lineas || []).length },
    { clave: 'total', titulo: 'Total', orden: 'total', render: (f) => fmtMoneda(f.total) },
    {
      clave: 'estado',
      titulo: 'Estado',
      render: (f) => (f.compraId ? <Badge tipo="verde">Vinculada a compra</Badge> : <Badge tipo="neutro">Sin compra</Badge>),
    },
    {
      clave: 'acciones',
      titulo: '',
      render: (f) => (
        <div className="acciones">
          {!f.compraId && (
            <button type="button" className="btn btn-borde" onClick={() => onEditar(f)}>
              Editar
            </button>
          )}
          <button type="button" className="btn btn-peligro" onClick={() => onEliminar(f)}>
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
            clave: 'estadoPago',
            etiqueta: 'Filtrar por estado de pago',
            opciones: [
              { valor: '', etiqueta: 'Todos los estados' },
              { valor: 'PENDIENTE', etiqueta: 'Pendiente' },
              { valor: 'PARCIAL', etiqueta: 'Parcial' },
              { valor: 'PAGADA', etiqueta: 'Pagada' },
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
          { tipo: 'search', clave: 'q', etiqueta: 'Buscar por N° u observación…' },
        ]}
        filtros={paginado.filtros}
        onCambio={(nuevos) => paginado.setFiltros({ ...nuevos, q: (nuevos.q || '').trim() })}
        onLimpiar={() => paginado.setFiltros(filtrosFacturasIniciales)}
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
              vacio="No hay facturas registradas."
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
