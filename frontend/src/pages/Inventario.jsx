import SeccionTabs from '../components/SeccionTabs';
import { TABS_INVENTARIO } from '../secciones';
import { useState } from 'react';
import { post, put, del, hoy } from '../api';
import { useListaPaginada } from '../hooks';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Badge, MiniImagen, Paginacion, Cargando } from '../components/ui';
import SubidaImagen from '../components/SubidaImagen';
import QrCodigo from '../components/QrCodigo';
import { confirmar, avisar } from '../components/dialogos-api';
import { fmtFecha, fmtMoneda } from '../formato';

const inicialItem = () => ({
  nombre: '',
  marca: '',
  unidad: '',
  descripcion: '',
  fotoUrl: null,
  stockMinimo: '',
  fechaVencimiento: '',
});

const inicialMov = () => ({
  tipo: 'INGRESO',
  cantidad: '',
  fecha: hoy(),
  observacion: '',
});

const formatoNumero = (n) => {
  const num = Number(n ?? 0);
  return Number.isInteger(num) ? String(num) : String(num);
};

export default function Inventario({ config, titulo }) {
  const { lista, cargando, error, recargar, filtros, setFiltros, orden, dir, ordenarPor } = config;
  const [abiertoItem, setAbiertoItem] = useState(false);
  const [editandoItem, setEditandoItem] = useState(null);
  const [formItem, setFormItem] = useState(inicialItem);
  const [errores, setErrores] = useState(null);

  const [movAbierto, setMovAbierto] = useState(false);
  const [itemActivo, setItemActivo] = useState(null);
  const [editandoMov, setEditandoMov] = useState(null);
  const [formMov, setFormMov] = useState(inicialMov);

  // El historial del modal usa el contrato /paginado por recurso. El hook
  // queda inactivo (habilitado=false) mientras el modal está cerrado.
  const movUrl = movAbierto && itemActivo ? `${config.base}/${itemActivo.id}/movimientos/paginado` : '';
  const {
    lista: movimientos,
    cargando: movCarga,
    pagina: movPagina,
    tamano: movTamano,
    total: movTotal,
    totalPaginas: movTotalPaginas,
    setPagina: setMovPagina,
    setTamano: setMovTamano,
    recargar: recargarMovimientos,
    orden: movOrden,
    dir: movDir,
    ordenarPor: ordenarMovPor,
  } = useListaPaginada(movUrl ? config.recursoMovimientos : '', movUrl, 30, {}, { habilitado: !!movUrl });

  function abrirNuevoItem() {
    setEditandoItem(null);
    setFormItem(inicialItem());
    setErrores(null);
    setAbiertoItem(true);
  }

  function abrirEdicionItem(item) {
    setEditandoItem(item);
    setFormItem({
      nombre: item.nombre,
      marca: item.marca || '',
      unidad: item.unidad,
      descripcion: item.descripcion,
      fotoUrl: item.fotoUrl,
      stockMinimo: item.stockMinimo ?? '',
      fechaVencimiento: item.fechaVencimiento || '',
    });
    setErrores(null);
    setAbiertoItem(true);
  }

  async function guardarItem(e) {
    e.preventDefault();
    setErrores(null);
    try {
      const cuerpo = {
        ...formItem,
        stockMinimo: formItem.stockMinimo === '' || formItem.stockMinimo == null
          ? null
          : Number(formItem.stockMinimo),
        fechaVencimiento: formItem.fechaVencimiento || null,
      };
      if (editandoItem) {
        await put(`${config.base}/${editandoItem.id}`, cuerpo);
      } else {
        await post(config.base, cuerpo);
      }
      setAbiertoItem(false);
      await recargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminarItem(item) {
    if (!await confirmar(`¿Eliminar ${config.nombreSingular} "${item.nombre}"?`)) return;
    try {
      await del(`${config.base}/${item.id}`);
      await recargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  async function abrirMovimientos(item) {
    setItemActivo(item);
    setEditandoMov(null);
    setFormMov(inicialMov());
    setMovAbierto(true);
  }

  function editarMov(mov) {
    setEditandoMov(mov);
    setFormMov({ tipo: mov.tipo, cantidad: mov.cantidad, fecha: mov.fecha, observacion: mov.observacion });
  }

  async function guardarMov(e) {
    e.preventDefault();
    setErrores(null);
    try {
      const cuerpo = { ...formMov, cantidad: Number(formMov.cantidad) };
      if (editandoMov) {
        await put(`${config.baseMovimientos}/${editandoMov.id}`, cuerpo);
      } else {
        await post(`${config.base}/${itemActivo.id}/movimientos`, cuerpo);
      }
      setEditandoMov(null);
      setFormMov(inicialMov());
      await Promise.all([recargarMovimientos(), recargar()]);
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminarMov(mov) {
    if (!await confirmar('¿Eliminar este movimiento? (el stock se ajustará)')) return;
    try {
      await del(`${config.baseMovimientos}/${mov.id}`);
      setErrores(null);
      await Promise.all([recargarMovimientos(), recargar()]);
    } catch (err) {
      setErrores([err.message]);
    }
  }

  const columnas = [
    { clave: 'fotoUrl', titulo: 'Foto', render: (x) => <MiniImagen url={x.fotoUrl} alt={x.nombre} /> },
    ...(config.mostrarCodigo
      ? [{ clave: 'codigo', titulo: 'Código', orden: 'codigo', render: (x) => <QrCodigo codigo={x.codigo} tamano={40} /> }]
      : []),
    {
      clave: 'nombre',
      titulo: config.tituloNombre || (config.nombreSingular === 'material' ? 'Material' : 'Consumible'),
      orden: 'nombre',
    },
    ...(config.mostrarMarca
      ? [{ clave: 'marca', titulo: 'Marca', orden: 'marca', render: (x) => x.marca || <span className="sin-dato">&mdash;</span> }]
      : []),
    {
      clave: 'stock',
      titulo: 'Stock',
      orden: 'stock',
      render: (x) => {
        const bajo =
          x.stockMinimo != null && x.stockMinimo > 0 && (x.stock ?? 0) <= x.stockMinimo;
        return (
          <Badge tipo={bajo ? 'rojo' : x.stock > 0 ? 'verde' : 'rojo'}>
            {formatoNumero(x.stock)} {x.unidad ? ` ${x.unidad}` : ''}
            {bajo ? ' ⚠' : ''}
          </Badge>
        );
      },
    },
    {
      clave: 'stockMinimo',
      titulo: 'Mín.',
      orden: 'stockMinimo',
      render: (x) => (x.stockMinimo != null && x.stockMinimo > 0 ? formatoNumero(x.stockMinimo) : <span className="sin-dato">&mdash;</span>),
    },
    {
      clave: 'ultimoCosto',
      titulo: 'Último costo',
      orden: 'ultimoCosto',
      render: (x) => (x.ultimoCosto == null ? <span className="sin-dato">&mdash;</span> : fmtMoneda(x.ultimoCosto)),
    },
    {
      clave: 'costoPromedio',
      titulo: 'Costo promedio',
      render: (x) => (x.costoPromedio == null ? <span className="sin-dato">&mdash;</span> : fmtMoneda(x.costoPromedio)),
    },
    ...(config.mostrarVencimiento
      ? [
          {
            clave: 'fechaVencimiento',
            titulo: 'Vence',
            orden: 'fechaVencimiento',
            render: (x) => (x.fechaVencimiento ? fmtFecha(x.fechaVencimiento) : <span className="sin-dato">&mdash;</span>),
          },
        ]
      : []),
    ...(config.mostrarUnidad === false ? [] : [{ clave: 'unidad', titulo: 'Unidad' }]),
    { clave: 'descripcion', titulo: 'Descripción' },
    {
      clave: 'acciones',
      titulo: '',
      render: (x) => (
        <div className="acciones">
          <button type="button" className="btn btn-primario" onClick={() => abrirMovimientos(x)}>
            Movimientos
          </button>
          <button type="button" className="btn btn-borde" onClick={() => abrirEdicionItem(x)}>
            Editar
          </button>
          <button type="button" className="btn btn-peligro" onClick={() => eliminarItem(x)}>
            Eliminar
          </button>
        </div>
      ),
    },
  ];

  const colMov = [
    {
      clave: 'tipo',
      titulo: 'Tipo',
      orden: 'tipo',
      render: (m) =>
        m.tipo === 'INGRESO' ? <Badge tipo="verde">Ingreso</Badge> : <Badge tipo="rojo">Egreso</Badge>,
    },
    { clave: 'cantidad', titulo: 'Cantidad', orden: 'cantidad', render: (m) => formatoNumero(m.cantidad) },
    { clave: 'fecha', titulo: 'Fecha', orden: 'fecha', render: (m) => fmtFecha(m.fecha) },
    { clave: 'observacion', titulo: 'Observación' },
    {
      clave: 'acciones',
      titulo: '',
      render: (m) => (
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={() => editarMov(m)}>
            Editar
          </button>
          <button type="button" className="btn btn-peligro" onClick={() => eliminarMov(m)}>
            Eliminar
          </button>
        </div>
      ),
    },
  ];

  return (
    <section>
      <SeccionTabs items={TABS_INVENTARIO} />
      <div className="pagina-cabecera">
        <h2>{titulo}</h2>
        <button type="button" className="btn btn-primario" onClick={abrirNuevoItem}>
          + Nuevo {config.nombreSingular}
        </button>
      </div>

      <div className="busqueda-lista">
        <input
          type="search"
          aria-label={`Buscar ${config.nombreSingular}`}
          placeholder={`Buscar ${config.nombreSingular}…`}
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
          vacio={`No hay ${config.nombrePlural} registrados.`}
          orden={orden}
          dir={dir}
          onOrdenar={ordenarPor}
        />
      )}
      <Paginacion
        pagina={config.pagina}
        total={config.total}
        totalPaginas={config.totalPaginas}
        tamano={config.tamano}
        onPagina={config.setPagina}
        onTamano={config.setTamano}
      />

      <Modal
        titulo={editandoItem ? `Editar ${config.nombreSingular}` : `Nuevo ${config.nombreSingular}`}
        abierto={abiertoItem}
        onCerrar={() => setAbiertoItem(false)}
      >
        <form className="form" onSubmit={guardarItem}>
          <div className="campo">
            <label>Nombre *</label>
            <input
              type="text"
              value={formItem.nombre}
              onChange={(e) => setFormItem({ ...formItem, nombre: e.target.value })}
              required
            />
          </div>
          {config.mostrarMarca && (
            <div className="campo">
              <label>Marca</label>
              <input
                type="text"
                value={formItem.marca}
                onChange={(e) => setFormItem({ ...formItem, marca: e.target.value })}
              />
            </div>
          )}
          {config.mostrarUnidad !== false && (
            <div className="campo">
              <label>Unidad</label>
              <input
                type="text"
                value={formItem.unidad}
                placeholder="ej. bulto, unidad, litro"
                onChange={(e) => setFormItem({ ...formItem, unidad: e.target.value })}
              />
            </div>
          )}
          <div className="campo">
            <label>Stock mínimo</label>
            <input
              type="number"
              min="0"
              step={config.decimales ? '0.1' : '1'}
              value={formItem.stockMinimo}
              placeholder="0 = sin alerta"
              onChange={(e) => setFormItem({ ...formItem, stockMinimo: e.target.value })}
            />
          </div>
          {config.mostrarVencimiento && (
            <div className="campo">
              <label>Fecha de vencimiento</label>
              <input
                type="date"
                value={formItem.fechaVencimiento}
                onChange={(e) => setFormItem({ ...formItem, fechaVencimiento: e.target.value })}
              />
            </div>
          )}
          <div className="campo">
            <label>Descripción</label>
            <input
              type="text"
              value={formItem.descripcion}
              onChange={(e) => setFormItem({ ...formItem, descripcion: e.target.value })}
            />
          </div>
          <SubidaImagen
            etiqueta="Imagen (opcional)"
            valor={formItem.fotoUrl}
            onCambio={(u) => setFormItem({ ...formItem, fotoUrl: u })}
          />
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbiertoItem(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario">
              {editandoItem ? 'Guardar cambios' : 'Crear'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        titulo={`Movimientos — ${itemActivo?.nombre || ''}`}
        abierto={movAbierto}
        onCerrar={() => setMovAbierto(false)}
        ancho={860}
      >
        {movCarga ? (
          <Cargando />
        ) : (
          <>
            <Tabla
              columnas={colMov}
              filas={movimientos}
              vacio="No hay movimientos."
              orden={movOrden}
              dir={movDir}
              onOrdenar={ordenarMovPor}
            />
            {movTotal > 0 && (
              <Paginacion
                pagina={movPagina}
                total={movTotal}
                totalPaginas={movTotalPaginas}
                tamano={movTamano}
                onPagina={setMovPagina}
                onTamano={setMovTamano}
              />
            )}
          </>
        )}

        <div className="separador">
          <h4>{editandoMov ? 'Editar movimiento' : 'Nuevo movimiento'}</h4>
        </div>

        <form className="form" onSubmit={guardarMov}>
          <div className="form-grid">
            <div className="campo">
              <label>Tipo</label>
              <select
                value={formMov.tipo}
                onChange={(e) => setFormMov({ ...formMov, tipo: e.target.value })}
              >
                <option value="INGRESO">Ingreso</option>
                <option value="EGRESO">Egreso</option>
              </select>
            </div>
            <div className="campo">
              <label>Cantidad *</label>
              <input
                type="number"
                min={config.decimales ? '0.1' : '1'}
                step={config.decimales ? '0.1' : '1'}
                value={formMov.cantidad}
                onChange={(e) => setFormMov({ ...formMov, cantidad: e.target.value })}
                required
              />
            </div>
            <div className="campo">
              <label>Fecha</label>
              <input
                type="date"
                value={formMov.fecha}
                onChange={(e) => setFormMov({ ...formMov, fecha: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="campo">
            <label>Observación</label>
            <input
              type="text"
              value={formMov.observacion}
              placeholder="ej. Compra #45, Uso en obra…"
              onChange={(e) => setFormMov({ ...formMov, observacion: e.target.value })}
            />
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            {editandoMov && (
              <button
                type="button"
                className="btn btn-borde"
                onClick={() => {
                  setEditandoMov(null);
                  setFormMov(inicialMov());
                }}
              >
                Cancelar edición
              </button>
            )}
            <button type="submit" className="btn btn-primario">
              {editandoMov ? 'Guardar movimiento' : 'Registrar movimiento'}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}