import SeccionTabs from '../components/SeccionTabs';
import { TABS_COMPRAS } from '../secciones';
import { useCallback, useEffect, useState } from 'react';
import { get, post, put, del } from '../api';
import { useEventos } from '../eventos-contexto';
import { useListaPaginada } from '../hooks';
import { confirmar, avisar } from '../components/dialogos-api';
import { fmtFecha, fmtMoneda } from '../formato';
import {
  inicialCompra,
  inicialFactura,
  inicialDevolucion,
  filtrosComprasIniciales,
  filtrosFacturasIniciales,
  faltaProducto,
  resumirInventario,
  cuerpoCompra,
  cuerpoFactura,
  formDesdeCompra,
  formDesdeFactura,
  formDevolucionDesdeCompra,
  lineasDevolucion,
} from './compras/utilidades';
import PanelCompras from './compras/PanelCompras';
import PanelFacturas from './compras/PanelFacturas';
import ModalCompra from './compras/ModalCompra';
import ModalFactura from './compras/ModalFactura';
import ModalDevolucion from './compras/ModalDevolucion';
import ModalDevoluciones from './compras/ModalDevoluciones';

export default function Compras() {
  const { suscribir } = useEventos();
  const [pestana, setPestana] = useState('compras');
  const [proveedores, setProveedores] = useState([]);
  const [comprasSinFacturar, setComprasSinFacturar] = useState([]);
  const [valor, setValor] = useState({ total: 0, sinPrecio: 0, sinFacturar: 0 });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const comprasPaginado = useListaPaginada(
    ['compras', 'facturas', 'proveedores'],
    '/api/compras/paginado',
    30,
    filtrosComprasIniciales,
    { enUrl: 'compras' }
  );
  const facturasPaginado = useListaPaginada(
    ['facturas', 'compras', 'proveedores'],
    '/api/facturas/paginado',
    30,
    filtrosFacturasIniciales,
    { enUrl: 'facturas' }
  );

  const [compraAbierto, setCompraAbierto] = useState(false);
  const [editandoCompra, setEditandoCompra] = useState(null);
  const [formCompra, setFormCompra] = useState(inicialCompra);
  const [erroresCompra, setErroresCompra] = useState(null);

  const [facturaAbierto, setFacturaAbierto] = useState(false);
  const [editandoFactura, setEditandoFactura] = useState(null);
  const [formFactura, setFormFactura] = useState(inicialFactura);
  const [erroresFactura, setErroresFactura] = useState(null);

  const [catalogos, setCatalogos] = useState({});

  const [devAbierto, setDevAbierto] = useState(false);
  const [compraDev, setCompraDev] = useState(null);
  const [formDev, setFormDev] = useState(inicialDevolucion);
  const [erroresDev, setErroresDev] = useState(null);
  const [devolucionesAbierto, setDevolucionesAbierto] = useState(false);
  const [devolucionesCompra, setDevolucionesCompra] = useState(null);
  const [devoluciones, setDevoluciones] = useState([]);
  const [cargandoDevoluciones, setCargandoDevoluciones] = useState(false);
  const [errorDevoluciones, setErrorDevoluciones] = useState(null);

  const cargarTodo = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) setCargando(true);
    try {
      const [cs, ps, hs, es, csu, ms] = await Promise.all([
        get('/api/compras'),
        get('/api/proveedores'),
        get('/api/herramientas'),
        get('/api/epp'),
        get('/api/consumibles'),
        get('/api/materiales'),
      ]);
      setProveedores(ps || []);
      setComprasSinFacturar((cs || []).filter((c) => !c.facturaId));
      const resumen = resumirInventario({ compras: cs, herramientas: hs, epp: es, consumibles: csu, materiales: ms });
      setCatalogos(resumen.catalogo);
      setValor(resumen.valor);
      setError(null);
    } catch (e) {
      if (!silencioso) setError(e.message);
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  useEffect(
    () =>
      suscribir(
        ['compras', 'facturas', 'proveedores', 'materiales', 'consumibles', 'epp', 'herramientas', 'movimientos-epp'],
        () => cargarTodo({ silencioso: true })
      ),
    [suscribir, cargarTodo]
  );

  async function guardarCompra(e) {
    e.preventDefault();
    setErroresCompra(null);
    if (faltaProducto(formCompra.lineas)) {
      setErroresCompra(['Seleccione un producto en cada artículo (usa el buscador "Usar")']);
      return;
    }
    try {
      const cuerpo = cuerpoCompra(formCompra);
      if (editandoCompra) {
        await put(`/api/compras/${editandoCompra.id}`, cuerpo);
      } else {
        await post('/api/compras', cuerpo);
      }
      setCompraAbierto(false);
      setErroresCompra(null);
    } catch (err) {
      setErroresCompra([err.message]);
    }
  }

  async function eliminarCompra(item) {
    if (!await confirmar(`¿Eliminar la compra del ${fmtFecha(item.fecha)}? Se revertirá el stock.`)) return;
    try {
      await del(`/api/compras/${item.id}`);
    } catch (err) {
      avisar(err.message);
    }
  }

  function abrirDevolucion(compra) {
    setCompraDev(compra);
    setFormDev(formDevolucionDesdeCompra(compra, catalogos));
    setErroresDev(null);
    setDevAbierto(true);
  }

  async function guardarDevolucion(e) {
    e.preventDefault();
    setErroresDev(null);
    try {
      const lineas = lineasDevolucion(formDev);
      if (lineas.length === 0) {
        setErroresDev(['Indica al menos una cantidad a devolver']);
        return;
      }
      await post(`/api/compras/${compraDev.id}/devoluciones`, {
        fecha: formDev.fecha,
        observacion: formDev.observacion,
        lineas,
      });
      setDevAbierto(false);
      await cargarTodo({ silencioso: true });
    } catch (err) {
      setErroresDev([err.message]);
    }
  }

  async function verDevoluciones(compra) {
    setDevolucionesCompra(compra);
    setDevolucionesAbierto(true);
    setCargandoDevoluciones(true);
    setErrorDevoluciones(null);
    try {
      setDevoluciones(await get(`/api/compras/${compra.id}/devoluciones`));
    } catch (err) {
      setErrorDevoluciones(err.message);
    } finally {
      setCargandoDevoluciones(false);
    }
  }

  async function eliminarDevolucion(devolucion) {
    if (!await confirmar(`¿Eliminar la devolución #${devolucion.id}? El stock se restaurará.`)) return;
    try {
      await del(`/api/devoluciones/${devolucion.id}`);
      await verDevoluciones(devolucionesCompra);
      await cargarTodo({ silencioso: true });
    } catch (err) {
      avisar(err.message);
    }
  }

  function abrirNuevaCompra() {
    setEditandoCompra(null);
    setFormCompra(inicialCompra());
    setErroresCompra(null);
    setCompraAbierto(true);
  }

  function abrirEdicionCompra(item) {
    setEditandoCompra(item);
    setFormCompra(formDesdeCompra(item, catalogos));
    setErroresCompra(null);
    setCompraAbierto(true);
  }

  async function guardarFactura(e) {
    e.preventDefault();
    setErroresFactura(null);
    if (faltaProducto(formFactura.lineas)) {
      setErroresFactura(['Seleccione un producto en cada artículo (usa el buscador "Usar")']);
      return;
    }
    try {
      const cuerpo = cuerpoFactura(formFactura, editandoFactura);
      if (editandoFactura) {
        await put(`/api/facturas/${editandoFactura.id}`, cuerpo);
      } else {
        await post('/api/facturas', cuerpo);
      }
      setFacturaAbierto(false);
      setErroresFactura(null);
    } catch (err) {
      setErroresFactura([err.message]);
    }
  }

  async function eliminarFactura(item) {
    if (!await confirmar(`¿Eliminar la factura ${item.numero || `del ${fmtFecha(item.fecha)}`}?`)) return;
    try {
      await del(`/api/facturas/${item.id}`);
    } catch (err) {
      avisar(err.message);
    }
  }

  function abrirNuevaFactura() {
    setEditandoFactura(null);
    setFormFactura(inicialFactura());
    setErroresFactura(null);
    setFacturaAbierto(true);
  }

  function abrirEdicionFactura(item) {
    setEditandoFactura(item);
    setFormFactura(formDesdeFactura(item, catalogos));
    setErroresFactura(null);
    setFacturaAbierto(true);
  }

  return (
    <section>
      <SeccionTabs items={TABS_COMPRAS} />
      <div className="pagina-cabecera">
        <h2>Compras</h2>
        <div className="acciones">
          {pestana === 'compras' ? (
            <button type="button" className="btn btn-primario" onClick={abrirNuevaCompra}>
              + Nueva compra
            </button>
          ) : (
            <button type="button" className="btn btn-primario" onClick={abrirNuevaFactura}>
              + Nueva factura
            </button>
          )}
        </div>
      </div>

      <div className="panel-valor">
        <div className="valor-item">
          <span>Valor del inventario (facturado)</span>
          <strong>{fmtMoneda(valor.total)}</strong>
        </div>
        <div className="valor-item">
          <span>Compras sin facturar</span>
          <strong>{valor.sinFacturar}</strong>
        </div>
        <div className="valor-item">
          <span>Productos con stock sin precio</span>
          <strong className={valor.sinPrecio > 0 ? 'texto-peligro' : ''}>{valor.sinPrecio}</strong>
        </div>
        {valor.sinPrecio > 0 && (
          <p className="texto-aviso">
            Hay {valor.sinPrecio} producto(s) con stock sin facturar: registra la factura para fijar su costo.
          </p>
        )}
      </div>

      <div className="pestanas">
        <button
          type="button"
          className={`pestana ${pestana === 'compras' ? 'pestana-activa' : ''}`}
          onClick={() => setPestana('compras')}
        >
          Compras
        </button>
        <button
          type="button"
          className={`pestana ${pestana === 'facturas' ? 'pestana-activa' : ''}`}
          onClick={() => setPestana('facturas')}
        >
          Facturas
        </button>
      </div>

      {pestana === 'compras' && (
        <PanelCompras
          paginado={comprasPaginado}
          proveedores={proveedores}
          cargando={cargando}
          error={error}
          onDevolver={abrirDevolucion}
          onVerDevoluciones={verDevoluciones}
          onEditar={abrirEdicionCompra}
          onEliminar={eliminarCompra}
        />
      )}
      {pestana === 'facturas' && (
        <PanelFacturas
          paginado={facturasPaginado}
          proveedores={proveedores}
          cargando={cargando}
          error={error}
          onEditar={abrirEdicionFactura}
          onEliminar={eliminarFactura}
        />
      )}

      <ModalCompra
        abierto={compraAbierto}
        editando={editandoCompra}
        form={formCompra}
        setForm={setFormCompra}
        errores={erroresCompra}
        proveedores={proveedores}
        onGuardar={guardarCompra}
        onCerrar={() => setCompraAbierto(false)}
      />
      <ModalDevoluciones
        abierto={devolucionesAbierto}
        compra={devolucionesCompra}
        devoluciones={devoluciones}
        cargando={cargandoDevoluciones}
        error={errorDevoluciones}
        onEliminar={eliminarDevolucion}
        onCerrar={() => setDevolucionesAbierto(false)}
      />
      <ModalFactura
        abierto={facturaAbierto}
        editando={editandoFactura}
        form={formFactura}
        setForm={setFormFactura}
        errores={erroresFactura}
        proveedores={proveedores}
        comprasSinFacturar={comprasSinFacturar}
        onGuardar={guardarFactura}
        onCerrar={() => setFacturaAbierto(false)}
      />
      <ModalDevolucion
        abierto={devAbierto}
        compra={compraDev}
        form={formDev}
        setForm={setFormDev}
        errores={erroresDev}
        onGuardar={guardarDevolucion}
        onCerrar={() => setDevAbierto(false)}
      />
    </section>
  );
}
