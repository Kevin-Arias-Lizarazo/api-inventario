import SeccionTabs from '../components/SeccionTabs';
import { TABS_COMPRAS } from '../secciones';
import { useCallback, useEffect, useState } from 'react';
import { get, post, del, hoy } from '../api';
import { useEventos } from '../eventos-contexto';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Badge, Cargando } from '../components/ui';
import { confirmar, avisar } from '../components/dialogos-api';
import { centavosAPesosTexto, fmtFecha, fmtMoneda, pesosACentavos } from '../formato';
import { ESTADOS_PAGO } from './compras/utilidades';

// C6: accounts payable are the purchases (each one is a supplier invoice) with a pending balance.
export default function CuentasPorPagar() {
  const { suscribir } = useEventos();
  const [compras, setCompras] = useState([]);
  const [filtro, setFiltro] = useState('PENDIENTE');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [abierto, setAbierto] = useState(false);
  const [compra, setCompra] = useState(null);
  const [form, setForm] = useState({ fecha: hoy(), monto: '', observacion: '' });
  const [errores, setErrores] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setCompras(await get('/api/compras'));
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => suscribir(['compras', 'pagos-compra'], () => cargar()), [suscribir, cargar]);

  const lista = compras.filter((c) => {
    if (filtro === 'TODAS') return true;
    if (filtro === 'PENDIENTE') return (c.saldo || 0) > 0;
    return c.estadoPago === filtro;
  });

  function abrirPago(c) {
    setCompra(c);
    setForm({ fecha: hoy(), monto: centavosAPesosTexto(c.saldo), observacion: '' });
    setErrores(null);
    setAbierto(true);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    try {
      await post(`/api/compras/${compra.id}/pagos`, { ...form, monto: pesosACentavos(form.monto) });
      setAbierto(false);
      await cargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function anularPago(id) {
    if (!await confirmar('¿Anular este abono?')) return;
    try {
      await del(`/api/pagos-compra/${id}`);
      await cargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  const columnas = [
    { clave: 'fecha', titulo: 'Fecha', render: (c) => fmtFecha(c.fecha) },
    { clave: 'numeroFactura', titulo: 'N° factura', render: (c) => c.numeroFactura || '—' },
    { clave: 'proveedor', titulo: 'Proveedor', render: (c) => c.proveedor?.nombre || 'Informal' },
    { clave: 'total', titulo: 'Total', render: (c) => (c.total == null ? '—' : fmtMoneda(c.total)) },
    { clave: 'pagado', titulo: 'Pagado', render: (c) => fmtMoneda(c.pagado) },
    { clave: 'saldo', titulo: 'Saldo', render: (c) => fmtMoneda(c.saldo) },
    {
      clave: 'estadoPago',
      titulo: 'Estado',
      render: (c) => {
        const e = ESTADOS_PAGO[c.estadoPago] || ESTADOS_PAGO.PENDIENTE;
        return <Badge tipo={e.badge}>{e.etiqueta}</Badge>;
      },
    },
    {
      clave: 'acciones',
      titulo: '',
      render: (c) => (
        <div className="acciones">
          {(c.saldo || 0) > 0 && (
            <button type="button" className="btn btn-primario" onClick={() => abrirPago(c)}>Abonar</button>
          )}
          {(c.pagos || []).length > 0 && (
            <button type="button" className="btn btn-borde" onClick={() => {
              const ultimo = c.pagos[c.pagos.length - 1];
              anularPago(ultimo.id);
            }}>Anular último abono</button>
          )}
        </div>
      ),
    },
  ];

  return (
    <section>
      <SeccionTabs items={TABS_COMPRAS} />
      <div className="pagina-cabecera">
        <h2>Cuentas por pagar</h2>
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="PENDIENTE">Con saldo pendiente</option>
          <option value="PARCIAL">Parciales</option>
          <option value="PAGADA">Pagadas</option>
          <option value="SIN_PRECIO">Falta factura</option>
          <option value="TODAS">Todas</option>
        </select>
      </div>
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && <Tabla columnas={columnas} filas={lista} vacio="No hay compras." />}
      <Modal
        titulo={compra ? `Abono compra ${compra.numeroFactura ? `N° ${compra.numeroFactura}` : `#${compra.id}`}` : 'Abono'}
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
      >
        <form className="form" onSubmit={guardar}>
          <p className="texto-aviso">Saldo pendiente: {fmtMoneda(compra?.saldo)}</p>
          <div className="form-grid">
            <div className="campo"><label>Fecha *</label>
              <input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} required />
            </div>
            <div className="campo"><label>Monto *</label>
              <input type="number" min="0.01" step="0.01" value={form.monto} onChange={(e) => setForm({ ...form, monto: e.target.value })} required />
            </div>
          </div>
          <div className="campo"><label>Observación</label>
            <input type="text" value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} />
          </div>
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>Cancelar</button>
            <button type="submit" className="btn btn-primario">Registrar abono</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
