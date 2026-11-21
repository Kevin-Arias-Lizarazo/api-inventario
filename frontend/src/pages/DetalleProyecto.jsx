import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, post, put, del, hoy } from '../api';
import { useAuth } from '../auth/auth-contexto';
import { useEventos } from '../eventos-contexto';
import Modal from '../components/Modal';
import { Tabla, Badge, Cargando, Microsofto } from '../components/ui';
import { confirmar, avisar } from '../components/dialogos-api';
import { centavosAPesosTexto, fmtFecha, fmtMoneda, fmtNumero, pesosACentavos } from '../formato';

// Resources whose changes alter the project detail (SSE).
const RECURSOS = [
  'proyectos', 'gastos-proyecto', 'categorias-gasto', 'minutas', 'contratos',
  'asignaciones-materiales', 'asignaciones-consumibles', 'materiales', 'consumibles',
];

const inicialGasto = () => ({ fecha: hoy(), categoriaId: '', descripcion: '', proveedorId: '', monto: '' });

export default function DetalleProyecto() {
  const { id } = useParams();
  const { usuario } = useAuth();
  const { suscribir } = useEventos();
  const puedeEscribir = usuario?.nivel !== 'LECTOR';

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const [categorias, setCategorias] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(inicialGasto);
  const [errores, setErrores] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (desde) q.set('fechaDesde', desde);
      if (hasta) q.set('fechaHasta', hasta);
      const qs = q.toString();
      setData(await get(`/api/proyectos/${id}/detalle${qs ? `?${qs}` : ''}`));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [id, desde, hasta]);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => suscribir(RECURSOS, () => cargar()), [suscribir, cargar]);

  async function cargarCatalogos() {
    try {
      const [cats, provs] = await Promise.all([get('/api/categorias-gasto'), get('/api/proveedores')]);
      setCategorias(cats);
      setProveedores(provs);
    } catch (e) {
      setErrores([e.message]);
    }
  }

  function abrirNuevo() {
    setEditando(null);
    setForm(inicialGasto());
    setErrores(null);
    setAbierto(true);
    cargarCatalogos();
  }

  function abrirEdicion(g) {
    setEditando(g);
    setForm({
      fecha: g.fecha ? String(g.fecha).slice(0, 10) : hoy(),
      categoriaId: g.categoria ? String(g.categoria.id) : '',
      descripcion: g.descripcion || '',
      proveedorId: g.proveedor ? String(g.proveedor.id) : '',
      monto: centavosAPesosTexto(g.monto),
    });
    setErrores(null);
    setAbierto(true);
    cargarCatalogos();
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    const cuerpo = {
      proyectoId: Number(id),
      fecha: form.fecha,
      categoriaId: form.categoriaId ? Number(form.categoriaId) : null,
      descripcion: form.descripcion,
      proveedorId: form.proveedorId ? Number(form.proveedorId) : null,
      // C5: typed pesos -> integer cents.
      monto: pesosACentavos(form.monto),
    };
    try {
      if (editando) await put(`/api/gastos-proyecto/${editando.id}`, cuerpo);
      else await post('/api/gastos-proyecto', cuerpo);
      setAbierto(false);
      await cargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function anular(g) {
    if (!await confirmar(`¿Anular el gasto "${g.descripcion || g.categoria?.nombre || g.id}" por ${fmtMoneda(g.monto)}?`)) return;
    try {
      await del(`/api/gastos-proyecto/${g.id}`);
      await cargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  if (error) return <p className="texto-error">{error}</p>;
  if (!data) return <Cargando />;

  const { proyecto, materiales, empleados, otrosGastos, totales } = data;
  // Active categories, plus the current one when editing an expense whose category was deactivated.
  const opcionesCategoria = categorias.filter((c) => c.activo || String(c.id) === form.categoriaId);

  const columnasMateriales = [
    { clave: 'fecha', titulo: 'Fecha', render: (m) => fmtFecha(m.fecha) },
    { clave: 'tipo', titulo: 'Tipo', render: (m) => (m.tipo === 'MATERIAL' ? 'Material' : 'Consumible') },
    { clave: 'nombre', titulo: 'Producto', render: (m) => m.nombre || <span className="sin-dato">—</span> },
    { clave: 'cantidad', titulo: 'Cantidad', render: (m) => `${fmtNumero(m.cantidad)}${m.unidad ? ` ${m.unidad}` : ''}` },
    {
      clave: 'precioUnitario',
      titulo: 'Precio unitario',
      render: (m) => (m.precioUnitario == null ? <span className="sin-dato">Sin costo</span> : (
        <>
          {fmtMoneda(m.precioUnitario)}{' '}
          {m.precioEstimado && <Badge tipo="amarillo">estimado</Badge>}
        </>
      )),
    },
    { clave: 'subtotal', titulo: 'Subtotal', render: (m) => (m.subtotal == null ? <span className="sin-dato">—</span> : fmtMoneda(m.subtotal)) },
  ];

  const columnasEmpleados = [
    { clave: 'nombre', titulo: 'Empleado', render: (e) => <Link to={`/empleados/${e.empleadoId}`}>{e.nombre || `Empleado #${e.empleadoId}`}</Link> },
    { clave: 'diasAsignados', titulo: 'Días', render: (e) => fmtNumero(e.diasAsignados) },
    {
      clave: 'salarioMensual',
      titulo: 'Salario mensual',
      render: (e) => (e.salarioMensual == null ? <span className="sin-dato">Sin contrato activo</span> : fmtMoneda(e.salarioMensual)),
    },
    {
      clave: 'costoEstimado',
      titulo: 'Costo estimado',
      render: (e) => (e.costoEstimado == null ? <span className="sin-dato">—</span> : fmtMoneda(e.costoEstimado)),
    },
  ];

  const columnasGastos = [
    { clave: 'fecha', titulo: 'Fecha', render: (g) => fmtFecha(g.fecha) },
    { clave: 'categoria', titulo: 'Categoría', render: (g) => g.categoria?.nombre || <span className="sin-dato">—</span> },
    { clave: 'descripcion', titulo: 'Descripción', render: (g) => g.descripcion || <span className="sin-dato">—</span> },
    { clave: 'proveedor', titulo: 'Proveedor', render: (g) => g.proveedor?.nombre || <span className="sin-dato">—</span> },
    { clave: 'monto', titulo: 'Monto', render: (g) => fmtMoneda(g.monto) },
    ...(puedeEscribir ? [{
      clave: 'acciones',
      titulo: '',
      render: (g) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => abrirEdicion(g)}>Editar</button>
          <button type="button" className="btn btn-peligro" onClick={() => anular(g)}>Anular</button>
        </div>
      ),
    }] : []),
  ];

  return (
    <section>
      <div className="pagina-cabecera">
        <h2>{proyecto.nombre || `Proyecto #${proyecto.id}`}</h2>
        <Link to="/proyectos" className="btn btn-borde">← Volver a proyectos</Link>
      </div>

      <div className="panel-detalle">
        <dl className="dl-detalle">
          <dt>Código</dt><dd>{proyecto.codigo || '—'}</dd>
          <dt>Cliente</dt><dd>{proyecto.cliente || '—'}</dd>
          <dt>Estado</dt>
          <dd>{proyecto.estado === 'FINALIZADO' ? <Badge tipo="gris">Finalizado</Badge> : <Badge tipo="verde">Activo</Badge>}</dd>
          <dt>Inicio</dt><dd>{fmtFecha(proyecto.fechaInicio)}</dd>
          <dt>Fin</dt><dd>{fmtFecha(proyecto.fechaFin)}</dd>
        </dl>
      </div>

      <div className="filtros">
        <label>
          Desde{' '}
          <input type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label>
          Hasta{' '}
          <input type="date" aria-label="Hasta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        {(desde || hasta) && (
          <button type="button" className="btn btn-borde" onClick={() => { setDesde(''); setHasta(''); }}>Limpiar</button>
        )}
      </div>

      <div className="panel-valor">
        <div className="valor-item"><span>Materiales</span><strong>{fmtMoneda(totales.materiales)}</strong></div>
        <div className="valor-item"><span>Mano de obra</span><strong>{fmtMoneda(totales.manoDeObra)}</strong></div>
        <div className="valor-item"><span>Otros gastos</span><strong>{fmtMoneda(totales.otrosGastos)}</strong></div>
        <div className="valor-item"><span>Total</span><strong>{fmtMoneda(totales.total)}</strong></div>
      </div>

      <h3>Materiales y consumibles</h3>
      <Tabla
        columnas={columnasMateriales}
        filas={materiales}
        claveFila={(m) => `${m.tipo}-${m.asignacionId}`}
        vacio="No hay materiales ni consumibles asignados."
      />

      <h3>Empleados</h3>
      <p className="texto-aviso">Costo estimado = salario mensual / 30 × días con minuta en el proyecto.</p>
      <Tabla
        columnas={columnasEmpleados}
        filas={empleados}
        claveFila={(e) => e.empleadoId}
        vacio="No hay minutas registradas en este proyecto."
      />

      <div className="pagina-cabecera">
        <h3>Otros gastos</h3>
        {puedeEscribir && (
          <button type="button" className="btn btn-primario" onClick={abrirNuevo}>+ Nuevo gasto</button>
        )}
      </div>
      <Tabla columnas={columnasGastos} filas={otrosGastos} vacio="No hay otros gastos registrados." />

      <Modal titulo={editando ? 'Editar gasto' : 'Nuevo gasto'} abierto={abierto} onCerrar={() => setAbierto(false)}>
        <form className="form" onSubmit={guardar}>
          <div className="form-grid">
            <div className="campo">
              <label>Fecha *</label>
              <input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} required />
            </div>
            <div className="campo">
              <label>Categoría *</label>
              <select value={form.categoriaId} onChange={(e) => setForm({ ...form, categoriaId: e.target.value })} required>
                <option value="">Seleccione…</option>
                {opcionesCategoria.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.nombre}{c.activo ? '' : ' (inactiva)'}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="campo">
            <label>Descripción</label>
            <input type="text" value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} />
          </div>
          <div className="form-grid">
            <div className="campo">
              <label>Proveedor</label>
              <select value={form.proveedorId} onChange={(e) => setForm({ ...form, proveedorId: e.target.value })}>
                <option value="">Sin proveedor</option>
                {proveedores.map((p) => <option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
              </select>
            </div>
            <div className="campo">
              <label>Monto *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={form.monto}
                onChange={(e) => setForm({ ...form, monto: e.target.value })}
                required
              />
            </div>
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>Cancelar</button>
            <button type="submit" className="btn btn-primario">{editando ? 'Guardar cambios' : 'Registrar gasto'}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
