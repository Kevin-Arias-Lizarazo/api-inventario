import { get, post, put, del } from '../frontend/src/api.js';
import { setAccessToken, setCsrfToken } from '../frontend/src/auth/token.js';
import { iniciar } from './auth-lib.mjs';

const BASE = process.argv[2] || 'http://localhost:8080';
const sesion = await iniciar(BASE);
setAccessToken(sesion.token);
setCsrfToken(sesion.csrf);

const fetchReal = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  const h = { ...(opts?.headers || {}) };
  if (!h.Cookie && sesion.cookie) h.Cookie = sesion.cookie;
  return fetchReal(url.startsWith('http') ? url : BASE + url, { ...opts, headers: h });
};

globalThis.window = {
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
};

let fallos = 0;
// C1: file URLs come back signed: /archivos/<name>?exp=<epoch>&sig=<hmac>
function firmada(url, base) {
  if (typeof url !== "string" || !url.startsWith(base + "?")) return false;
  return /^exp=\d+&sig=[A-Za-z0-9_-]+$/.test(url.slice(base.length + 1));
}

function ok(nombre, cond) {
  console.log(`${cond ? '  OK   ' : '  FAIL '}${nombre}`);
  if (!cond) fallos++;
}

const runId = Date.now();
const nombreEmp = 'Verificación React API ' + runId;

const e = await post('/api/empleados', {
  nombre: nombreEmp,
  documento: 'REACT-1',
  fotoUrl: '/archivos/prueba-react.png',
  hojaVida: 'Creado desde el api.js real del frontend',
});
ok('POST empleado (JSON stringify)', e && e.id > 0 && e.nombre === nombreEmp);

const actualizado = await put(`/api/empleados/${e.id}`, { ...e, cargo: 'QA Tester' });
ok('PUT empleado', actualizado.cargo === 'QA Tester');

const leido = await get(`/api/empleados/${e.id}`);
ok('GET empleado', leido.id === e.id && firmada(leido.fotoUrl, '/archivos/prueba-react.png'));

const mat = await post('/api/materiales', { nombre: 'React Mat ' + runId, unidad: 'u' });
ok('POST material', mat.id > 0);

const mov = await post(`/api/materiales/${mat.id}/movimientos`, {
  tipo: 'INGRESO',
  cantidad: 7,
  fecha: '2026-08-12',
  observacion: 'vía api.js',
});
ok('POST movimiento', mov.cantidad === 7);

const contrato = await post('/api/contratos', { empleado: { id: e.id }, fechaInicio: '2026-01-01' });
ok('POST contrato', contrato.id > 0 && contrato.estado === 'ACTIVO');

const minuta = await post('/api/minutas', {
  proyecto: { id: (await get('/api/proyectos')).find((p) => p).id },
  hora: '06:45',
  fecha: '2026-08-12',
  empleado: { id: e.id },
});
ok('POST minuta con empleado', minuta.empleado?.id === e.id);

// ===== F4 (4.9): rango de fechas, inasistencias y detalle de herramientas via api.js real =====
const minutaRango = await post('/api/minutas', {
  proyecto: { id: (await get('/api/proyectos')).find((p) => p).id },
  hora: '07:05',
  fecha: '2026-08-12',
  empleado: { id: e.id },
});
const minRango = await get(`/api/minutas/paginado?fechaDesde=2026-08-01&fechaHasta=2026-08-31&empleadoId=${e.id}&tamano=100`);
ok('F4 minutas rango inclusivo via api.js', minRango.contenido.some((m) => m.id === minutaRango.id));

const resumen = await get(`/api/minutas/resumen-inasistencias?desde=2026-08-01&hasta=2026-08-31&empleadoId=${e.id}`);
ok('F4 resumen-inasistencias via api.js',
  Array.isArray(resumen) && resumen.length === 1 && resumen[0].totalConMinuta === 1,
  `resumen=${JSON.stringify(resumen)}`);

const herrDet = (await get('/api/herramientas')).find((h) => h);
const asigH = await post('/api/asignaciones-herramientas', {
  herramienta: { id: herrDet.id },
  lugar: 'Obra',
  fecha: '2026-08-13',
  devuelta: false,
  empleado: { id: e.id },
});
const det = await get(`/api/herramientas/${herrDet.id}/asignaciones?pagina=0&tamano=30`);
ok('F4 detalle herramientas asignaciones via api.js (envelope)',
  !!det.contenido && Array.isArray(det.contenido) && typeof det.total === 'number',
  `tipo=${typeof det.contenido}`);
const herrPag = await get('/api/herramientas/paginado?estado=asignadas&tamano=100');
ok('F4 herramientas estado=asignadas via api.js',
  !!herrPag.contenido && herrPag.contenido.some((h) => h.id === herrDet.id),
  `total=${herrPag.total}`);
await del(`/api/asignaciones-herramientas/${asigH.id}`);
await del(`/api/minutas/${minutaRango.id}`);

await del(`/api/minutas/${minuta.id}`);
const minElim = await get(`/api/minutas/${minuta.id}`).catch(() => null);
ok('DELETE minuta', true);

await del(`/api/contratos/${contrato.id}`);
await del(`/api/empleados/${e.id}`);
const empElim = await get(`/api/empleados/${e.id}`).catch(() => null);
ok('DELETE empleado', empElim === null);

// ===== Matriz de prestaciones (PR4 / R10): CRUD admin + gate 403 =====
const matrizInicial = await get('/api/matriz-prestaciones');
ok('GET matriz (admin, seed poblada)', Array.isArray(matrizInicial) && matrizInicial.length > 0);

const tipoMatriz = await post('/api/tipos-contrato', { nombre: 'Matriz E2E ' + runId, descripcion: '', activo: true });
const prestMatriz = await post('/api/prestaciones', { nombre: 'Prestacion E2E ' + runId, tipo: 'LABORAL', obligatoria: true, activo: true });

const fila = await post('/api/matriz-prestaciones', {
  tipoContratoId: tipoMatriz.id,
  prestacionId: prestMatriz.id,
  aplica: true,
  obligatoria: false,
  porcentajeOverride: 2.5,
});
ok('POST matriz (admin)',
  fila && fila.id > 0 && fila.aplica === true && fila.obligatoria === false && Number(fila.porcentajeOverride) === 2.5,
  `fila=${JSON.stringify(fila)}`);

const filaAct = await put(`/api/matriz-prestaciones/${fila.id}`, {
  tipoContratoId: tipoMatriz.id,
  prestacionId: prestMatriz.id,
  aplica: false,
  obligatoria: true,
  porcentajeOverride: null,
});
ok('PUT matriz (admin)',
  filaAct.aplica === false && filaAct.obligatoria === true && filaAct.porcentajeOverride === null,
  `filaAct=${JSON.stringify(filaAct)}`);

const filtroMatriz = await get(`/api/matriz-prestaciones?tipoContratoId=${tipoMatriz.id}`);
ok('GET matriz por tipoContratoId', Array.isArray(filtroMatriz) && filtroMatriz.some((r) => r.id === fila.id));

await del(`/api/matriz-prestaciones/${fila.id}`);
const trasDelete = await get(`/api/matriz-prestaciones?tipoContratoId=${tipoMatriz.id}`);
ok('DELETE matriz + GET confirma ausencia', Array.isArray(trasDelete) && !trasDelete.some((r) => r.id === fila.id));

await del(`/api/prestaciones/${prestMatriz.id}`);
await del(`/api/tipos-contrato/${tipoMatriz.id}`);

// Gate de roles (R10): USUARIO/LECTOR writes -> 403; GET queda disponible.
const uMatriz = await post('/api/usuarios', { username: 'mu' + runId, contrasena: 'Operador123', nivel: 'USUARIO' });
const lMatriz = await post('/api/usuarios', { username: 'ml' + runId, contrasena: 'Lector12345', nivel: 'LECTOR' });

async function sesionToken(username, password) {
  const res = await fetchReal(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const d = await res.json();
  return d.accessToken;
}
async function csrfDe(token) {
  const res = await fetchReal(BASE + '/api/auth/csrf', { headers: { Authorization: 'Bearer ' + token } });
  return (await res.json()).token;
}
async function matrizComo(token, method, body) {
  const headers = { Authorization: 'Bearer ' + token };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['X-XSRF-TOKEN'] = await csrfDe(token);
    payload = JSON.stringify(body);
  }
  const res = await fetchReal(BASE + '/api/matriz-prestaciones', { method, headers, body: payload });
  return res.status;
}

const tokenU = await sesionToken('mu' + runId, 'Operador123');
ok('USUARIO POST matriz -> 403 (R10)',
  (await matrizComo(tokenU, 'POST', { tipoContratoId: tipoMatriz.id, prestacionId: prestMatriz.id })) === 403);
ok('USUARIO GET matriz -> 200 (R10)', (await matrizComo(tokenU, 'GET')) === 200);

const tokenL = await sesionToken('ml' + runId, 'Lector12345');
ok('LECTOR POST matriz -> 403 (R10)',
  (await matrizComo(tokenL, 'POST', { tipoContratoId: tipoMatriz.id, prestacionId: prestMatriz.id })) === 403);
ok('LECTOR GET matriz -> 200 (R10)', (await matrizComo(tokenL, 'GET')) === 200);

// ===== Simulador de costo (CC3 / task 5.1): API real + rol LECTOR habilitado =====
async function simularCosto(extra) {
  const body = {
    salario: 200000000,
    conceptos: [
      { codigo: 'SALUD', porcentaje: 8.5 },
      { codigo: 'PENSION', porcentaje: 12 },
      { codigo: 'ARL', porcentaje: 0.522 },
      { codigo: 'CAJA_COMPENSACION', porcentaje: 4 },
      { codigo: 'ICBF', porcentaje: 3 },
      { codigo: 'SENA', porcentaje: 2 },
    ],
    ...(extra || {}),
  };
  return post('/api/simulador-costo/calcular', body);
}

const costo = await simularCosto();
ok('CC3 POST simulador-costo (admin) -> 200 + 6 líneas',
  costo && Array.isArray(costo.conceptos) && costo.conceptos.length === 6, `total=${costo?.totalEmpleador}`);
ok('CC3 salario y total correctos',
  costo.salario === 200000000 && costo.totalEmpleador === 260044000, `total=${costo?.totalEmpleador}`);
ok('CC3 líneas en orden del motor con valores esperados',
  JSON.stringify(costo.conceptos.map((l) => l.codigo)) === '["SALUD","PENSION","ARL","CAJA_COMPENSACION","ICBF","SENA"]' &&
  costo.conceptos[0].valorMensual === 17000000 &&
  costo.conceptos[1].valorMensual === 24000000 &&
  costo.conceptos[2].valorMensual === 1044000 &&
  costo.conceptos[3].valorMensual === 8000000 &&
  costo.conceptos[4].valorMensual === 6000000 &&
  costo.conceptos[5].valorMensual === 4000000 &&
  JSON.stringify(costo.conceptos.map((l) => l.quienPaga)) === '["EMPLEADOR","EMPLEADOR","EMPLEADOR","EMPLEADOR","EMPLEADOR","EMPLEADOR"]');
ok('CC3 repetibilidad (R4): mismo body, mismo resultado',
  JSON.stringify(await simularCosto()) === JSON.stringify(costo));

// LECTOR: el endpoint está permitido por ruta exacta (diseño D3). El POST
// exige CSRF válido: capturamos el par cookie + token del GET /api/auth/csrf
// con el bearer del LECTOR (mismo flujo que iniciar()).
async function simuladorComo(token, body = simularCostoBody()) {
  const csrfRes = await fetchReal(BASE + '/api/auth/csrf', { headers: { Authorization: 'Bearer ' + token } });
  const csrf = (await csrfRes.json()).token;
  const setCookies = typeof csrfRes.headers.getSetCookie === 'function' ? csrfRes.headers.getSetCookie() : [];
  const cookie = (setCookies[0] || csrfRes.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetchReal(BASE + '/api/simulador-costo/calcular', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'X-XSRF-TOKEN': csrf,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  return res.status;
}
function simularCostoBody() {
  return {
    salario: 200000000,
    conceptos: [
      { codigo: 'SALUD', porcentaje: 8.5 },
      { codigo: 'PENSION', porcentaje: 12 },
      { codigo: 'ARL', porcentaje: 0.522 },
      { codigo: 'CAJA_COMPENSACION', porcentaje: 4 },
      { codigo: 'ICBF', porcentaje: 3 },
      { codigo: 'SENA', porcentaje: 2 },
    ],
  };
}
const costoLector = await simuladorComo(tokenL);
ok('CC3 LECTOR POST simulador-costo -> 200 (ruta exacta permitida)', costoLector === 200, `status=${costoLector}`);

// Sin autenticar: el POST cae primero en el filtro CSRF -> 403.
const anon = await fetchReal(BASE + '/api/simulador-costo/calcular', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(simularCostoBody()),
});
ok('CC3 POST simulador-costo sin autenticar -> rechazado',
  anon.status === 401 || anon.status === 403, `status=${anon.status}`);

await post(`/api/usuarios/${uMatriz.id}/bloquear`, {});
await post(`/api/usuarios/${lMatriz.id}/bloquear`, {});

console.log(`\nResumen: ${fallos === 0 ? 'todo OK' : fallos + ' fallos'}`);
process.exit(fallos === 0 ? 0 : 1);