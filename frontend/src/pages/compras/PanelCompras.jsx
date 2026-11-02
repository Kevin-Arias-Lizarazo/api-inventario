import { Tabla, Badge, Paginacion, FilterBar, Cargando } from '../../components/ui';
import { fmtFecha, fmtMoneda } from '../../formato';
import { filtrosComprasIniciales, ESTADOS_PAGO } from './utilidades';

/**
 * Purchases list (each purchase is a supplier invoice): filters, paged table and pagination.
 * `paginado` is the page's useListaPaginada result.
 */
export default function PanelCompras({
  paginado,
  proveedores,
  cargando,
  error,
  onPagos,
  onDevolver,
  onVerDevoluciones,
  onEditar,
  onEliminar,
}) {
  const columnas = [
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (c) => fmtFecha(c.fecha) },
    {
      clave: 'numeroFactura',
      titulo: 'N° factura',
      orden: 'numeroFactura',
      render: (c) => c.numeroFactura || <span className="sin-dato">&mdash;</span>,
    },
    {
      clave: 'proveedor',
      titulo: 'Proveedor',
      orden: 'proveedor.nombre',
      render: (c) => (c.proveedor ? c.proveedor.nombre : <span className="sin-dato">Informal</span>),
    },
    {
      clave: 'total',
      titulo: 'Total',
      orden: 'total',
      render: (c) => (c.total == null ? <span className="sin-dato">&mdash;</span> : fmtMoneda(c.total)),
    },
    { clave: 'saldo', titulo: 'Saldo', orden: 'saldo', render: (c) => fmtMoneda(c.saldo) },
    {
      clave: 'estadoPago',
      titulo: 'Estado de pago',
      render: (c) => {
        const e = ESTADOS_PAGO[c.estadoPago] || ESTADOS_PAGO.PENDIENTE;
        return (
          <>
            <Badge tipo={e.badge}>{e.etiqueta}</Badge>
            {(c.notasMigracion || []).length > 0 && <> <Badge tipo="amarillo">Revisar</Badge></>}
          </>
        );
      },
    },
    {
      clave: 'acciones',
      titulo: '',
      render: (c) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => onPagos(c)}>
            Pagos
          </button>
          <button type="button" className="btn btn-borde" onClick={() => onEditar(c)}>
            {c.estadoPago === 'SIN_PRECIO' ? 'Registrar factura' : 'Editar'}
          </button>
          <button type="button" className="btn btn-borde" onClick={() => onDevolver(c)}>
            Devolver
          </button>
          <button type="button" className="btn btn-borde" onClick={() => onVerDevoluciones(c)}>
            Devoluciones
          </button>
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
            clave: 'estadoPago',
            etiqueta: 'Filtrar por estado de pago',
            opciones: [
              { valor: '', etiqueta: 'Todos los estados' },
              ...Object.entries(ESTADOS_PAGO).map(([valor, e]) => ({ valor, etiqueta: e.etiqueta })),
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
          { tipo: 'search', clave: 'q', etiqueta: 'Buscar por N° factura, proveedor u observación…' },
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
