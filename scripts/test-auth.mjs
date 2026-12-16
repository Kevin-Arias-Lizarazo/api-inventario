const BASE = process.argv[2] || "http://localhost:8080";
const ROOT_PWD = "AdminTest2026";

let fallos = 0;
let pasos = 0;

function ok(name, cond, detalle = "") {
  pasos++;
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    fallos++;
    console.log(`  FAIL ${name} ${detalle}`);
  }
}

// Same cookie handling as auth-lib.parseSetCookie: empty values clear the cookie.
function crearCookies() {
  const jar = {};
  return {
    guardar(res) {
      const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      for (const c of set) {
        const [pair] = c.split(";");
        const idx = pair.indexOf("=");
        if (idx <= 0) continue;
        const nombre = pair.slice(0, idx);
        const valor = pair.slice(idx + 1);
        if (valor === "") delete jar[nombre];
        else jar[nombre] = valor;
      }
    },
    cabecera() {
      return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

// Separate jars so the LECTOR session never mixes with the admin session.
const cookies = { admin: crearCookies(), lector: crearCookies() };

async function peticion(path, { method = "GET", body, token, csrf, cookie = "admin", formData } = {}) {
  const headers = {};
  let payload;
  if (formData) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body || {})) fd.append(k, v);
    payload = fd;
  } else {
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
  }
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (csrf) headers["X-XSRF-TOKEN"] = csrf;
  const destino = cookie || "admin";
  const cks = cookie ? cookies[destino].cabecera() : "";
  if (cks) headers["Cookie"] = cks;
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  cookies[destino].guardar(res);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

async function main() {
  console.log(`\nSEGURIDAD: ${BASE}\n`);

  let r = await peticion("/api/instalacion/estado", { cookie: false });
  const pendiente = r.status === 200
    && r.data !== null && typeof r.data === "object"
    && Object.keys(r.data).length === 1 && r.data.pendiente === true;
  ok("instalacion pendiente al inicio", pendiente, `status=${r.status} ${JSON.stringify(r.data)}`);
  if (!pendiente) {
    console.error("El servidor ya está instalado o no reporta la instalación pendiente; test-auth.mjs debe ejecutarse antes de test-api.mjs sobre una instalación nueva.");
    console.log(`\nResultado: ${pasos} pasos, ${fallos} fallos`);
    process.exit(1);
  }

  // C3 (Node API): single-use install token from INSTALL_TOKEN; ignored by the Java backend.
  const tokenInstalacion = process.env.INSTALL_TOKEN ? { tokenInstalacion: process.env.INSTALL_TOKEN } : {};
  r = await peticion("/api/instalacion/completar", { method: "POST", body: { rootPassword: ROOT_PWD, adminPassword: ROOT_PWD, ...tokenInstalacion }, cookie: false, formData: true });
  ok(
    "completar instalacion",
    r.status === 200
      && r.data?.usuario?.username === "root"
      && typeof r.data?.usuario?.id === "number"
      && typeof r.data?.secretoRecuperacion === "string"
      && r.data.secretoRecuperacion.length > 0,
    `status=${r.status} ${JSON.stringify(r.data)}`,
  );
  const secretoRoot = r.data?.secretoRecuperacion;
  const rootId = r.data?.usuario?.id;
  ok("root id obtenido", typeof rootId === "number" && Number.isInteger(rootId) && rootId > 0, `id=${rootId}`);

  r = await peticion("/api/instalacion/completar", { method: "POST", body: { rootPassword: "OtraClave2026" }, cookie: false, formData: true });
  ok("re-instalacion bloqueada (400)", r.status === 400 && r.data?.mensaje === "La instalación ya fue completada", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Root no puede iniciar sesión
  r = await peticion("/api/auth/login", { method: "POST", body: { username: "root", password: ROOT_PWD }, cookie: false });
  ok("login de ROOT bloqueado (400)", r.status === 400 && r.data?.mensaje === "Credenciales inválidas", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Admin inicia sesión
  r = await peticion("/api/auth/login", { method: "POST", body: { username: "admin", password: ROOT_PWD } });
  ok("login admin correcto", r.status === 200 && typeof r.data?.accessToken === "string" && r.data.accessToken.length > 0 && r.data.usuario?.nivel === "ADMIN", `status=${r.status}`);
  const tokenAdmin = r.data.accessToken;
  const adminId = r.data.usuario?.id;

  r = await peticion("/api/auth/csrf", { cookie: false });
  const csrf = r.data?.token;
  ok("obtener CSRF", typeof csrf === "string" && csrf.length > 0);

  // Crear usuario y lector
  r = await peticion("/api/usuarios", { method: "POST", body: { username: "op1", contrasena: "Operador123", nivel: "USUARIO" }, token: tokenAdmin, csrf });
  ok("crear USUARIO", r.status === 201 && r.data?.nivel === "USUARIO", `status=${r.status}`);
  const opId = r.data?.id;
  r = await peticion("/api/usuarios", { method: "POST", body: { username: "lec1", contrasena: "Lector12345", nivel: "LECTOR" }, token: tokenAdmin, csrf });
  ok("crear LECTOR", r.status === 201, `status=${r.status}`);
  r = await peticion("/api/usuarios", { method: "POST", body: { username: "admin2", contrasena: "Admin12345", nivel: "ADMIN" }, token: tokenAdmin, csrf });
  ok("no permite crear ADMIN (400)", r.status === 400 && r.data?.mensaje === "Solo se pueden crear usuarios con nivel SUPERVISOR, USUARIO o LECTOR", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Admin no puede bloquear root
  r = await peticion(`/api/usuarios/${rootId}/bloquear`, { method: "POST", token: tokenAdmin, csrf });
  ok("admin no puede bloquear root (409)", r.status === 409 && r.data?.mensaje === "La cuenta root no se puede modificar", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Admin no puede cambiar clave de root por el endpoint de terceros
  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { usuarioId: rootId, contrasena: "NuevaRoot2026" }, token: tokenAdmin, csrf });
  ok("admin no puede cambiar clave de root (400)", r.status === 400 && r.data?.mensaje === "No es posible cambiar la contraseña de root", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Admin no puede cambiar su propia clave por el endpoint de terceros
  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { usuarioId: adminId, contrasena: "NuevaAdmin123" }, token: tokenAdmin, csrf });
  ok("admin no cambia su propia clave por endpoint terceros (400)", r.status === 400 && r.data?.mensaje === "Use Mi cuenta para cambiar su propia contraseña", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Admin cambia clave de un USUARIO (tercero)
  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { usuarioId: opId, contrasena: "OperadorNueva1" }, token: tokenAdmin, csrf });
  ok("admin cambia clave de tercero (204)", r.status === 204, `status=${r.status}`);

  // ROOT (secreto) solo puede cambiar al admin
  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { usuarioId: opId, contrasena: "Nueva12345", secretoRoot }, csrf });
  ok("ROOT no puede cambiar clave de no-admin (400)", r.status === 400 && r.data?.mensaje === "ROOT solo puede restablecer la contraseña del admin", `status=${r.status} ${JSON.stringify(r.data)}`);

  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { contrasena: "AdminTemp12345", secretoRoot }, csrf });
  ok("ROOT restablece clave del admin (204)", r.status === 204, `status=${r.status}`);

  // login admin con nueva clave (tras ROOT) -> al cerrar sesion previa se invalidó
  r = await peticion("/api/empleados", { token: tokenAdmin });
  ok("sesion del admin invalidada tras restablecer clave (401)", r.status === 401 && r.data?.mensaje === "No autorizado", `status=${r.status} ${JSON.stringify(r.data)}`);

  r = await peticion("/api/auth/login", { method: "POST", body: { username: "admin", password: "AdminTemp12345" } });
  ok("login admin con clave restablecida", r.status === 200 && typeof r.data?.accessToken === "string" && r.data.accessToken.length > 0, `status=${r.status} ${JSON.stringify(r.data)}`);
  const tokenAdmin2 = r.data?.accessToken;

  // soft-delete: bloquear no elimina el registro (sigue listado)
  r = await peticion("/api/usuarios", { token: tokenAdmin2 });
  ok("listar usuarios excluye root", r.status === 200 && Array.isArray(r.data) && !r.data.some((u) => u.id === rootId), `status=${r.status} datos=${JSON.stringify(r.data)}`);

  // CSRF exigido en escritura protegida
  r = await peticion("/api/usuarios", { method: "POST", body: { username: "sincsrf", contrasena: "xxxx1234", nivel: "LECTOR" }, token: tokenAdmin2 });
  ok("POST sin CSRF (403)", r.status === 403 && r.data?.mensaje === "Acceso denegado", `status=${r.status} ${JSON.stringify(r.data)}`);

  // Devolver la clave del admin al valor compartido para que otras suites entren
  r = await peticion("/api/auth/cambiar-contrasena-usuario", { method: "POST", body: { contrasena: ROOT_PWD, secretoRoot }, csrf });
  ok("ROOT restaura clave compartida del admin (204)", r.status === 204, `status=${r.status}`);

  // LECTOR en asignaciones-materiales: lectura permitida, escritura bloqueada (AM-1).
  // Usa su propio jar de cookies para no mezclarse con la sesión del admin.
  r = await peticion("/api/auth/login", { method: "POST", body: { username: "lec1", password: "Lector12345" }, cookie: "lector" });
  ok("login LECTOR", r.status === 200 && typeof r.data?.accessToken === "string" && r.data.accessToken.length > 0 && r.data.usuario?.nivel === "LECTOR", `status=${r.status}`);
  const tokenLector = r.data.accessToken;
  r = await peticion("/api/auth/csrf", { cookie: "lector" });
  const csrfLector = r.data?.token;
  ok("CSRF de la sesión LECTOR", typeof csrfLector === "string" && csrfLector.length > 0);
  r = await peticion("/api/asignaciones-materiales", { token: tokenLector, cookie: "lector" });
  ok("LECTOR puede leer asignaciones-materiales (200)", r.status === 200 && Array.isArray(r.data), `status=${r.status}`);
  r = await peticion("/api/asignaciones-materiales", { method: "POST", body: { material: { id: 1 }, proyecto: { id: 1 }, cantidad: 1 }, token: tokenLector, csrf: csrfLector, cookie: "lector" });
  ok("LECTOR no puede crear asignaciones-materiales (403)", r.status === 403 && r.data?.mensaje === "El rol LECTOR solo puede consultar información", `status=${r.status} ${JSON.stringify(r.data)}`);

  console.log(`\nResultado: ${pasos} pasos, ${fallos} fallos`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
