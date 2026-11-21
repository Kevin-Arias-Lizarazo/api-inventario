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
  inicialPago,
  montoCentavos,
  inicialDevolucion,
  filtrosComprasIniciales,
  faltaProducto,
  preciosIncompletos,
  resumirInventario,
  cuerpoCompra,
  formDesdeCompra,
  formDevolucionDesdeCompra,
  lineasDevolucion,
} from './compras/utilidades';
import PanelCompras from './compras/PanelCompras';
import ModalCompra from './compras/ModalCompra';
import ModalPagos from './compras/ModalPagos';
import ModalDevolucion from './compras/ModalDevolucion';
import ModalDevoluciones from './compras/ModalDevoluciones';

// C6: one document per purchase = the supplier invoice (prices, total, payments and balance).
export default function Compras() {
  const { suscribir } = useEventos();
  const [proveedores, setProveedores] = useState([]);
  const [valor, setValor] = useState({ total: 0, sinPrecio: 0, sinFactura: 0, porPagar: 0 });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const comprasPaginado = useListaPaginada(
    ['compras', 'pagos-compra', 'proveedores'],
    '/api/compras/paginado',
    30,
    filtrosComprasIniciales,
    { enUrl: 'compras' }
  );

  const [compraAbierto, setCompraAbierto] = useState(false);
  const [editandoCompra, setEditandoCompra] = useState(null);
  const [formCompra, setFormCompra] = useState(inicialCompra);
  const [erroresCompra, setErroresCompra] = useState(null);

  const [pagosAbierto, setPagosAbierto] = useState(false);
  const [compraPagos, setCompraPagos] = useState(null);
  const [formPago, setFormPago] = useState(inicialPago);
  const [erroresPago, setErroresPago] = useState(null);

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
        ['compras', 'pagos-compra', 'proveedores', 'materiales', 'consumibles', 'epp', 'herramientas', 'movimientos-epp'],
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
    if (preciosIncompletos(formCompra.lineas)) {
      setErroresCompra(['Registra el costo unitario de todos los artículos, o de ninguno si aún no llega la factura']);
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
    const nombre = item.numeroFactura ? `N° ${item.numeroFactura}` : `del ${fmtFecha(item.fecha)}`;
    if (!await confirmar(`¿Eliminar la compra ${nombre}? Se revertirá el stock.`)) return;
    try {
      await del(`/api/compras/${item.id}`);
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

  // ---- Payments ----

  function abrirPagos(compra) {
    setCompraPagos(compra);
    setFormPago(inicialPago(compra.saldo > 0 ? compra.saldo : null));
    setErroresPago(null);
    setPagosAbierto(true);
  }

  async function refrescarCompraPagos(id) {
    const actual = await get(`/api/compras/${id}`);
    setCompraPagos(actual);
    setFormPago(inicialPago(actual.saldo > 0 ? actual.saldo : null));
  }

  async function guardarPago(e) {
    e.preventDefault();
    setErroresPago(null);
    try {
      await post(`/api/compras/${compraPagos.id}/pagos`, {
        fecha: formPago.fecha,
        monto: montoCentavos(formPago.monto),
        observacion: formPago.observacion,
      });
      await refrescarCompraPagos(compraPagos.id);
    } catch (err) {
      setErroresPago([err.message]);
    }
  }

  async function anularPago(pago) {
    if (!await confirmar(`¿Anular el pago de ${fmtMoneda(pago.monto)} del ${fmtFecha(pago.fecha)}?`)) return;
    try {
      await del(`/api/pagos-compra/${pago.id}`);
      await refrescarCompraPagos(compraPagos.id);
    } catch (err) {
      avisar(err.message);
    }
  }

  // ---- Returns ----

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

  return (
    <section>
      <SeccionTabs items={TABS_COMPRAS} />
      <div className="pagina-cabecera">
        <h2>Compras</h2>
        <div className="acciones">
          <button type="button" className="btn btn-primario" onClick={abrirNuevaCompra}>
            + Nueva compra
          </button>
        </div>
      </div>

      <div className="panel-valor">
        <div className="valor-item">
          <span>Valor del inventario</span>
          <strong>{fmtMoneda(valor.total)}</strong>
        </div>
        <div className="valor-item">
          <span>Saldo por pagar</span>
          <strong>{fmtMoneda(valor.porPagar)}</strong>
        </div>
        <div className="valor-item">
          <span>Compras sin factura</span>
          <strong className={valor.sinFactura > 0 ? 'texto-peligro' : ''}>{valor.sinFactura}</strong>
        </div>
        <div className="valor-item">
          <span>Productos con stock sin precio</span>
          <strong className={valor.sinPrecio > 0 ? 'texto-peligro' : ''}>{valor.sinPrecio}</strong>
        </div>
        {valor.sinFactura > 0 && (
          <p className="texto-aviso">
            Hay {valor.sinFactura} compra(s) sin factura: ábrelas con &quot;Registrar factura&quot; para fijar sus precios.
          </p>
        )}
      </div>

      <PanelCompras
        paginado={comprasPaginado}
        proveedores={proveedores}
        cargando={cargando}
        error={error}
        onPagos={abrirPagos}
        onDevolver={abrirDevolucion}
        onVerDevoluciones={verDevoluciones}
        onEditar={abrirEdicionCompra}
        onEliminar={eliminarCompra}
      />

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
      <ModalPagos
        abierto={pagosAbierto}
        compra={compraPagos}
        form={formPago}
        setForm={setFormPago}
        errores={erroresPago}
        onGuardar={guardarPago}
        onAnular={anularPago}
        onCerrar={() => setPagosAbierto(false)}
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
