import SeccionTabs from '../components/SeccionTabs';
import { TABS_ASIGNACIONES } from '../secciones';
import { useState } from 'react';
import { post, put, del, hoy } from '../api';
import { useLista, useListaPaginada } from '../hooks';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Badge, Paginacion, Cargando } from '../components/ui';
import { confirmar, avisar } from '../components/dialogos-api';
import { fmtFecha } from '../formato';

const inicial = () => ({
  materialId: null,
  proyectoId: null,
  cantidad: 1,
  fecha: hoy(),
  observacion: '',
});

function aDominio(f) {
  const { materialId, proyectoId, ...resto } = f;
  return {
    ...resto,
    material: materialId ? { id: materialId } : null,
    proyecto: proyectoId ? { id: proyectoId } : null,
  };
}

export default function AsignacionesMateriales() {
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
    recargar,
    filtros,
    setFiltros,
    orden,
    dir,
    ordenarPor,
  } = useListaPaginada(
    ['asignaciones-materiales', 'materiales', 'proyectos'],
    '/api/asignaciones-materiales/paginado',
    30,
    {},
    { enUrl: true }
  );
  const { lista: materiales } = useLista(['materiales', 'asignaciones-materiales'], '/api/materiales');
  const { lista: proyectos } = useLista(['proyectos', 'asignaciones-materiales'], '/api/proyectos');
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
      materialId: item.material?.id || null,
      proyectoId: item.proyecto?.id || null,
      cantidad: item.cantidad,
      fecha: item.fecha,
      observacion: item.observacion,
    });
    setErrores(null);
    setAbierto(true);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    try {
      const cuerpo = aDominio({ ...form, cantidad: Number(form.cantidad) });
      if (editando) {
        await put(`/api/asignaciones-materiales/${editando.id}`, cuerpo);
      } else {
        await post('/api/asignaciones-materiales', cuerpo);
      }
      setAbierto(false);
      await recargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminar(item) {
    if (!await confirmar('¿Eliminar esta asignación? (el stock se restaurará)')) return;
    try {
      await del(`/api/asignaciones-materiales/${item.id}`);
      await recargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  const materialesDisponibles = materiales.filter((m) => (m.stock ?? 0) > 0);
  const proyectosDisponibles = proyectos.filter((p) => p.estado !== 'FINALIZADO' || p.id === editando?.proyecto?.id);

  const columnas = [
    {
      clave: 'material',
      titulo: 'Material',
      render: (x) => x.material?.nombre || <Badge tipo="gris">—</Badge>,
    },
    {
      clave: 'proyecto',
      titulo: 'Proyecto',
      orden: 'proyecto.nombre',
      render: (x) => x.proyecto?.nombre || <Badge tipo="gris">—</Badge>,
    },
    { clave: 'cantidad', titulo: 'Cantidad' },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (x) => fmtFecha(x.fecha) },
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
        <h2>Asignación de materiales</h2>
        <button type="button" className="btn btn-primario" onClick={abrirNuevo}>
          + Asignar material
        </button>
      </div>

      <div className="busqueda-lista">
        <input
          type="search"
          aria-label="Buscar asignación"
          placeholder="Buscar asignación…"
          value={filtros.q ?? ''}
          onChange={(e) => setFiltros({ ...filtros, q: e.target.value })}
        />
      </div>
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <Tabla
          columnas={columnas}
          filas={lista}
          vacio="No hay materiales asignados."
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
        titulo={editando ? 'Editar asignación' : 'Nueva asignación de material'}
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
      >
        <form className="form" onSubmit={guardar}>
          <div className="form-grid">
            <div className="campo">
              <label>Material *</label>
              <select
                value={form.materialId || ''}
                onChange={(e) =>
                  setForm({ ...form, materialId: e.target.value ? Number(e.target.value) : null })
                }
                required
              >
                <option value="">&mdash; Seleccione material disponible &mdash;</option>
                {materialesDisponibles.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre} — {m.stock} disponibles
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label>Proyecto *</label>
              <select
                value={form.proyectoId || ''}
                onChange={(e) =>
                  setForm({ ...form, proyectoId: e.target.value ? Number(e.target.value) : null })
                }
                required
              >
                <option value="">&mdash; Seleccione proyecto &mdash;</option>
                {proyectosDisponibles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                    {p.estado === 'FINALIZADO' ? ' (finalizado)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label>Cantidad *</label>
              <input
                type="number"
                min="1"
                step="1"
                value={form.cantidad}
                onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
                required
              />
            </div>
            <div className="campo">
              <label>Fecha</label>
              <input
                type="date"
                value={form.fecha}
                onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="campo">
            <label>Observación</label>
            <input
              type="text"
              value={form.observacion}
              onChange={(e) => setForm({ ...form, observacion: e.target.value })}
            />
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario">
              {editando ? 'Guardar cambios' : 'Asignar'}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}