import SeccionTabs from '../components/SeccionTabs';
import { TABS_ASIGNACIONES } from '../secciones';
import { useState } from 'react';
import { post, put, del, hoy, subirArchivo, firmaAArchivo } from '../api';
import { useLista, useListaPaginada } from '../hooks';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Badge, MiniImagen, Paginacion, FilterBar, Cargando } from '../components/ui';
import SelectEmpleado from '../components/SelectEmpleado';
import SubidaImagen from '../components/SubidaImagen';
import SignaturePad from '../components/SignaturePad';
import { confirmar, avisar } from '../components/dialogos-api';
import { fmtFecha } from '../formato';

const inicial = () => ({ fecha: hoy(), empleadoId: null, eppId: null, fechaVencimiento: '', observacion: '', fotoUrl: null, firma: null });

function aDominio(f) {
  const { empleadoId, eppId, ...resto } = f;
  return {
    ...resto,
    empleado: empleadoId ? { id: empleadoId } : null,
    epp: eppId ? { id: eppId } : null,
  };
}

export default function EntregasEpp() {
  const { lista: empleados } = useLista('empleados', '/api/empleados?contratados=true');
  const { lista: empleadosFiltro } = useLista('empleados', '/api/empleados');
  const { lista: epps } = useLista(['epp', 'entregas-epp'], '/api/epp');
  const filtrosIniciales = { fechaDesde: '', fechaHasta: '', empleadoId: '', eppId: '' };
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
    setOrden,
    dir,
    setDir,
    ordenarPor,
  } = useListaPaginada(['entregas-epp', 'epp'], '/api/entregas-epp/paginado', 30, filtrosIniciales, {
    ordenInicial: 'fecha',
    dirInicial: 'desc',
    enUrl: true,
  });
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(inicial);
  const [errores, setErrores] = useState(null);

  function abrirNuevo() {
    setEditando(null);
    setForm(inicial());
    setErrores(null);
    setAbierto(true);
  }

  function abrirEdicion(item) {
    setEditando(item);
    setForm({
      fecha: item.fecha,
      empleadoId: item.empleado?.id || null,
      eppId: item.epp?.id || null,
      fechaVencimiento: item.fechaVencimiento || '',
      observacion: item.observacion,
      fotoUrl: item.fotoUrl,
      firma: item.firmaUrl,
    });
    setErrores(null);
    setAbierto(true);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    try {
      let firmaUrl = form.firma;
      if (firmaUrl && firmaUrl.startsWith('data:')) {
        firmaUrl = await subirArchivo(await firmaAArchivo(firmaUrl));
      }
      const cuerpo = aDominio({ ...form, firmaUrl, firma: undefined, fotoUrl: form.fotoUrl });
      if (editando) {
        await put(`/api/entregas-epp/${editando.id}`, cuerpo);
      } else {
        await post('/api/entregas-epp', cuerpo);
      }
      setAbierto(false);
      await recargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminar(item) {
    if (!await confirmar('¿Eliminar esta entrega de EPP? (el stock se restaurará)')) return;
    try {
      await del(`/api/entregas-epp/${item.id}`);
      await recargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  const eppsDisponibles = (editando
    ? epps
    : epps.filter((e) => (e.stock ?? 0) > 0))
    .filter((e) => (e.stock ?? 0) > 0 || e.id === editando?.epp?.id);

  const columnas = [
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (x) => fmtFecha(x.fecha) },
    {
      clave: 'empleado',
      titulo: 'Empleado',
      orden: 'empleado.nombre',
      render: (x) => x.empleado?.nombre || <Badge tipo="gris">sin asignar</Badge>,
    },
    {
      clave: 'epp',
      titulo: 'EPP',
      render: (x) => (x.epp?.nombre ? <Badge tipo="azul">{x.epp.nombre}</Badge> : <Badge tipo="gris">sin epp</Badge>),
    },
    {
      clave: 'fechaVencimiento',
      titulo: 'Vence',
      orden: 'fechaVencimiento',
      render: (x) => (x.fechaVencimiento ? fmtFecha(x.fechaVencimiento) : <span className="sin-dato">&mdash;</span>),
    },
    { clave: 'fotoUrl', titulo: 'Foto', render: (x) => <MiniImagen url={x.fotoUrl} alt="foto de la entrega" /> },
    { clave: 'firmaUrl', titulo: 'Firma', render: (x) => <MiniImagen url={x.firmaUrl} alt="firma" /> },
    { clave: 'observacion', titulo: 'Observación' },
    {
      clave: 'acciones',
      titulo: '',
      render: (x) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => abrirEdicion(x)}>
            Editar
          </button>
          <button type="button" className="btn btn-peligro" onClick={() => eliminar(x)}>
            Eliminar
          </button>
        </div>
      ),
    },
  ];

  return (
    <section>
      <SeccionTabs items={TABS_ASIGNACIONES} />
      <div className="pagina-cabecera">
        <h2>Entrega de EPP</h2>
        <button type="button" className="btn btn-primario" onClick={abrirNuevo}>
          + Registrar entrega
        </button>
      </div>

      <FilterBar
        campos={[
          { tipo: 'date', clave: 'fechaDesde', etiqueta: 'Desde' },
          { tipo: 'date', clave: 'fechaHasta', etiqueta: 'Hasta' },
          {
            tipo: 'select',
            clave: 'empleadoId',
            etiqueta: 'Filtrar por empleado',
            opciones: [
              { valor: '', etiqueta: 'Todos los empleados' },
              ...empleadosFiltro.map((e) => ({ valor: String(e.id), etiqueta: e.nombre })),
            ],
          },
          {
            tipo: 'select',
            clave: 'eppId',
            etiqueta: 'Filtrar por EPP',
            opciones: [
              { valor: '', etiqueta: 'Todos los EPP' },
              ...epps.map((e) => ({ valor: String(e.id), etiqueta: e.nombre })),
            ],
          },
        ]}
        filtros={filtros}
        onCambio={setFiltros}
        onLimpiar={() => {
          setFiltros(filtrosIniciales);
          setOrden('fecha');
          setDir('desc');
        }}
      />
      <div className="minuta-filtros" style={{ marginTop: '0.5rem' }}>
        <select value={dir} onChange={(e) => {
          setDir(e.target.value);
          setOrden('fecha');
        }}>
          <option value="desc">Más reciente primero</option>
          <option value="asc">Más antigua primero</option>
        </select>
      </div>

      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <Tabla
          columnas={columnas}
          filas={lista}
          vacio="No hay entregas de EPP registradas."
          orden={orden}
          dir={dir}
          onOrdenar={ordenarPor}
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

      <Modal
        titulo={editando ? 'Editar entrega de EPP' : 'Nueva entrega de EPP'}
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
        ancho={680}
      >
        <form className="form" onSubmit={guardar}>
          <div className="form-grid">
            <div className="campo">
              <label>Fecha</label>
              <input
                type="date"
                value={form.fecha}
                onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                required
              />
            </div>
            <div className="campo">
              <label>Empleado *</label>
              <SelectEmpleado
                empleados={empleados}
                valor={form.empleadoId}
                onCambio={(id) => setForm({ ...form, empleadoId: id })}
                requerido
              />
            </div>
          </div>
          <div className="campo">
            <label>EPP *</label>
            <select
              value={form.eppId || ''}
              onChange={(e) => setForm({ ...form, eppId: e.target.value ? Number(e.target.value) : null })}
              required
            >
              <option value="">&mdash; Seleccione EPP disponible &mdash;</option>
              {eppsDisponibles.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre} — {e.stock ?? 0} disponibles
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label>Fecha de vencimiento</label>
            <input
              type="date"
              value={form.fechaVencimiento}
              onChange={(e) => setForm({ ...form, fechaVencimiento: e.target.value })}
            />
          </div>
          <SubidaImagen
            etiqueta="Foto de la entrega"
            valor={form.fotoUrl}
            onCambio={(u) => setForm({ ...form, fotoUrl: u })}
          />
          <div className="campo">
            <label>Firma del empleado</label>
            <SignaturePad
              valor={form.firma}
              onCambio={(f) => setForm({ ...form, firma: f })}
            />
          </div>
          <div className="campo">
            <label>Observación</label>
            <input
              type="text"
              value={form.observacion || ''}
              onChange={(e) => setForm({ ...form, observacion: e.target.value })}
            />
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario">
              {editando ? 'Guardar cambios' : 'Registrar'}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
