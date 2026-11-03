// Navigation map: the side menu groups and the page tabs both come from here.
// Each group lists its pages; `icono` names come from components/Iconos.jsx.

const GENERAL = {
  id: 'general',
  label: 'General',
  icono: 'inicio',
  items: [
    { to: '/', label: 'Inicio', icono: 'inicio', end: true },
    { to: '/buscar', label: 'Búsqueda', icono: 'buscar' },
    { to: '/historial', label: 'Histórico de asignaciones', icono: 'historial' },
  ],
};

const INVENTARIO = {
  id: 'inventario',
  label: 'Inventario',
  icono: 'inventario',
  items: [
    { to: '/inventario/herramientas', label: 'Herramientas', icono: 'herramienta' },
    { to: '/inventario/epp', label: 'EPP', icono: 'epp' },
    { to: '/inventario/materiales', label: 'Materiales', icono: 'materiales' },
    { to: '/inventario/consumibles', label: 'Consumibles', icono: 'consumibles' },
    { to: '/inventario/ajustes', label: 'Ajustes de stock', icono: 'ajustes' },
    { to: '/inventario/codigos', label: 'Códigos QR', icono: 'codigos', end: true },
    { to: '/inventario/codigos/escaneo', label: 'Lector de códigos', icono: 'escaner' },
  ],
};

const ASIGNACIONES = {
  id: 'asignaciones',
  label: 'Asignaciones y entregas',
  icono: 'asignaciones',
  items: [
    { to: '/empleados/asignaciones', label: 'Herramientas a empleados', icono: 'herramienta' },
    { to: '/empleados/entregas/epp', label: 'Entregas de EPP', icono: 'epp' },
    { to: '/empleados/entregas/ropa', label: 'Entregas de ropa', icono: 'ropa' },
    { to: '/proyectos/asignaciones-materiales', label: 'Materiales a proyectos', icono: 'materiales' },
    { to: '/proyectos/asignaciones-consumibles', label: 'Consumibles a proyectos', icono: 'consumibles' },
  ],
};

const PERSONAL = {
  id: 'personal',
  label: 'Personal y proyectos',
  icono: 'personal',
  items: [
    { to: '/proyectos', label: 'Proyectos', icono: 'proyectos', end: true },
    { to: '/empleados', label: 'Empleados', icono: 'personal', end: true },
    { to: '/empleados/contratos', label: 'Contratos', icono: 'contrato' },
    { to: '/empleados/minutas', label: 'Minutas', icono: 'minutas' },
    { to: '/empleados/calculadora-costo', label: 'Calculadora de costo', icono: 'calculadora' },
  ],
};

const COMPRAS = {
  id: 'compras',
  label: 'Compras',
  icono: 'compras',
  items: [
    { to: '/compras', label: 'Compras', icono: 'compras', end: true },
    { to: '/compras/ordenes', label: 'Órdenes de compra', icono: 'ordenes' },
    { to: '/compras/cuentas-pagar', label: 'Cuentas por pagar', icono: 'cuentas' },
    { to: '/compras/proveedores', label: 'Proveedores', icono: 'proveedores' },
  ],
};

export const GRUPO_ADMIN = {
  id: 'admin',
  label: 'Administración',
  icono: 'admin',
  items: [
    { to: '/admin/usuarios', label: 'Usuarios', icono: 'usuarios' },
    { to: '/admin/catalogos', label: 'Catálogos', icono: 'catalogos' },
    { to: '/admin/auditoria', label: 'Auditoría', icono: 'auditoria' },
    { to: '/admin/mantenimiento', label: 'Mantenimiento', icono: 'mantenimiento' },
    { to: '/admin/reportes', label: 'Reportes', icono: 'reportes' },
  ],
};

export const GRUPOS = [GENERAL, INVENTARIO, ASIGNACIONES, PERSONAL, COMPRAS];

// Page tabs: the pages of the group each screen belongs to.
export const TABS_INVENTARIO = INVENTARIO.items;
export const TABS_ASIGNACIONES = ASIGNACIONES.items;
export const TABS_EMPLEADOS = PERSONAL.items;
export const TABS_PROYECTOS = PERSONAL.items;
export const TABS_COMPRAS = COMPRAS.items;

/** True when `path` (pathname + search) is this item's page or one of its detail pages. */
export function itemActivo(item, path) {
  const base = item.to.split('?')[0];
  const pathname = path.split('?')[0];
  if (item.end) return pathname === base;
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * The item that owns `path`: the longest matching route wins, so /empleados/contratos belongs to
 * Contratos and not to Empleados, and /empleados/12 (detail) falls back to Empleados. Likewise
 * /proyectos/12 (project detail) falls back to Proyectos while /proyectos/asignaciones-* keep
 * their own items (longer base).
 */
export function itemDeRuta(grupos, path) {
  const pathname = path.split('?')[0];
  let mejor = null;
  for (const g of grupos) {
    for (const i of g.items) {
      const base = i.to.split('?')[0];
      const coincide = pathname === base || (base !== '/' && pathname.startsWith(`${base}/`));
      if (coincide && (!mejor || base.length > mejor.base.length)) mejor = { grupo: g, item: i, base };
    }
  }
  return mejor;
}
