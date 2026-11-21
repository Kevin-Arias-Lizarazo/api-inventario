import SeccionTabs from '../components/SeccionTabs';
import { TABS_COMPRAS } from '../secciones';
import { useState } from 'react';
import { post, put, del, hoy } from '../api';
import { useLista, useListaPaginada } from '../hooks';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Paginacion, FilterBar, Cargando } from '../components/ui';
import SelectorProducto from '../components/SelectorProducto';
import { confirmar, avisar } from '../components/dialogos-api';
import { centavosAPesosTexto, fmtFecha, fmtMoneda, pesosACentavos } from '../formato';

const TIPOS = [
  { valor: 'MATERIAL', etiqueta: 'Material' },
  { valor: 'CONSUMIBLE', etiqueta: 'Consumible' },
  { valor: 'EPP', etiqueta: 'EPP' },
  { valor: 'HERRAMIENTA', etiqueta: 'Herramienta' },
  { valor: 'ROPA', etiqueta: 'Ropa' },
];
const lineaVacia = () => ({ tipo: 'MATERIAL', productoId: '', descripcion: '', cantidad: '', costoUnitario: '' });
const inicial = () => ({ fecha: hoy(), observacion: '', proveedorId: '', lineas: [lineaVacia()] });
const filtrosIniciales = { proveedorId: '', fecha: '', q: '' };

export default function OrdenesCompra() {
  const { lista: proveedores } = useLista('proveedores', '/api/proveedores');
  const {
    lista,
    cargando,
    error,
    pagina,
    tamano,
    total,
    totalPaginas,
    filtros,
    setFiltros,
    setPagina,
    setTamano,
    recargar,
    orden,
    dir,
    ordenarPor,
  } = useListaPaginada(['ordenes-compra', 'proveedores'], '/api/ordenes-compra/paginado', 30, filtrosIniciales, {
    enUrl: true,
  });
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(inicial);
  const [errores, setErrores] = useState(null);

  function setLinea(i, patch) {
    setForm((f) => { const lineas = [...f.lineas]; lineas[i] = { ...lineas[i], ...patch }; return { ...f, lineas }; });
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    const sinProducto = form.lineas.some((l) => l.tipo !== 'ROPA' && !l.productoId);
    if (sinProducto) {
      setErrores(['Seleccione un producto en cada artículo (usa el buscador "Usar")']);
      return;
    }
    try {
      const cuerpo = {
        fecha: form.fecha,
        observacion: form.observacion,
        proveedor: form.proveedorId ? { id: Number(form.proveedorId) } : null,
        lineas: form.lineas.map((l) => ({
          tipo: l.tipo,
          productoId: l.productoId ? Number(l.productoId) : null,
          descripcion: l.descripcion,
          cantidad: Number(l.cantidad),
          // C5: typed pesos -> integer cents.
          costoUnitario: pesosACentavos(l.costoUnitario),
        })),
      };
      if (editando) await put(`/api/ordenes-compra/${editando.id}`, cuerpo);
      else await post('/api/ordenes-compra', cuerpo);
      setAbierto(false); await recargar();
    } catch (err) { setErrores([err.message]); }
  }

  async function eliminar(item) {
    if (!await confirmar(`¿Eliminar orden #${item.id}?`)) return;
    try { await del(`/api/ordenes-compra/${item.id}`); await recargar(); }
    catch (err) { avisar(err.message); }
  }

  const columnas = [
    { clave: 'id', titulo: '#', orden: 'id' },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (o) => fmtFecha(o.fecha) },
    { clave: 'proveedor', titulo: 'Proveedor', orden: 'proveedor.nombre', render: (o) => o.proveedor?.nombre || '—' },
    { clave: 'lineas', titulo: 'Artículos', render: (o) => (o.lineas || []).length },
    { clave: 'total', titulo: 'Total est.', orden: 'total', render: (o) => fmtMoneda(o.total) },
    {
      clave: 'acciones', titulo: '',
      render: (o) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => {
            setEditando(o);
            setForm({
              fecha: o.fecha,
              observacion: o.observacion || '',
              proveedorId: o.proveedor ? String(o.proveedor.id) : '',
              lineas: (o.lineas || []).map((l) => ({
                tipo: l.tipo, productoId: l.productoId || '', descripcion: l.descripcion || '',
                cantidad: l.cantidad, costoUnitario: centavosAPesosTexto(l.costoUnitario),
              })),
            });
            setErrores(null); setAbierto(true);
          }}>Editar</button>
          <button type="button" className="btn btn-peligro" onClick={() => eliminar(o)}>Eliminar</button>
        </div>
      ),
    },
  ];

  return (
    <section>
      <SeccionTabs items={TABS_COMPRAS} />
      <div className="pagina-cabecera">
        <h2>Órdenes de compra</h2>
        <button type="button" className="btn btn-primario" onClick={() => { setEditando(null); setForm(inicial()); setErrores(null); setAbierto(true); }}>+ Nueva orden</button>
      </div>
      <p className="texto-aviso">Documento simple con costos estimados. No mueve stock.</p>
      <FilterBar
        campos={[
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
        filtros={filtros}
        onCambio={(nuevos) => setFiltros({ ...nuevos, q: (nuevos.q || '').trim() })}
        onLimpiar={() => setFiltros(filtrosIniciales)}
      />
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <Tabla columnas={columnas} filas={lista} vacio="No hay órdenes." orden={orden} dir={dir} onOrdenar={ordenarPor} />
      )}
      <Paginacion
        pagina={pagina}
        total={total}
        totalPaginas={totalPaginas}
        tamano={tamano}
        onPagina={setPagina}
        onTamano={setTamano}
      />
      <Modal titulo={editando ? 'Editar orden' : 'Nueva orden'} abierto={abierto} onCerrar={() => setAbierto(false)} ancho={760}>
        <form className="form" onSubmit={guardar}>
          <div className="form-grid">
            <div className="campo"><label>Fecha *</label>
              <input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} required />
            </div>
            <div className="campo"><label>Proveedor</label>
              <select value={form.proveedorId} onChange={(e) => setForm({ ...form, proveedorId: e.target.value })}>
                <option value="">Sin proveedor</option>
                {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
          </div>
          <div className="campo"><label>Observación</label>
            <input type="text" value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} />
          </div>
          {form.lineas.map((l, i) => (
            <div key={i} className="linea-articulo">
              <div className="form-grid">
                <div className="campo"><label>Tipo</label>
                  <select value={l.tipo} onChange={(e) => setLinea(i, { tipo: e.target.value, productoId: '', descripcion: '' })}>
                    {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
                  </select>
                </div>
                <div className="campo"><label>Cantidad *</label>
                  <input type="number" min="1" value={l.cantidad} onChange={(e) => setLinea(i, { cantidad: e.target.value })} required />
                </div>
                <div className="campo"><label>Costo unit. *</label>
                  <input type="number" min="0" step="0.01" value={l.costoUnitario} onChange={(e) => setLinea(i, { costoUnitario: e.target.value })} required />
                </div>
              </div>
              {l.tipo === 'ROPA' ? (
                <div className="campo"><label>Descripción *</label>
                  <input type="text" value={l.descripcion} onChange={(e) => setLinea(i, { descripcion: e.target.value })} required />
                </div>
              ) : (
                <SelectorProducto
                  tipo={l.tipo}
                  seleccionado={l.descripcion}
                  onUsar={({ productoId, nombre }) => setLinea(i, { productoId, descripcion: nombre })}
                />
              )}
              {l.descripcion && <p className="texto-aviso">{l.descripcion}</p>}
            </div>
          ))}
          <button type="button" className="btn btn-borde" onClick={() => setForm((f) => ({ ...f, lineas: [...f.lineas, lineaVacia()] }))}>+ Línea</button>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>Cancelar</button>
            <button type="submit" className="btn btn-primario">Guardar</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
