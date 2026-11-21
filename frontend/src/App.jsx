import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/auth-contexto';
import Layout from './components/Layout';
import Home from './pages/Home';
import Empleados from './pages/Empleados';
import DetalleEmpleado from './pages/DetalleEmpleado';
import Contratos from './pages/Contratos';
import CalculadoraCosto from './pages/CalculadoraCosto';
import Minutas from './pages/Minutas';
import EntregasRopa from './pages/EntregasRopa';
import EntregasEpp from './pages/EntregasEpp';
import Asignaciones from './pages/Asignaciones';
import AsignacionesConsumibles from './pages/AsignacionesConsumibles';
import AsignacionesMateriales from './pages/AsignacionesMateriales';
import Herramientas from './pages/Herramientas';
import DetalleHerramienta from './pages/DetalleHerramienta';
import Epp from './pages/Epp';
import Materiales from './pages/Materiales';
import Consumibles from './pages/Consumibles';
import Ajustes from './pages/Ajustes';
import Codigos from './pages/Codigos';
import Escaneo from './pages/Escaneo';
import Proyectos from './pages/Proyectos';
import DetalleProyecto from './pages/DetalleProyecto';
import Compras from './pages/Compras';
import OrdenesCompra from './pages/OrdenesCompra';
import CuentasPorPagar from './pages/CuentasPorPagar';
import Proveedores from './pages/Proveedores';
import MiCuenta from './pages/MiCuenta';
import Busqueda from './pages/Busqueda';
import HistorialAsignaciones from './pages/HistorialAsignaciones';
import Login from './pages/Login';
import { Cargando } from './components/ui';

// Admin-only and one-time screens load on demand, keeping the main bundle small for every user.
const Instalacion = lazy(() => import('./pages/Instalacion'));
const Usuarios = lazy(() => import('./pages/Usuarios'));
const CatalogosAdmin = lazy(() => import('./pages/CatalogosAdmin'));
const Auditoria = lazy(() => import('./pages/Auditoria'));
const Mantenimiento = lazy(() => import('./pages/Mantenimiento'));
const Reportes = lazy(() => import('./pages/Reportes'));

/** Suspense boundary for a lazily loaded page. */
const conCarga = (pagina) => <Suspense fallback={<Cargando />}>{pagina}</Suspense>;

export default function App() {
  const { cargando, usuario, instalacion, sinConexion, reintentar } = useAuth();

  if (cargando) {
    return <div className="login-pantalla"><p role="status" aria-live="polite">Cargando…</p></div>;
  }

  if (sinConexion) {
    return (
      <div className="login-pantalla">
        <div className="login-tarjeta" role="alert">
          <h1 className="login-titulo">Sin conexión con el servidor</h1>
          <p className="texto-aviso">
            No se pudo contactar la aplicación. Si el sistema está en este equipo, inícielo con el icono
            {' '}<strong>Inventario - Iniciar</strong> (o desde Docker Desktop) y espere un minuto.
            Si está en un servidor, verifique su conexión de red.
          </p>
          <button type="button" className="btn btn-primario" style={{ width: '100%' }} onClick={reintentar} autoFocus>
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (instalacion) {
    return conCarga(<Instalacion />);
  }

  if (!usuario) {
    return <Login />;
  }

  const esAdmin = usuario.nivel === 'ADMIN';

  return (
    <Routes>
      <Route element={<Layout nivel={usuario.nivel} />}>
        <Route path="/" element={<Home nivel={usuario.nivel} />} />
        <Route path="/empleados" element={<Empleados />} />
        <Route path="/empleados/:id" element={<DetalleEmpleado />} />
        <Route path="/empleados/contratos" element={<Contratos />} />
        <Route path="/empleados/calculadora-costo" element={<CalculadoraCosto />} />
        <Route path="/empleados/minutas" element={<Minutas />} />
        <Route path="/empleados/entregas/ropa" element={<EntregasRopa />} />
        <Route path="/empleados/entregas/epp" element={<EntregasEpp />} />
        <Route path="/empleados/asignaciones" element={<Asignaciones />} />
        <Route path="/inventario/herramientas" element={<Herramientas />} />
        <Route path="/inventario/herramientas/:id" element={<DetalleHerramienta />} />
        <Route path="/inventario/epp" element={<Epp />} />
        <Route path="/inventario/materiales" element={<Materiales />} />
        <Route path="/inventario/consumibles" element={<Consumibles />} />
        <Route path="/inventario/ajustes" element={<Ajustes />} />
        <Route path="/inventario/codigos" element={<Codigos />} />
        <Route path="/inventario/codigos/escaneo" element={<Escaneo />} />
        <Route path="/proyectos" element={<Proyectos />} />
        <Route path="/proyectos/asignaciones-consumibles" element={<AsignacionesConsumibles />} />
        <Route path="/proyectos/asignaciones-materiales" element={<AsignacionesMateriales />} />
        <Route path="/proyectos/:id" element={<DetalleProyecto />} />
        <Route path="/compras" element={<Compras />} />
        <Route path="/compras/ordenes" element={<OrdenesCompra />} />
        <Route path="/compras/cuentas-pagar" element={<CuentasPorPagar />} />
        <Route path="/compras/proveedores" element={<Proveedores />} />
        {esAdmin && (
          <>
            <Route path="/admin/usuarios" element={conCarga(<Usuarios />)} />
            <Route path="/admin/catalogos" element={conCarga(<CatalogosAdmin />)} />
            <Route path="/admin/auditoria" element={conCarga(<Auditoria />)} />
            <Route path="/admin/mantenimiento" element={conCarga(<Mantenimiento />)} />
            <Route path="/admin/reportes" element={conCarga(<Reportes />)} />
          </>
        )}
        <Route path="/buscar" element={<Busqueda />} />
        <Route path="/historial" element={<HistorialAsignaciones />} />
        <Route path="/mi-cuenta" element={<MiCuenta />} />
        <Route path="*" element={<Home nivel={usuario.nivel} />} />
      </Route>
    </Routes>
  );
}