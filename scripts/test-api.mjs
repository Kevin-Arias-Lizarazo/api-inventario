const BASE = process.argv[2] || "http://localhost:8080";
import { iniciar, para } from "./auth-lib.mjs";

let fallos = 0;
let pasos = 0;

// C1: file URLs come back signed: /archivos/<name>?exp=<epoch>&sig=<hmac>
function firmada(url, base) {
  if (typeof url !== "string" || !url.startsWith(base + "?")) return false;
  return /^exp=\d+&sig=[A-Za-z0-9_-]+$/.test(url.slice(base.length + 1));
}

function ok(name, cond, detalle = "") {
  pasos++;
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    fallos++;
    console.log(`  FAIL ${name} ${detalle}`);
  }
}

async function request(path, { method = "GET", body, headers = {}, blob, bin, raw } = {}) {
  const opts = { method, headers: { ...headers } };
  para(opts.headers, path, method);
  if (raw !== undefined) {
    opts.body = raw;
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers["Content-Type"] = "application/json";
  }
  if (blob !== undefined) {
    opts.body = blob;
  }
  const res = await fetch(`${BASE}${path}`, opts);
  if (bin) {
    const buf = await res.arrayBuffer();
    return { status: res.status, data: buf, bytes: buf.byteLength };
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function main() {
  console.log(`\nAPI: ${BASE}\n`);
  await iniciar(BASE);
  const runId = Date.now();

  const listaEmpleados = await request("/api/empleados");
  ok("GET /api/empleados", listaEmpleados.status === 200 && Array.isArray(listaEmpleados.data));

  const emp = await request("/api/empleados", {
    method: "POST",
    body: {
      nombre: "María López " + runId,
      documento: "99.888.777",
      cargo: "Ayudante de obra",
      telefono: "+57 300 000 0000",
      correo: "maria@empresa.com",
      fechaIngreso: "2026-01-15",
      hojaVida: "Ingeniera civil, 5 años de experiencia.",
    },
  });
  ok("POST empleado (UTF-8)", emp.status === 201 && emp.data.id > 0, JSON.stringify(emp.data));
  ok("nombre UTF-8 intacto", emp.data.nombre === "María López " + runId, `recibido=${emp.data.nombre}`);
  const empId = emp.data.id;
  ok("código auto de empleado", emp.data.codigo === "E" + empId, `codigo=${emp.data.codigo}`);

  const empDup = await request("/api/empleados", {
    method: "POST",
    body: { nombre: "María López " + runId },
  });
  ok("rechaza nombre duplicado de empleado (400)", empDup.status === 400, `status=${empDup.status}`);

  const listaBusqueda = await request("/api/empleados?q=maria");
  ok("GET empleados?q=maria", listaBusqueda.status === 200 && listaBusqueda.data.some((e) => e.id === empId));

  const contratoEmp = await request("/api/contratos", {
    method: "POST",
    body: { empleado: { id: empId }, fechaInicio: "2026-01-01" },
  });
  ok("POST contrato ACTIVO", contratoEmp.status === 201 && contratoEmp.data.estado === "ACTIVO");
  const listaEmpContratado = await request("/api/empleados");
  ok("empleado figura contratado", listaEmpContratado.data.find((e) => e.id === empId)?.contratado === true);

  const empPut = await request(`/api/empleados/${empId}`, {
    method: "PUT",
    body: { ...emp.data, cargo: "Supervisora" },
  });
  ok("PUT empleado", empPut.status === 200 && empPut.data.cargo === "Supervisora");

  const proy = await request("/api/proyectos", {
    method: "POST",
    body: { nombre: "Edificio Norte " + runId, cliente: "Constructora XYZ", ubicacion: "Bogotá" },
  });
  ok("POST proyecto", proy.status === 201 && proy.data.id > 0);
  ok("código auto de proyecto", proy.data.codigo === "P" + proy.data.id, `codigo=${proy.data.codigo}`);

  const busqueda = await request(`/api/buscar?q=${encodeURIComponent("Edificio Norte")}`);
  ok("búsqueda global de proyecto",
    busqueda.status === 200 && busqueda.data.some((x) => x.recurso === "proyecto" && x.id === proy.data.id),
    `status=${busqueda.status} ${JSON.stringify(busqueda.data)}`);
  const busquedaVacia = await request("/api/buscar?q=");
  ok("búsqueda global vacía (200)", busquedaVacia.status === 200 && Array.isArray(busquedaVacia.data), `status=${busquedaVacia.status}`);

  const minuta = await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "07:30", fecha: "2026-08-12", empleado: { id: empId } },
  });
  ok("POST minuta", minuta.status === 201 && minuta.data.proyecto?.nombre === "Edificio Norte " + runId);

  const minutaSinEmp = await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "07:30", fecha: "2026-08-12" },
  });
  ok("rechaza minuta sin empleado (400)", minutaSinEmp.status === 400, `status=${minutaSinEmp.status}`);

  const borrarProyConMinutas = await request(`/api/proyectos/${proy.data.id}`, { method: "DELETE" });
  ok("no permite eliminar proyecto con minutas (409)", borrarProyConMinutas.status === 409, `status=${borrarProyConMinutas.status}`);

  const finalizado = await request(`/api/proyectos/${proy.data.id}/finalizar`, { method: "POST" });
  ok("finalizar proyecto", finalizado.status === 200 && finalizado.data.estado === "FINALIZADO" && !!finalizado.data.fechaFin);

  const ropa = await request("/api/entregas-ropa", {
    method: "POST",
    body: {
      fecha: "2026-08-12",
      fotoUrl: "/archivos/foto_ropa.png",
      firmaUrl: "/archivos/firma_empleado.png",
      observacion: "Botas y overol",
      empleado: { id: empId },
    },
  });
  ok("POST entrega de ropa", ropa.status === 201 && ropa.data.fotoUrl.startsWith("/archivos/"));

  const eppCat = await request("/api/epp", {
    method: "POST",
    body: { nombre: "Casco " + runId, stock: 10, fotoUrl: "/archivos/foto_eppcat.png" },
  });
  ok("POST epp (inventario)", eppCat.status === 201 && eppCat.data.stock === 10 && firmada(eppCat.data.fotoUrl, "/archivos/foto_eppcat.png"));

  const epp = await request("/api/entregas-epp", {
    method: "POST",
    body: {
      fecha: "2026-08-12",
      epp: { id: eppCat.data.id },
      observacion: "Entrega trimestral",
      fotoUrl: "/archivos/foto_epp.png",
      firmaUrl: "/archivos/firma_epp.png",
      empleado: { id: empId },
    },
  });
  ok("POST entrega de EPP (con foto y firma)", epp.status === 201 && epp.data.epp?.id === eppCat.data.id && firmada(epp.data.fotoUrl, "/archivos/foto_epp.png") && firmada(epp.data.firmaUrl, "/archivos/firma_epp.png"));

  const eppStock1 = await request(`/api/epp/${eppCat.data.id}`);
  ok("stock epp tras entrega = 9", eppStock1.data.stock === 9, `stock=${eppStock1.data.stock}`);

  const eppSinStock = await request("/api/epp", { method: "POST", body: { nombre: "Casco 2 " + runId, stock: 0 } });
  const entregaSinStock = await request("/api/entregas-epp", {
    method: "POST",
    body: { fecha: "2026-08-12", epp: { id: eppSinStock.data.id }, empleado: { id: empId } },
  });
  ok("bloquea entrega EPP sin stock (400)", entregaSinStock.status === 400, `status=${entregaSinStock.status}`);

  const eppDel = await request(`/api/entregas-epp/${epp.data.id}`, { method: "DELETE" });
  ok("eliminar entrega EPP (204)", eppDel.status === 204, `status=${eppDel.status}`);

  const eppStock2 = await request(`/api/epp/${eppCat.data.id}`);
  ok("stock epp restaurado = 10", eppStock2.data.stock === 10, `stock=${eppStock2.data.stock}`);

  const eppEntrega2 = await request("/api/entregas-epp", {
    method: "POST",
    body: { fecha: "2026-08-12", epp: { id: eppCat.data.id }, empleado: { id: empId } },
  });
  const eppFilt = await request("/api/entregas-epp/filtradas?fecha=2026-08-12&orden=asc&pagina=0&tamano=100");
  ok(
    "entregas-epp/filtradas por fecha (asc)",
    eppFilt.data.contenido.some((m) => m.id === eppEntrega2.data.id) && eppFilt.data.contenido.every((m) => m.fecha === "2026-08-12")
  );
  const eppFiltEmp = await request(`/api/entregas-epp/filtradas?empleadoId=${empId}&pagina=0&tamano=100`);
  ok("entregas-epp/filtradas por empleado", eppFiltEmp.data.contenido.every((m) => m.empleado?.id === empId));
  await request(`/api/entregas-epp/${eppEntrega2.data.id}`, { method: "DELETE" });

  const herr = await request("/api/herramientas", {
    method: "POST",
    body: { nombre: "Martillo " + runId, marca: "Stanley", cantidadTotal: 5, fotoUrl: "/archivos/foto_herr.png" },
  });
  ok("POST herramienta (inventario)", herr.status === 201 && herr.data.id > 0 && herr.data.cantidadTotal === 5 && firmada(herr.data.fotoUrl, "/archivos/foto_herr.png"));
  const herrId = herr.data.id;
  ok("código auto de herramienta", herr.data.codigo === "H" + herrId, `codigo=${herr.data.codigo}`);

  const inv1 = await request("/api/herramientas");
  const h1 = inv1.data.find((h) => h.id === herrId);
  ok("cantidades iniciales (5 total, 0 asignada, 0 dañada, 5 disp)", h1.cantidadTotal === 5 && h1.cantidadAsignada === 0 && h1.cantidadDanada === 0 && h1.cantidadDisponible === 5);

  const asig1 = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: herrId }, lugar: "Obra 1", fecha: "2026-08-12", devuelta: false, empleado: { id: empId } },
  });
  const asig2 = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: herrId }, lugar: "Obra 2", fecha: "2026-08-12", devuelta: false, empleado: { id: empId } },
  });
  ok("dos asignaciones creadas", asig1.status === 201 && asig2.status === 201);

  const inv2 = await request("/api/herramientas");
  const h2 = inv2.data.find((h) => h.id === herrId);
  ok("tras asignar 2 -> asignada 2, disponible 3", h2.cantidadAsignada === 2 && h2.cantidadDisponible === 3);

  const asig3 = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: herrId }, lugar: "Obra 3", fecha: "2026-08-12", devuelta: false, empleado: { id: empId } },
  });
  const inv3 = await request("/api/herramientas");
  const h3 = inv3.data.find((h) => h.id === herrId);
  ok("tercera asignación ok -> asignada 3, disponible 2", asig3.status === 201 && h3.cantidadAsignada === 3 && h3.cantidadDisponible === 2);

  const danada1 = await request(`/api/herramientas/${herrId}/danada`, { method: "POST" });
  ok("marcar 1 dañada", danada1.status === 200);
  const inv4 = await request("/api/herramientas");
  const h4 = inv4.data.find((h) => h.id === herrId);
  ok("tras dañada -> dañada 1, disponible 1", h4.cantidadDanada === 1 && h4.cantidadDisponible === 1);

  const perdida1 = await request(`/api/herramientas/${herrId}/perdida`, { method: "POST" });
  ok("marcar 1 pérdida (listable en API)", perdida1.status === 200 && perdida1.data.cantidadPerdida === 1);

  const invPerd = await request("/api/herramientas");
  const hPerd = invPerd.data.find((h) => h.id === herrId);
  ok("tras pérdida -> perdida 1, disponible 0", hPerd.cantidadPerdida === 1 && hPerd.cantidadDisponible === 0);

  const asignarSinDisp = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: herrId }, lugar: "Obra 4", fecha: "2026-08-12", devuelta: false, empleado: { id: empId } },
  });
  ok("rechaza asignar sin unidades disponibles (400)", asignarSinDisp.status === 400, `status=${asignarSinDisp.status}`);

  const reparar1 = await request(`/api/herramientas/${herrId}/reparar`, { method: "POST" });
  ok("reparar 1 dañada", reparar1.status === 200 && reparar1.data.cantidadDanada === 0);
  const inv5 = await request("/api/herramientas");
  const h5 = inv5.data.find((h) => h.id === herrId);
  ok("tras reparar -> dañada 0, disponible 1", h5.cantidadDanada === 0 && h5.cantidadDisponible === 1);
  const danada2 = await request(`/api/herramientas/${herrId}/danada`, { method: "POST" });
  ok("marca otra unidad como dañada para desechar", danada2.status === 200);
  const desecharDanada = await request(`/api/herramientas/${herrId}/desechar-danada`, { method: "POST" });
  ok("desechar dañada -> perdida", desecharDanada.status === 200 && desecharDanada.data.cantidadDanada === 0 && desecharDanada.data.cantidadPerdida === 2);

  const borrarEnUso = await request(`/api/herramientas/${herrId}`, { method: "DELETE" });
  ok("no permite eliminar herramienta con asignaciones activas (409)", borrarEnUso.status === 409, `status=${borrarEnUso.status}`);

  await request(`/api/asignaciones-herramientas/${asig1.data.id}`, { method: "DELETE" });
  await request(`/api/asignaciones-herramientas/${asig2.data.id}`, { method: "DELETE" });
  await request(`/api/asignaciones-herramientas/${asig3.data.id}`, { method: "DELETE" });
  const inv6 = await request("/api/herramientas");
  const h6 = inv6.data.find((h) => h.id === herrId);
  ok("tras devolver todas -> asignada 0, disponible 3", h6.cantidadAsignada === 0 && h6.cantidadDisponible === 3);

  const borrarLibre = await request(`/api/herramientas/${herrId}`, { method: "DELETE" });
  ok("eliminar herramienta sin asignaciones activas (204)", borrarLibre.status === 204, `status=${borrarLibre.status}`);

  const borrada = await request(`/api/herramientas/${herrId}`);
  ok("herramienta ya no existe", borrada.status === 404);

  const hMov = await request("/api/herramientas", { method: "POST", body: { nombre: "Compresor " + runId, cantidadTotal: 2 } });
  const hmIng = await request(`/api/herramientas/${hMov.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "INGRESO", cantidad: 3, fecha: "2026-08-12", observacion: "Compra" },
  });
  ok("movimiento ingreso herramienta", hmIng.status === 201 && hmIng.data.cantidad === 3);

  const hMovDesp = await request(`/api/herramientas/${hMov.data.id}`);
  ok("cantidad total tras ingreso = 5", hMovDesp.data.cantidadTotal === 5, `total=${hMovDesp.data.cantidadTotal}`);

  const hmEgr = await request(`/api/herramientas/${hMov.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "EGRESO", cantidad: 1, fecha: "2026-08-12", observacion: "Baja" },
  });
  ok("movimiento egreso herramienta", hmEgr.status === 201);

  const hMovDesp2 = await request(`/api/herramientas/${hMov.data.id}`);
  ok("cantidad total tras egreso = 4", hMovDesp2.data.cantidadTotal === 4, `total=${hMovDesp2.data.cantidadTotal}`);

  const hmList = await request(`/api/herramientas/${hMov.data.id}/movimientos`);
  ok("lista movimientos herramienta", hmList.status === 200 && hmList.data.length === 2);

  const hmOver = await request(`/api/herramientas/${hMov.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "EGRESO", cantidad: 999, fecha: "2026-08-12" },
  });
  ok("rechaza egreso que deja sin unidades (400)", hmOver.status === 400, `status=${hmOver.status}`);

  const hmDel = await request(`/api/movimientos-herramientas/${hmIng.data.id}`, { method: "DELETE" });
  ok("eliminar movimiento herramienta (204)", hmDel.status === 204, `status=${hmDel.status}`);

  const hMovDesp3 = await request(`/api/herramientas/${hMov.data.id}`);
  ok("cantidad restaurada tras eliminar movimiento = 1", hMovDesp3.data.cantidadTotal === 1, `total=${hMovDesp3.data.cantidadTotal}`);

  const hMovElim = await request(`/api/herramientas/${hMov.data.id}`, { method: "DELETE" });
  ok("eliminar herramienta con movimientos (204)", hMovElim.status === 204, `status=${hMovElim.status}`);

  const empCont = await request("/api/empleados", { method: "POST", body: { nombre: "Contratado " + runId } });
  const minSinContrato = await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "08:00", fecha: "2026-08-12", empleado: { id: empCont.data.id } },
  });
  ok("bloquea minuta sin contrato activo (400)", minSinContrato.status === 400, `status=${minSinContrato.status}`);

  const contrCont = await request("/api/contratos", {
    method: "POST",
    body: { empleado: { id: empCont.data.id }, fechaInicio: "2026-01-01" },
  });
  ok("POST contrato (empleado pasa a contratado)", contrCont.status === 201);

  const minConContrato = await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "08:00", fecha: "2026-08-12", empleado: { id: empCont.data.id } },
  });
  ok("minuta permitida con contrato (201)", minConContrato.status === 201);

  const hRet = await request("/api/herramientas", { method: "POST", body: { nombre: "Nivel láser " + runId, cantidadTotal: 1 } });
  const asigRet = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: hRet.data.id }, lugar: "Obra", fecha: "2026-08-12", devuelta: false, empleado: { id: empCont.data.id } },
  });
  ok("asignación permitida con contrato (201)", asigRet.status === 201);

  const concluido = await request(`/api/contratos/${contrCont.data.id}/concluir`, { method: "POST" });
  ok("concluir contrato", concluido.status === 200 && concluido.data.estado === "CONCLUIDO");

  const minPost = await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "08:00", fecha: "2026-08-12", empleado: { id: empCont.data.id } },
  });
  ok("bloquea minuta tras concluir contrato (400)", minPost.status === 400, `status=${minPost.status}`);

  const eppPost = await request("/api/entregas-epp", {
    method: "POST",
    body: { fecha: "2026-08-12", epp: { id: eppCat.data.id }, empleado: { id: empCont.data.id } },
  });
  ok("bloquea entrega EPP tras concluir (400)", eppPost.status === 400, `status=${eppPost.status}`);

  const ropaPost = await request("/api/entregas-ropa", {
    method: "POST",
    body: { fecha: "2026-08-12", empleado: { id: empCont.data.id } },
  });
  ok("bloquea entrega ropa tras concluir (400)", ropaPost.status === 400, `status=${ropaPost.status}`);

  const asigPost = await request("/api/asignaciones-herramientas", {
    method: "POST",
    body: { herramienta: { id: hRet.data.id }, lugar: "Otra", fecha: "2026-08-12", devuelta: false, empleado: { id: empCont.data.id } },
  });
  ok("bloquea nueva asignación tras concluir (400)", asigPost.status === 400, `status=${asigPost.status}`);

  const devolucion = await request(`/api/asignaciones-herramientas/${asigRet.data.id}`, {
    method: "PUT",
    body: {
      ...asigRet.data,
      // Contrato nuevo: devolución = cantidad negativa (cantidad firmada). No valida contrato.
      cantidad: -1,
      devuelta: true,
      fechaDevolucion: "2026-08-12",
      herramienta: { id: hRet.data.id },
      empleado: { id: empCont.data.id },
    },
  });
  ok("permite devolución sin contrato activo (200)", devolucion.status === 200 && devolucion.data.devuelta === true);

  const listaEmpNoContratado = await request("/api/empleados");
  ok("empleado ya no figura contratado", listaEmpNoContratado.data.find((e) => e.id === empCont.data.id)?.contratado === false);

  const soloContratados = await request("/api/empleados?contratados=true");
  ok(
    "endpoint ?contratados=true incluye contratados y excluye sin contrato",
    soloContratados.data.some((e) => e.id === empId) === true &&
      soloContratados.data.some((e) => e.id === empCont.data.id) === false
  );

  const mat = await request("/api/materiales", {
    method: "POST",
    body: { nombre: "Varilla 3/8 " + runId, unidad: "unidad", descripcion: "Acero corrugado", fotoUrl: "/archivos/foto_mat.png" },
  });
  ok("POST material (con imagen)", mat.status === 201 && mat.data.stock === 0 && firmada(mat.data.fotoUrl, "/archivos/foto_mat.png"));

  // The shared inventory form always sends unidad and fechaVencimiento; like Spring/Jackson,
  // fields a resource does not have must be ignored, never rejected.
  const matExtra = await request("/api/materiales", { method: "POST", body: { nombre: "Tubo extra " + runId, unidad: "", fechaVencimiento: null, campoInventado: 1 } });
  ok("POST material ignora campos que no tiene (201)", matExtra.status === 201 && !("fechaVencimiento" in matExtra.data), `status=${matExtra.status} ${JSON.stringify(matExtra.data)}`);
  const eppExtra = await request("/api/epp", { method: "POST", body: { nombre: "Guantes extra " + runId, unidad: "", stock: 0 } });
  ok("POST epp ignora campos que no tiene (201)", eppExtra.status === 201, `status=${eppExtra.status} ${JSON.stringify(eppExtra.data)}`);

  const ingreso = await request(`/api/materiales/${mat.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "INGRESO", cantidad: 100, fecha: "2026-08-12", observacion: "Compra #1" },
  });
  ok("POST ingreso", ingreso.status === 201 && ingreso.data.cantidad === 100);

  const despuesDeIngreso = await request(`/api/materiales/${mat.data.id}`);
  ok("stock tras ingreso = 100", despuesDeIngreso.data.stock === 100, `stock=${despuesDeIngreso.data.stock}`);

  await request(`/api/materiales/${mat.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "EGRESO", cantidad: 30, fecha: "2026-08-12", observacion: "Uso en obra" },
  });
  const despuesDeEgreso = await request(`/api/materiales/${mat.data.id}`);
  ok("stock tras egreso = 70", despuesDeEgreso.data.stock === 70, `stock=${despuesDeEgreso.data.stock}`);

  const egresoExcesivo = await request(`/api/materiales/${mat.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "EGRESO", cantidad: 99999, fecha: "2026-08-12" },
  });
  ok("egreso excesivo bloqueado (400)", egresoExcesivo.status === 400, `status=${egresoExcesivo.status}`);

  const movs = await request(`/api/materiales/${mat.data.id}/movimientos`);
  ok("GET movimientos del material", movs.status === 200 && movs.data.length === 2);

  const cons = await request("/api/consumibles", {
    method: "POST",
    body: { nombre: "Guantes de carnaza " + runId, unidad: "par", fotoUrl: "/archivos/foto_cons.png" },
  });
  ok("código auto de consumible", cons.data.codigo === "C" + cons.data.id, `codigo=${cons.data.codigo}`);
  await request(`/api/consumibles/${cons.data.id}/movimientos`, {
    method: "POST",
    body: { tipo: "INGRESO", cantidad: 50, fecha: "2026-08-12", observacion: "Reabastecimiento" },
  });
  const consStock = await request(`/api/consumibles/${cons.data.id}`);
  ok("consumible stock tras ingreso = 50", consStock.data.stock === 50, `stock=${consStock.data.stock}`);

  const asigCons = await request("/api/asignaciones-consumibles", {
    method: "POST",
    body: { consumible: { id: cons.data.id }, proyecto: { id: proy.data.id }, cantidad: 5, fecha: "2026-08-12", observacion: "Entrega" },
  });
  ok("POST asignación consumible", asigCons.status === 201 && asigCons.data.cantidad === 5 && asigCons.data.proyecto?.id === proy.data.id);

  const consStock2 = await request(`/api/consumibles/${cons.data.id}`);
  ok("stock consumible tras asignar 5 = 45", consStock2.data.stock === 45, `stock=${consStock2.data.stock}`);

  const overCons = await request("/api/asignaciones-consumibles", {
    method: "POST",
    body: { consumible: { id: cons.data.id }, proyecto: { id: proy.data.id }, cantidad: 9999, fecha: "2026-08-12" },
  });
  ok("rechaza asignar más de lo disponible (400)", overCons.status === 400, `status=${overCons.status}`);

  const sinProyectoCons = await request("/api/asignaciones-consumibles", {
    method: "POST",
    body: { consumible: { id: cons.data.id }, cantidad: 1, fecha: "2026-08-12" },
  });
  ok("rechaza asignación sin proyecto (400)", sinProyectoCons.status === 400, `status=${sinProyectoCons.status}`);

  const delCons = await request(`/api/asignaciones-consumibles/${asigCons.data.id}`, { method: "DELETE" });
  ok("eliminar asignación consumible (204)", delCons.status === 204, `status=${delCons.status}`);

  const consStock3 = await request(`/api/consumibles/${cons.data.id}`);
  ok("stock restaurado tras eliminar = 50", consStock3.data.stock === 50, `stock=${consStock3.data.stock}`);

  // ===== Asignaciones de materiales (PR2, AM-1..AM-4) =====
  const asigMat = await request("/api/asignaciones-materiales", {
    method: "POST",
    body: { material: { id: mat.data.id }, proyecto: { id: proy.data.id }, cantidad: 5, fecha: "2026-08-12", observacion: "Entrega a obra" },
  });
  ok("POST asignación material", asigMat.status === 201 && asigMat.data.cantidad === 5 && asigMat.data.material?.id === mat.data.id && asigMat.data.proyecto?.id === proy.data.id, `status=${asigMat.status}`);

  const matStock1 = await request(`/api/materiales/${mat.data.id}`);
  ok("stock material tras asignar 5 = 65", matStock1.data.stock === 65, `stock=${matStock1.data.stock}`);

  const movsMat = await request(`/api/materiales/${mat.data.id}/movimientos`);
  ok("EGRESO 'Asignación #id' visible en movimientos", movsMat.status === 200 && movsMat.data.some((m) => m.tipo === "EGRESO" && m.observacion === `Asignación #${asigMat.data.id}`), `status=${movsMat.status}`);

  const overMat = await request("/api/asignaciones-materiales", {
    method: "POST",
    body: { material: { id: mat.data.id }, proyecto: { id: proy.data.id }, cantidad: 9999, fecha: "2026-08-12" },
  });
  ok("rechaza asignar más de lo disponible (400)", overMat.status === 400, `status=${overMat.status}`);

  const sinProyectoMat = await request("/api/asignaciones-materiales", {
    method: "POST",
    body: { material: { id: mat.data.id }, cantidad: 1, fecha: "2026-08-12" },
  });
  ok("rechaza asignación de material sin proyecto (400)", sinProyectoMat.status === 400, `status=${sinProyectoMat.status}`);

  const putMat = await request(`/api/asignaciones-materiales/${asigMat.data.id}`, {
    method: "PUT",
    body: { material: { id: mat.data.id }, proyecto: { id: proy.data.id }, cantidad: 8, fecha: "2026-08-12", observacion: "Entrega a obra" },
  });
  ok("PUT delta mismo material (5 → 8)", putMat.status === 200 && putMat.data.cantidad === 8, `status=${putMat.status}`);
  const matStock2 = await request(`/api/materiales/${mat.data.id}`);
  ok("stock tras delta 5→8 = 62", matStock2.data.stock === 62, `stock=${matStock2.data.stock}`);

  const putOverMat = await request(`/api/asignaciones-materiales/${asigMat.data.id}`, {
    method: "PUT",
    body: { material: { id: mat.data.id }, proyecto: { id: proy.data.id }, cantidad: 9999, fecha: "2026-08-12", observacion: "Entrega a obra" },
  });
  ok("PUT rechaza sobre-asignar (400)", putOverMat.status === 400, `status=${putOverMat.status}`);

  const matB = await request("/api/materiales", {
    method: "POST",
    body: { nombre: "Aditivo Fraguar " + runId, unidad: "litro", stock: 10 },
  });
  ok("siembra material B para swap", matB.status === 201 && matB.data.stock === 10, `status=${matB.status}`);

  const swapMat = await request(`/api/asignaciones-materiales/${asigMat.data.id}`, {
    method: "PUT",
    body: { material: { id: matB.data.id }, proyecto: { id: proy.data.id }, cantidad: 4, fecha: "2026-08-12", observacion: "Entrega a obra" },
  });
  ok("PUT swap de material", swapMat.status === 200 && swapMat.data.material?.id === matB.data.id, `status=${swapMat.status}`);
  const matAStock = await request(`/api/materiales/${mat.data.id}`);
  ok("stock A restaurado tras swap = 70", matAStock.data.stock === 70, `stock=${matAStock.data.stock}`);
  const matBStock = await request(`/api/materiales/${matB.data.id}`);
  ok("stock B tras swap = 6", matBStock.data.stock === 6, `stock=${matBStock.data.stock}`);
  const movsMatA = await request(`/api/materiales/${mat.data.id}/movimientos`);
  ok("movimientos de A vuelven a 2 tras swap", movsMatA.data.length === 2, `len=${movsMatA.data.length}`);

  const pagMat = await request("/api/asignaciones-materiales/paginado");
  ok("paginado asignaciones-materiales", pagMat.status === 200 && Array.isArray(pagMat.data.contenido) && pagMat.data.contenido.some((x) => x.id === asigMat.data.id), `status=${pagMat.status}`);

  const delMat = await request(`/api/asignaciones-materiales/${asigMat.data.id}`, { method: "DELETE" });
  ok("eliminar asignación material (204)", delMat.status === 204, `status=${delMat.status}`);
  const matBStock2 = await request(`/api/materiales/${matB.data.id}`);
  ok("stock B restaurado tras eliminar = 10", matBStock2.data.stock === 10, `stock=${matBStock2.data.stock}`);
  const movsMatB = await request(`/api/materiales/${matB.data.id}/movimientos`);
  ok("movimientos de B vuelven a 0 tras eliminar", movsMatB.data.length === 0, `len=${movsMatB.data.length}`);

  // MA-2: un material con asignación activa (EGRESO) no se puede borrar (tieneMovimientos)
  const matProt = await request("/api/materiales", {
    method: "POST",
    body: { nombre: "Material Protegido " + runId, unidad: "bulto", stock: 10 },
  });
  await request("/api/asignaciones-materiales", {
    method: "POST",
    body: { material: { id: matProt.data.id }, proyecto: { id: proy.data.id }, cantidad: 2, fecha: "2026-08-12", observacion: "Protección" },
  });
  const delMaterialProtegido = await request(`/api/materiales/${matProt.data.id}`, { method: "DELETE" });
  ok("DELETE material con asignación activa -> 4xx", delMaterialProtegido.status >= 400, `status=${delMaterialProtegido.status}`);

  const eEsc = await request("/api/empleados", { method: "POST", body: { nombre: "Escan " + runId } });
  await request("/api/contratos", { method: "POST", body: { empleado: { id: eEsc.data.id }, fechaInicio: "2026-01-01" } });
  const codEmp = "E" + eEsc.data.id;

  const hEsc = await request("/api/herramientas", { method: "POST", body: { nombre: "Martillo Esc " + runId, cantidadTotal: 4 } });
  const codHer = "H" + hEsc.data.id;

  const cEsc = await request("/api/consumibles", { method: "POST", body: { nombre: "Disco Esc " + runId, stock: 8 } });
  const codCons = "C" + cEsc.data.id;

  const pEsc = await request("/api/proyectos", { method: "POST", body: { nombre: "Proy Esc " + runId } });
  const codProy = "P" + pEsc.data.id;

  ok("códigos auto generados", codEmp === "E" + eEsc.data.id && codHer === "H" + hEsc.data.id && codCons === "C" + cEsc.data.id && codProy === "P" + pEsc.data.id);

  const proysActivos = await request("/api/proyectos?estado=ACTIVO");
  ok(
    "endpoint proyectos ?estado=ACTIVO excluye finalizados",
    proysActivos.data.some((p) => p.id === pEsc.data.id) === true &&
      proysActivos.data.some((p) => p.id === proy.data.id) === false
  );

  const escAH = await request("/api/escaneos", {
    method: "POST",
    body: [{ operacion: "AH", destinoCodigo: codEmp, items: [{ codigo: codHer, cantidad: 2 }] }],
  });
  ok("escaneo AH (2 registros)", escAH.data[0].ok === true && escAH.data[0].registrosCreados === 2);

  const hEsc1 = await request(`/api/herramientas/${hEsc.data.id}`);
  ok("disponibles tras AH = 2", hEsc1.data.cantidadDisponible === 2, `disp=${hEsc1.data.cantidadDisponible}`);

  const escDH = await request("/api/escaneos", {
    method: "POST",
    body: [{ operacion: "DH", destinoCodigo: codEmp, items: [{ codigo: codHer, cantidad: 1 }] }],
  });
  ok("escaneo DH (1 devuelta)", escDH.data[0].ok === true && escDH.data[0].registrosCreados === 1);

  const hEsc2 = await request(`/api/herramientas/${hEsc.data.id}`);
  ok("disponibles tras DH = 3", hEsc2.data.cantidadDisponible === 3, `disp=${hEsc2.data.cantidadDisponible}`);

  const escAC = await request("/api/escaneos", {
    method: "POST",
    body: [{ operacion: "AC", destinoCodigo: codProy, items: [{ codigo: codCons, cantidad: 3 }] }],
  });
  ok("escaneo AC", escAC.data[0].ok === true && escAC.data[0].registrosCreados === 1);

  const cEsc1 = await request(`/api/consumibles/${cEsc.data.id}`);
  ok("stock consumible tras AC = 5", cEsc1.data.stock === 5, `stock=${cEsc1.data.stock}`);

  const escLote = await request("/api/escaneos", {
    method: "POST",
    body: [
      { operacion: "AH", destinoCodigo: codEmp, items: [{ codigo: codHer, cantidad: 1 }] },
      { operacion: "AH", destinoCodigo: "E999999", items: [{ codigo: codHer, cantidad: 1 }] },
      { operacion: "AC", destinoCodigo: codProy, items: [{ codigo: codCons, cantidad: 1 }] },
    ],
  });
  ok("lote aplica bloque por bloque", escLote.data[0].ok === true && escLote.data[1].ok === false && escLote.data[2].ok === true);

  const escErr = await request("/api/escaneos", {
    method: "POST",
    body: [{ operacion: "AH", destinoCodigo: codEmp, items: [{ codigo: codCons, cantidad: 1 }] }],
  });
  ok("rechaza ítem de tipo equivocado (C# en AH)", escErr.data[0].ok === false);

  const escDest = await request("/api/escaneos", {
    method: "POST",
    body: [{ operacion: "AC", destinoCodigo: codEmp, items: [{ codigo: codCons, cantidad: 1 }] }],
  });
  ok("rechaza destino empleado en AC", escDest.data[0].ok === false);

  const pagCons = await request("/api/consumibles/paginado?pagina=0&tamano=30");
  ok("paginado consumibles (total>0, <=30)", pagCons.data.total > 0 && Array.isArray(pagCons.data.contenido) && pagCons.data.contenido.length <= 30);

  const pagHer = await request("/api/herramientas/paginado?pagina=0&tamano=2");
  ok("paginado herramientas (tamano 2)", pagHer.data.total > 0 && pagHer.data.contenido.length <= 2);

  const pagEmp = await request("/api/empleados/paginado?pagina=0&tamano=15");
  ok("paginado empleados", pagEmp.data.total > 0 && Array.isArray(pagEmp.data.contenido));

  const pagMax = await request("/api/materiales/paginado?pagina=0&tamano=9999");
  ok("tope de tamaño a 100", pagMax.data.tamano === 100 && pagMax.data.contenido.length <= 100);

  const pagFin = await request("/api/proyectos/paginado?estado=ACTIVO&pagina=0&tamano=30");
  ok("paginado proyectos ?estado=ACTIVO", pagFin.data.contenido.every((p) => p.estado === "ACTIVO"));

  const lote = await request("/api/minutas/lote", {
    method: "POST",
    body: [
      { fecha: "2026-08-12", hora: "08:00", empleado: { id: eEsc.data.id }, proyecto: { id: pEsc.data.id } },
      { fecha: "2026-08-12", hora: "08:05", empleado: { id: empId }, proyecto: { id: pEsc.data.id } },
    ],
  });
  ok("minuta del día en lote (2 creadas)", lote.status === 200 && lote.data.creadas === 2, JSON.stringify(lote.data));

  const recientes = await request("/api/minutas/recientes?pagina=0&tamano=100");
  const fechas = recientes.data.contenido.map((m) => `${m.fecha} ${m.hora}`);
  const ordenado = fechas.every((f, i) => i === 0 || fechas[i - 1] >= f);
  ok("endpoint /api/minutas/recientes ordenado desc", recientes.status === 200 && ordenado, JSON.stringify(fechas));

  const filtradas = await request("/api/minutas/filtradas?fecha=2026-08-12&orden=asc&pagina=0&tamano=100");
  ok(
    "minutas/filtradas por fecha y orden asc",
    filtradas.data.contenido.length > 0 &&
      filtradas.data.contenido.every((m) => m.fecha === "2026-08-12") &&
      filtradas.data.contenido
        .map((m) => `${m.fecha} ${m.hora}`)
        .every((f, i, arr) => i === 0 || arr[i - 1] <= f)
  );

  const filtEmp = await request(`/api/minutas/filtradas?empleadoId=${eEsc.data.id}&pagina=0&tamano=100`);
  ok(
    "minutas/filtradas por empleado",
    filtEmp.data.contenido.length > 0 && filtEmp.data.contenido.every((m) => m.empleado?.id === eEsc.data.id)
  );

  const subida = await request("/api/archivos", {
    method: "POST",
    blob: await crearImagenPng(),
  });
  ok("POST archivo (multipart)", subida.status === 200 && subida.data.url?.startsWith("/archivos/"), JSON.stringify(subida.data));

  const archivo = await fetch(`${BASE}${subida.data.url}`);
  ok("GET archivo servido", archivo.status === 200 && (archivo.headers.get("content-type") || "").includes("image/png"));

  await request(`/api/minutas/${minuta.data.id}`, { method: "DELETE" });
  const minutaEliminada = await request(`/api/minutas/${minuta.data.id}`);
  ok("DELETE minuta", minutaEliminada.status === 404);

  const empTmp = await request("/api/empleados", { method: "POST", body: { nombre: "Temporal " + runId } });
  const empTmpEliminado = await request(`/api/empleados/${empTmp.data.id}`, { method: "DELETE" });
  ok("DELETE empleado sin referencias", empTmpEliminado.status === 204);

  await request(`/api/empleados/${empId}`, { method: "DELETE" });
  const empConRefs = await request("/api/empleados", { method: "POST", body: { nombre: "Bloqueado " + runId } });
  await request("/api/contratos", {
    method: "POST",
    body: { empleado: { id: empConRefs.data.id }, fechaInicio: "2026-01-01" },
  });
  await request("/api/minutas", {
    method: "POST",
    body: { proyecto: { id: proy.data.id }, hora: "08:00", fecha: "2026-08-12", empleado: { id: empConRefs.data.id } },
  });
  const borradoProtegido = await request(`/api/empleados/${empConRefs.data.id}`, { method: "DELETE" });
  ok("DELETE empleado con referencias protegido (409)", borradoProtegido.status === 409, `status=${borradoProtegido.status}`);

  // ===== Proveedores =====
  const prov = await request("/api/proveedores", {
    method: "POST",
    body: {
      nombre: "Ferretería Central " + runId,
      telefono: "601 000 0000",
      correo: "ventas@ferreteria.com",
      direccion: "Calle 10 # 5-20",
    },
  });
  ok("POST proveedor", prov.status === 201 && prov.data.id > 0 && prov.data.nombre.includes("Ferretería"));
  const provId = prov.data.id;

  const provDup = await request("/api/proveedores", {
    method: "POST",
    body: { nombre: "Ferretería Central " + runId },
  });
  ok("rechaza proveedor duplicado (400)", provDup.status === 400, `status=${provDup.status}`);

  const provList = await request("/api/proveedores");
  ok("GET proveedores", provList.status === 200 && provList.data.some((p) => p.id === provId));

  const provPag = await request("/api/proveedores/paginado?pagina=0&tamano=30");
  ok("paginado proveedores", provPag.data.total > 0 && Array.isArray(provPag.data.contenido));

  const provPut = await request(`/api/proveedores/${provId}`, {
    method: "PUT",
    body: { ...prov.data, telefono: "601 111 1111" },
  });
  ok("PUT proveedor", provPut.status === 200 && provPut.data.telefono === "601 111 1111");

  // ===== Costo promedio ponderado, gastos y detalle de proyecto =====
  const mProm = await request("/api/materiales", { method: "POST", body: { nombre: "Material Promedio " + runId, unidad: "bulto" } });
  const mPromId = mProm.data.id;
  await request("/api/compras", { method: "POST", body: { fecha: "2026-07-01", lineas: [{ tipo: "MATERIAL", productoId: mPromId, cantidad: 10, costoUnitario: 5000 }] } });
  await request("/api/compras", { method: "POST", body: { fecha: "2026-07-02", lineas: [{ tipo: "MATERIAL", productoId: mPromId, cantidad: 5, costoUnitario: 6500 }] } });
  const mPromGet = await request(`/api/materiales/${mPromId}`);
  ok("costoPromedio tras 10 a 5000 y 5 a 6500 = 5500", mPromGet.status === 200 && mPromGet.data.costoPromedio === 5500,
    `costoPromedio=${mPromGet.data?.costoPromedio}`);
  const mPromLista = await request("/api/materiales");
  ok("GET materiales incluye costoPromedio", mPromLista.data.some((m) => m.id === mPromId && m.costoPromedio === 5500));

  const proyDet = await request("/api/proyectos", { method: "POST", body: { nombre: "Proy Detalle " + runId } });
  const proyDetId = proyDet.data.id;
  const asigProm = await request("/api/asignaciones-materiales", {
    method: "POST", body: { material: { id: mPromId }, proyecto: { id: proyDetId }, cantidad: 2, fecha: "2026-07-03" },
  });
  ok("asignación de material para detalle", asigProm.status === 201 || asigProm.status === 200, `status=${asigProm.status}`);
  const cats = await request("/api/categorias-gasto");
  ok("GET categorias-gasto", cats.status === 200 && cats.data.some((c) => c.nombre === "Acarreo"));
  const catAcarreo = cats.data.find((c) => c.nombre === "Acarreo");
  const catDup = await request("/api/categorias-gasto", { method: "POST", body: { nombre: "acarreo" } });
  ok("categoría duplicada (409)", catDup.status === 409, `status=${catDup.status}`);
  const gasto = await request("/api/gastos-proyecto", {
    method: "POST", body: { proyectoId: proyDetId, fecha: "2026-07-04", categoriaId: catAcarreo.id, descripcion: "Acarreo", proveedorId: provId, monto: 150000.5 },
  });
  ok("POST gasto de proyecto", gasto.status === 201 && gasto.data.monto === 150000.5, `status=${gasto.status}`);
  const gastoCero = await request("/api/gastos-proyecto", {
    method: "POST", body: { proyectoId: proyDetId, fecha: "2026-07-04", categoriaId: catAcarreo.id, monto: 0 },
  });
  ok("gasto con monto 0 (400)", gastoCero.status === 400, `status=${gastoCero.status}`);
  const gastosProy = await request(`/api/proyectos/${proyDetId}/gastos`);
  ok("GET gastos del proyecto", gastosProy.status === 200 && gastosProy.data.length === 1);
  const det = await request(`/api/proyectos/${proyDetId}/detalle`);
  ok("GET detalle de proyecto", det.status === 200 && det.data.materiales.length === 1 && det.data.otrosGastos.length === 1,
    `status=${det.status}`);
  ok("detalle: precio snapshot 5500 y totales",
    det.data.materiales[0]?.precioUnitario === 5500 && det.data.materiales[0]?.precioEstimado === false &&
    det.data.totales.materiales === 11000 && det.data.totales.otrosGastos === 150000.5 &&
    det.data.totales.total === det.data.totales.materiales + det.data.totales.manoDeObra + det.data.totales.otrosGastos,
    JSON.stringify(det.data?.totales));
  const det404 = await request("/api/proyectos/999999999/detalle");
  ok("detalle de proyecto inexistente (404)", det404.status === 404, `status=${det404.status}`);
  const delGasto = await request(`/api/gastos-proyecto/${gasto.data.id}`, { method: "DELETE" });
  const detSinGasto = await request(`/api/proyectos/${proyDetId}/detalle`);
  ok("anular gasto (204) lo saca del detalle", delGasto.status === 204 && detSinGasto.data.otrosGastos.length === 0);

  // ===== C6: la compra es la factura (precios, total, pagos y saldo por documento) =====
  const mCompra = await request("/api/materiales", {
    method: "POST",
    body: { nombre: "Cemento Compra " + runId, marca: "Argos", unidad: "bulto" },
  });
  ok("POST material para compras (con marca)", mCompra.status === 201 && mCompra.data.marca === "Argos" && mCompra.data.stock === 0);
  const mCompraId = mCompra.data.id;
  ok("material sin costo inicial", mCompra.data.ultimoCosto == null);

  const compra = await request("/api/compras", {
    method: "POST",
    body: {
      fecha: "2026-08-12",
      numeroFactura: "F-100",
      observacion: "Compra de prueba",
      proveedorId: provId,
      lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 10, costoUnitario: 5000.25 }],
    },
  });
  ok(
    "POST compra con precios",
    compra.status === 201 &&
      compra.data.id > 0 &&
      compra.data.numeroFactura === "F-100" &&
      compra.data.total === 50002.5 &&
      compra.data.lineas.length === 1 &&
      compra.data.lineas[0].costoUnitario === 5000.25 &&
      compra.data.lineas[0].subtotal === 50002.5 &&
      compra.data.lineas[0].producto?.id === mCompraId &&
      compra.data.proveedor?.id === provId,
    `status=${compra.status} det=${JSON.stringify(compra.data)}`
  );
  ok("compra nueva PENDIENTE con saldo = total",
    compra.data.estadoPago === "PENDIENTE" && compra.data.saldo === 50002.5 && compra.data.pagado === 0 && compra.data.pagos.length === 0,
    `e=${compra.data.estadoPago} s=${compra.data.saldo}`);
  const compraId = compra.data.id;

  const mCompra1 = await request(`/api/materiales/${mCompraId}`);
  ok("stock material tras compra = 10", mCompra1.data.stock === 10, `stock=${mCompra1.data.stock}`);
  ok("ultimoCosto = precio de la compra (5000.25)", mCompra1.data.ultimoCosto === 5000.25, `costo=${mCompra1.data.ultimoCosto}`);

  const comprasList = await request("/api/compras");
  ok("GET compras", comprasList.status === 200 && comprasList.data.some((c) => c.id === compraId));
  const compraGet = await request(`/api/compras/${compraId}`);
  ok("GET compra por id", compraGet.status === 200 && compraGet.data.total === 50002.5 && Array.isArray(compraGet.data.notasMigracion));

  const compraTresDecimales = await request("/api/compras", {
    method: "POST",
    body: { fecha: "2026-08-12", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 1, costoUnitario: 1.005 }] },
  });
  ok("rechaza costo con 3 decimales (400)",
    compraTresDecimales.status === 400 && compraTresDecimales.data?.mensaje === "El monto admite máximo 2 decimales",
    `status=${compraTresDecimales.status} msg=${compraTresDecimales.data?.mensaje}`);

  const compraPrecioMixto = await request("/api/compras", {
    method: "POST",
    body: {
      fecha: "2026-08-12",
      lineas: [
        { tipo: "MATERIAL", productoId: mCompraId, cantidad: 1, costoUnitario: 10 },
        { tipo: "ROPA", descripcion: "Guantes", cantidad: 1 },
      ],
    },
  });
  ok("rechaza precios incompletos (400)", compraPrecioMixto.status === 400, `status=${compraPrecioMixto.status}`);

  // ===== Segunda compra: el último costo es el de la compra más reciente =====
  const compraB = await request("/api/compras", {
    method: "POST",
    body: { fecha: "2026-08-13", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 5, costoUnitario: 4000 }] },
  });
  ok("POST segunda compra", compraB.status === 201 && compraB.data.total === 20000, `status=${compraB.status}`);
  const compraBId = compraB.data.id;
  const mCompra2 = await request(`/api/materiales/${mCompraId}`);
  ok("stock tras segunda compra = 15", mCompra2.data.stock === 15, `stock=${mCompra2.data.stock}`);
  ok("ultimoCosto = 4000 (más reciente)", mCompra2.data.ultimoCosto === 4000, `costo=${mCompra2.data.ultimoCosto}`);

  // ===== Compra sin precio (falta factura): sube stock, no admite pagos =====
  const compraC = await request("/api/compras", {
    method: "POST",
    body: { fecha: "2026-08-14", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 2 }] },
  });
  ok("POST compra sin precio", compraC.status === 201 && compraC.data.estadoPago === "SIN_PRECIO" && compraC.data.total == null,
    `status=${compraC.status} e=${compraC.data?.estadoPago}`);
  const compraCId = compraC.data.id;
  const mCompra3 = await request(`/api/materiales/${mCompraId}`);
  ok("stock tras compra sin precio = 17", mCompra3.data.stock === 17, `stock=${mCompra3.data.stock}`);
  ok("costo intacto sin precio (4000)", mCompra3.data.ultimoCosto === 4000, `costo=${mCompra3.data.ultimoCosto}`);
  const pagoSinPrecio = await request(`/api/compras/${compraCId}/pagos`, { method: "POST", body: { fecha: "2026-08-14", monto: 100 } });
  ok("rechaza pago de compra sin precio (400)", pagoSinPrecio.status === 400, `status=${pagoSinPrecio.status}`);

  const compraCPrecio = await request(`/api/compras/${compraCId}`, {
    method: "PUT",
    body: { ...compraC.data, numeroFactura: "F-102", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 2, costoUnitario: 6000 }] },
  });
  ok("PUT completa precios de compra sin precio",
    compraCPrecio.status === 200 && compraCPrecio.data.estadoPago === "PENDIENTE" && compraCPrecio.data.total === 12000,
    `status=${compraCPrecio.status} det=${JSON.stringify(compraCPrecio.data)}`);
  const mCompra4 = await request(`/api/materiales/${mCompraId}`);
  ok("stock igual tras poner precios (17)", mCompra4.data.stock === 17, `stock=${mCompra4.data.stock}`);
  ok("ultimoCosto recalculado = 6000", mCompra4.data.ultimoCosto === 6000, `costo=${mCompra4.data.ultimoCosto}`);

  // ===== Editar compra re-aplica stock y costo =====
  const compraCEdit = await request(`/api/compras/${compraCId}`, {
    method: "PUT",
    body: { fecha: "2026-08-14", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 3, costoUnitario: 7000 }] },
  });
  ok("PUT compra re-aplica", compraCEdit.status === 200 && compraCEdit.data.total === 21000, `status=${compraCEdit.status}`);
  const mCompra5 = await request(`/api/materiales/${mCompraId}`);
  ok("stock tras editar compra (revierte 2, suma 3) = 18", mCompra5.data.stock === 18, `stock=${mCompra5.data.stock}`);
  ok("ultimoCosto tras editar = 7000", mCompra5.data.ultimoCosto === 7000, `costo=${mCompra5.data.ultimoCosto}`);
  const movCompraC = await request(`/api/materiales/${mCompraId}/movimientos`);
  ok("movimientos de compra etiquetados", movCompraC.data.filter((m) => m.observacion === "Compra #" + compraCId).length === 1);

  // ===== Anular compras revierte stock y recalcula costo =====
  const delCompraC = await request(`/api/compras/${compraCId}`, { method: "DELETE" });
  ok("DELETE compra (204)", delCompraC.status === 204, `status=${delCompraC.status}`);
  const mCompra6 = await request(`/api/materiales/${mCompraId}`);
  ok("stock tras anular compra = 15", mCompra6.data.stock === 15, `stock=${mCompra6.data.stock}`);
  ok("ultimoCosto tras anular = 4000", mCompra6.data.ultimoCosto === 4000, `costo=${mCompra6.data.ultimoCosto}`);
  const movCompraC2 = await request(`/api/materiales/${mCompraId}/movimientos`);
  ok("movimientos de compra anulados", movCompraC2.data.filter((m) => m.observacion === "Compra #" + compraCId).length === 0);
  const compraCGet = await request(`/api/compras/${compraCId}`);
  ok("compra anulada ya no se encuentra (404)", compraCGet.status === 404, `status=${compraCGet.status}`);

  const delCompraB = await request(`/api/compras/${compraBId}`, { method: "DELETE" });
  ok("DELETE segunda compra (204)", delCompraB.status === 204, `status=${delCompraB.status}`);
  const mCompra7 = await request(`/api/materiales/${mCompraId}`);
  ok("stock tras anular segunda compra = 10", mCompra7.data.stock === 10, `stock=${mCompra7.data.stock}`);
  ok("ultimoCosto vuelve a 5000.25", mCompra7.data.ultimoCosto === 5000.25, `costo=${mCompra7.data.ultimoCosto}`);

  // ===== Ropa (solo registro, sin stock) =====
  const compraRopa = await request("/api/compras", {
    method: "POST",
    body: { fecha: "2026-08-15", lineas: [{ tipo: "ROPA", descripcion: "Overol azul", cantidad: 4 }] },
  });
  ok("POST compra de ropa", compraRopa.status === 201 && compraRopa.data.lineas[0].descripcion === "Overol azul");
  const mCompra10 = await request(`/api/materiales/${mCompraId}`);
  ok("ropa no toca stock (10)", mCompra10.data.stock === 10, `stock=${mCompra10.data.stock}`);

  // ===== Movimientos de EPP =====
  const eppMov = await request("/api/epp", { method: "POST", body: { nombre: "Arnés " + runId, marca: "3M", stock: 5 } });
  ok("POST epp con marca", eppMov.status === 201 && eppMov.data.marca === "3M");
  const eppMovId = eppMov.data.id;

  const eppIng = await request(`/api/epp/${eppMovId}/movimientos`, {
    method: "POST",
    body: { tipo: "INGRESO", cantidad: 3, fecha: "2026-08-12", observacion: "Reabastecimiento" },
  });
  ok("POST movimiento ingreso epp", eppIng.status === 201 && eppIng.data.cantidad === 3);
  const eppMov1 = await request(`/api/epp/${eppMovId}`);
  ok("stock epp tras ingreso = 8", eppMov1.data.stock === 8, `stock=${eppMov1.data.stock}`);

  const eppMovList = await request(`/api/epp/${eppMovId}/movimientos`);
  ok("GET movimientos epp", eppMovList.status === 200 && eppMovList.data.length === 1);

  const eppTodosMov = await request("/api/movimientos-epp");
  ok("GET /api/movimientos-epp", eppTodosMov.status === 200 && Array.isArray(eppTodosMov.data));

  const eppPutMov = await request(`/api/movimientos-epp/${eppIng.data.id}`, {
    method: "PUT",
    body: { tipo: "EGRESO", cantidad: 2, fecha: "2026-08-12", observacion: "Uso" },
  });
  ok("PUT movimiento epp (ingreso->egreso)", eppPutMov.status === 200);
  const eppMov2 = await request(`/api/epp/${eppMovId}`);
  ok("stock epp tras cambio = 3", eppMov2.data.stock === 3, `stock=${eppMov2.data.stock}`);

  const eppDelMov = await request(`/api/movimientos-epp/${eppIng.data.id}`, { method: "DELETE" });
  ok("DELETE movimiento epp (204)", eppDelMov.status === 204, `status=${eppDelMov.status}`);
  const eppMov3 = await request(`/api/epp/${eppMovId}`);
  ok("stock epp restaurado = 5", eppMov3.data.stock === 5, `stock=${eppMov3.data.stock}`);

  // ===== Compra de EPP sube stock =====
  const compraEpp = await request("/api/compras", {
    method: "POST",
    body: { fecha: "2026-08-15", lineas: [{ tipo: "EPP", productoId: eppMovId, cantidad: 4 }] },
  });
  ok("POST compra de EPP", compraEpp.status === 201);
  const eppMov4 = await request(`/api/epp/${eppMovId}`);
  ok("stock epp tras compra = 9", eppMov4.data.stock === 9, `stock=${eppMov4.data.stock}`);

  const delEppConMov = await request(`/api/epp/${eppMovId}`, { method: "DELETE" });
  ok("no elimina epp con movimientos/compra (409)", delEppConMov.status === 409, `status=${delEppConMov.status}`);

  await request(`/api/compras/${compraEpp.data.id}`, { method: "DELETE" });
  const eppMov5 = await request(`/api/epp/${eppMovId}`);
  ok("stock epp tras eliminar compra = 5", eppMov5.data.stock === 5, `stock=${eppMov5.data.stock}`);

  // ===== Protecciones 409 =====
  const delProvConRefs = await request(`/api/proveedores/${provId}`, { method: "DELETE" });
  ok("no elimina proveedor con compras (409)", delProvConRefs.status === 409, `status=${delProvConRefs.status}`);

  const delMatConRefs = await request(`/api/materiales/${mCompraId}`, { method: "DELETE" });
  ok("no elimina material con compras/facturas (409)", delMatConRefs.status === 409, `status=${delMatConRefs.status}`);

  // ===== Pagos por documento, saldo y cuentas por pagar =====
  const pago1 = await request(`/api/compras/${compraId}/pagos`, {
    method: "POST",
    body: { fecha: "2026-08-15", monto: 20000, observacion: "abono" },
  });
  ok("POST pago parcial", pago1.status === 201 && pago1.data.monto === 20000 && pago1.data.compraId === compraId, `status=${pago1.status}`);
  const compraParcial = await request(`/api/compras/${compraId}`);
  ok("estado PARCIAL saldo 30002.5",
    compraParcial.data.estadoPago === "PARCIAL" && compraParcial.data.saldo === 30002.5 && compraParcial.data.pagado === 20000,
    `e=${compraParcial.data.estadoPago} s=${compraParcial.data.saldo}`);
  const pagoExceso = await request(`/api/compras/${compraId}/pagos`, { method: "POST", body: { fecha: "2026-08-15", monto: 999999 } });
  ok("rechaza pago que excede saldo (400)",
    pagoExceso.status === 400 && pagoExceso.data?.mensaje === "El pago excede el saldo pendiente", `status=${pagoExceso.status}`);
  const pagoCero = await request(`/api/compras/${compraId}/pagos`, { method: "POST", body: { fecha: "2026-08-15", monto: 0 } });
  ok("rechaza pago en cero (400)", pagoCero.status === 400, `status=${pagoCero.status}`);

  const delCompraConPagos = await request(`/api/compras/${compraId}`, { method: "DELETE" });
  ok("rechaza anular compra con pagos (409)",
    delCompraConPagos.status === 409 && delCompraConPagos.data?.mensaje === "Anule primero los pagos de la compra",
    `status=${delCompraConPagos.status}`);
  const putTotalMenor = await request(`/api/compras/${compraId}`, {
    method: "PUT",
    body: { fecha: "2026-08-12", lineas: [{ tipo: "MATERIAL", productoId: mCompraId, cantidad: 10, costoUnitario: 1 }] },
  });
  ok("rechaza total menor que lo pagado (409)",
    putTotalMenor.status === 409 && putTotalMenor.data?.mensaje === "El total no puede ser menor que lo pagado",
    `status=${putTotalMenor.status}`);

  const cxpAntes = await request(`/api/compras/paginado?conSaldo=true&proveedorId=${provId}&tamano=100`);
  ok("cuentas por pagar incluye compra con saldo", cxpAntes.status === 200 && cxpAntes.data.contenido.some((c) => c.id === compraId),
    `status=${cxpAntes.status}`);
  const pago2 = await request(`/api/compras/${compraId}/pagos`, { method: "POST", body: { fecha: "2026-08-16", monto: 30002.5 } });
  ok("POST pago del saldo", pago2.status === 201, `status=${pago2.status}`);
  const compraPagada = await request(`/api/compras/${compraId}`);
  ok("compra PAGADA", compraPagada.data.estadoPago === "PAGADA" && compraPagada.data.saldo === 0 && compraPagada.data.pagos.length === 2,
    `e=${compraPagada.data.estadoPago} s=${compraPagada.data.saldo}`);
  const cxpDespues = await request(`/api/compras/paginado?conSaldo=true&proveedorId=${provId}&tamano=100`);
  ok("cuentas por pagar excluye compra pagada", cxpDespues.status === 200 && !cxpDespues.data.contenido.some((c) => c.id === compraId));
  const pagadas = await request(`/api/compras/paginado?estadoPago=PAGADA&proveedorId=${provId}&tamano=100`);
  ok("filtro estadoPago=PAGADA", pagadas.status === 200 && pagadas.data.contenido.some((c) => c.id === compraId));

  const delPago2 = await request(`/api/pagos-compra/${pago2.data.id}`, { method: "DELETE" });
  ok("DELETE pago (anula, 204)", delPago2.status === 204, `status=${delPago2.status}`);
  const delPago1 = await request(`/api/pagos-compra/${pago1.data.id}`, { method: "DELETE" });
  ok("DELETE primer pago (204)", delPago1.status === 204, `status=${delPago1.status}`);
  const compraSinPagos = await request(`/api/compras/${compraId}`);
  ok("pagos anulados no cuentan", compraSinPagos.data.estadoPago === "PENDIENTE" && compraSinPagos.data.pagos.length === 0,
    `e=${compraSinPagos.data.estadoPago}`);

  const delCompraA = await request(`/api/compras/${compraId}`, { method: "DELETE" });
  ok("DELETE compra sin pagos (204)", delCompraA.status === 204, `status=${delCompraA.status}`);
  const mCompra11 = await request(`/api/materiales/${mCompraId}`);
  ok("stock revertido tras anular compra = 0", mCompra11.data.stock === 0, `stock=${mCompra11.data.stock}`);
  ok("ultimoCosto sin compras vigentes = null", mCompra11.data.ultimoCosto == null, `costo=${mCompra11.data.ultimoCosto}`);
  const facturasRuta = await request("/api/facturas");
  ok("/api/facturas ya no existe (404)", facturasRuta.status === 404, `status=${facturasRuta.status}`);

  const delEpp = await request(`/api/epp/${eppMovId}`, { method: "DELETE" });
  ok("DELETE epp sin movimientos (204)", delEpp.status === 204, `status=${delEpp.status}`);

  // ===== F1.1 Stock mínimo y alertas =====
  const matMin = await request("/api/materiales", {
    method: "POST",
    body: {
      nombre: `MatMin-${Date.now()}`,
      marca: "X",
      unidad: "u",
      stock: 0,
      stockMinimo: 5,
    },
  });
  ok("POST material con stockMinimo", matMin.status === 201, `status=${matMin.status}`);
  const matMinId = matMin.data.id;
  await request(`/api/materiales/${matMinId}/movimientos`, {
    method: "POST",
    body: { tipo: "INGRESO", cantidad: 3, fecha: "2026-08-15", observacion: "carga" },
  });
  const alertas = await request("/api/alertas/reposicion");
  ok("GET alertas/reposicion", alertas.status === 200, `status=${alertas.status}`);
  ok(
    "alerta incluye material bajo mínimo",
    Array.isArray(alertas.data) && alertas.data.some((a) => a.productoId === matMinId && a.tipo === "MATERIAL"),
    `alertas=${JSON.stringify(alertas.data?.slice?.(0, 3))}`
  );

  // ===== F1.2 Ajustes =====
  const ajuste = await request("/api/ajustes", {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      motivo: "CONTEO",
      observacion: "ajuste test",
      lineas: [
        {
          tipoMovimiento: "INGRESO",
          tipoProducto: "MATERIAL",
          productoId: matMinId,
          descripcion: "ajuste+",
          cantidad: 10,
        },
      ],
    },
  });
  ok("POST ajuste", ajuste.status === 201, `status=${ajuste.status}`);
  const matTrasAjuste = await request(`/api/materiales/${matMinId}`);
  ok("stock tras ajuste ingreso = 13", matTrasAjuste.data.stock === 13, `stock=${matTrasAjuste.data.stock}`);
  const ajusteObjetivo = await request("/api/ajustes", {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      motivo: "CONTEO",
      observacion: "ajuste objetivo",
      lineas: [{ tipoProducto: "MATERIAL", productoId: matMinId, cantidadDisponible: 8 }],
    },
  });
  ok("POST ajuste por cantidad disponible", ajusteObjetivo.status === 201, `status=${ajusteObjetivo.status}`);
  const matTrasObjetivo = await request(`/api/materiales/${matMinId}`);
  ok("stock queda en cantidad disponible objetivo = 8", matTrasObjetivo.data.stock === 8, `stock=${matTrasObjetivo.data.stock}`);
  const delAjusteObjetivo = await request(`/api/ajustes/${ajusteObjetivo.data.id}`, { method: "DELETE" });
  ok("DELETE ajuste objetivo (204)", delAjusteObjetivo.status === 204, `status=${delAjusteObjetivo.status}`);
  const delAjuste = await request(`/api/ajustes/${ajuste.data.id}`, { method: "DELETE" });
  ok("DELETE ajuste (204)", delAjuste.status === 204, `status=${delAjuste.status}`);
  const matTrasDelAj = await request(`/api/materiales/${matMinId}`);
  ok("stock revertido tras eliminar ajuste = 3", matTrasDelAj.data.stock === 3, `stock=${matTrasDelAj.data.stock}`);

  // ===== F1.3 Devoluciones (parcial, sin tocar costo) =====
  const provDev = await request("/api/proveedores", {
    method: "POST",
    body: { nombre: `ProvDev-${Date.now()}` },
  });
  const matDev = await request("/api/materiales", {
    method: "POST",
    body: { nombre: `MatDev-${Date.now()}`, marca: "D", unidad: "u", stock: 0 },
  });
  const matDevId = matDev.data.id;
  const compraDev = await request("/api/compras", {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      proveedor: { id: provDev.data.id },
      lineas: [{ tipo: "MATERIAL", productoId: matDevId, descripcion: "x", cantidad: 20, costoUnitario: 1000 }],
    },
  });
  ok("POST compra para devolución", compraDev.status === 201, `status=${compraDev.status}`);
  const compraDevId = compraDev.data.id;
  const matAntesDev = await request(`/api/materiales/${matDevId}`);
  ok("ultimoCosto antes devolución = 1000", matAntesDev.data.ultimoCosto === 1000, `c=${matAntesDev.data.ultimoCosto}`);
  ok("stock antes devolución = 20", matAntesDev.data.stock === 20, `s=${matAntesDev.data.stock}`);
  const dev = await request(`/api/compras/${compraDevId}/devoluciones`, {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      observacion: "parcial",
      lineas: [{ tipo: "MATERIAL", productoId: matDevId, descripcion: "x", cantidad: 7 }],
    },
  });
  ok("POST devolución parcial", dev.status === 201, `status=${dev.status}`);
  const matTrasDev = await request(`/api/materiales/${matDevId}`);
  ok("stock tras devolución = 13", matTrasDev.data.stock === 13, `s=${matTrasDev.data.stock}`);
  ok("ultimoCosto intacto tras devolución = 1000", matTrasDev.data.ultimoCosto === 1000, `c=${matTrasDev.data.ultimoCosto}`);
  const putCompraConDev = await request(`/api/compras/${compraDevId}`, {
    method: "PUT",
    body: { ...compraDev.data, lineas: [{ tipo: "MATERIAL", productoId: matDevId, descripcion: "x", cantidad: 15, costoUnitario: 1000 }] },
  });
  ok("rechaza cambiar cantidades de compra con devoluciones (409)", putCompraConDev.status === 409, `status=${putCompraConDev.status}`);
  const delCompraConDev = await request(`/api/compras/${compraDevId}`, { method: "DELETE" });
  ok("rechaza eliminar compra con devoluciones (409)", delCompraConDev.status === 409, `status=${delCompraConDev.status}`);
  const delDev = await request(`/api/devoluciones/${dev.data.id}`, { method: "DELETE" });
  ok("DELETE devolución (204)", delDev.status === 204, `status=${delDev.status}`);
  const matTrasDelDev = await request(`/api/materiales/${matDevId}`);
  ok("stock restaurado tras eliminar devolución = 20", matTrasDelDev.data.stock === 20, `s=${matTrasDelDev.data.stock}`);

  // ===== F1.4 Vencimientos EPP =====
  const hoy = new Date();
  const en10 = new Date(hoy.getTime() + 10 * 86400000).toISOString().slice(0, 10);
  const eppVenc = await request("/api/epp", {
    method: "POST",
    body: {
      nombre: `EppVenc-${Date.now()}`,
      marca: "V",
      stock: 2,
      fechaVencimiento: en10,
    },
  });
  ok("POST epp con vencimiento", eppVenc.status === 201, `status=${eppVenc.status}`);
  const venc = await request("/api/alertas/epp-vencimiento?dias=30");
  ok("GET alertas/epp-vencimiento", venc.status === 200, `status=${venc.status}`);
  ok(
    "alerta vencimiento incluye epp",
    Array.isArray(venc.data) && venc.data.some((a) => a.id === eppVenc.data.id && a.tipo === "EPP"),
    `venc=${JSON.stringify(venc.data?.slice?.(0, 3))}`
  );

  // ===== F2 Pagos + órdenes =====
  const compraPago = await request("/api/compras", {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      numeroFactura: "PAGO-1",
      lineas: [{ tipo: "MATERIAL", productoId: matDevId, descripcion: "x", cantidad: 1, costoUnitario: 50000 }],
    },
  });
  ok("POST compra para pagos", compraPago.status === 201, `status=${compraPago.status}`);
  const compraPagoId = compraPago.data.id;
  const pendientes = await request(`/api/compras/paginado?estadoPago=PENDIENTE&numeroFactura=PAGO-1&tamano=100`);
  ok("compra saldo inicial = total (PENDIENTE)", pendientes.data.contenido.some((c) => c.id === compraPagoId && c.saldo === 50000),
    `status=${pendientes.status}`);
  await request(`/api/compras/${compraPagoId}/pagos`, { method: "POST", body: { fecha: "2026-08-15", monto: 20000, observacion: "abono" } });
  const parciales = await request(`/api/compras/paginado?estadoPago=PARCIAL&numeroFactura=PAGO-1&tamano=100`);
  ok("filtro estadoPago=PARCIAL", parciales.data.contenido.some((c) => c.id === compraPagoId && c.saldo === 30000));
  await request(`/api/compras/${compraPagoId}/pagos`, { method: "POST", body: { fecha: "2026-08-15", monto: 30000 } });
  const compraPagoFin = await request(`/api/compras/${compraPagoId}`);
  ok("compra PAGADA", compraPagoFin.data.estadoPago === "PAGADA" && compraPagoFin.data.saldo === 0,
    `e=${compraPagoFin.data.estadoPago} s=${compraPagoFin.data.saldo}`);

  const orden = await request("/api/ordenes-compra", {
    method: "POST",
    body: {
      fecha: "2026-08-15",
      observacion: "orden test",
      lineas: [{ tipo: "MATERIAL", productoId: matDevId, descripcion: "mat", cantidad: 2, costoUnitario: 1500 }],
    },
  });
  ok("POST orden compra", orden.status === 201 && orden.data.total === 3000, `status=${orden.status} total=${orden.data?.total}`);
  const delOrden = await request(`/api/ordenes-compra/${orden.data.id}`, { method: "DELETE" });
  ok("DELETE orden (204)", delOrden.status === 204, `status=${delOrden.status}`);

  // ===== F3 Dashboard + PDF + equipamiento =====
  const dash = await request("/api/dashboard");
  ok("GET dashboard", dash.status === 200 && typeof dash.data.valorInventario === "number",
    `status=${dash.status}`);
  const pdfInv = await request("/api/reportes/inventario.pdf", { bin: true });
  ok("PDF inventario", pdfInv.status === 200 && pdfInv.bytes > 100, `status=${pdfInv.status} bytes=${pdfInv.bytes}`);
  const equip = await request(`/api/empleados/${empId}/equipamiento`);
  ok("GET equipamiento empleado", equip.status === 200 && equip.data.empleado, `status=${equip.status}`);

  // ===== F4 Import + backup =====
  const imp = await request("/api/importar/proveedores", {
    method: "POST",
    raw: `nombre,telefono\nImpProv-${Date.now()},300`,
    headers: { "Content-Type": "text/plain" },
  });
  ok("import proveedores", imp.status === 200 && imp.data.creados >= 1,
    `status=${imp.status} creados=${imp.data?.creados}`);
  const backup = await request("/api/backup", { bin: true });
  ok("GET backup", backup.status === 200 && backup.bytes > 100, `status=${backup.status} bytes=${backup.bytes}`);

  // ===== F4b Listados paginados con filtros (rediseno-ui) =====
  const pagina = (r) => r.status === 200 && Array.isArray(r.data?.contenido) &&
    typeof r.data?.total === "number" && typeof r.data?.totalPaginas === "number";
  const compPagTodas = await request("/api/compras/paginado");
  ok("paginado compras", pagina(compPagTodas), `status=${compPagTodas.status} keys=${Object.keys(compPagTodas.data || {})}`);
  const compPagEstado = await request("/api/compras/paginado?estadoPago=PENDIENTE&orden=saldo&dir=desc");
  ok("paginado compras filtro estadoPago + orden saldo", pagina(compPagEstado), `status=${compPagEstado.status}`);
  const compPag = await request("/api/compras/paginado?facturada=true");
  ok("paginado compras filtro facturada", pagina(compPag), `status=${compPag.status}`);
  const ordPag = await request("/api/ordenes-compra/paginado");
  ok("paginado ordenes-compra", pagina(ordPag), `status=${ordPag.status}`);
  const tope = await request("/api/compras/paginado?tamano=9999");
  ok("paginado tope tamano a 100", tope.status === 200 && tope.data?.tamano <= 100,
    `status=${tope.status} tamano=${tope.data?.tamano}`);
  const bkZip = await request("/api/backup/exportar-uploads", { method: "POST", bin: true });
  ok("POST backup exportar-uploads", bkZip.status === 200 && bkZip.bytes > 20,
    `status=${bkZip.status} bytes=${bkZip.bytes}`);
  const fdZip = new FormData();
  fdZip.append("archivo", new Blob([bkZip.data], { type: "application/zip" }), "uploads.zip");
  const restUp = await request("/api/backup/restaurar-uploads", { method: "POST", blob: fdZip });
  ok("POST backup restaurar-uploads", restUp.status === 200 && typeof restUp.data?.mensaje === "string",
    `status=${restUp.status}`);

  // ===== Escaneo de lotes (escaneo-lotes) =====
  // Fixtures propios del bloque (por runId); el bloque legacy no se toca.
  // NOTA (anomalías backend detectadas al escribir este bloque):
  //  a) LoteEscaneoProcesador.buildRejected() NO adjunta las listas errores/pendientes al
  //     ResultadoLoteEscaneo (spec R-EL-4/R-EL-8 exige [{codigo,motivo,mensaje}]) -> las
  //     aserciones de motivo fallarán hasta que el backend serialice esas listas.
  //  b) Colisión de creación express: el backend responde 409 (ConflictoExcepcion); la spec
  //     S-EE-3 exige 400 -> la aserción pide 400.
  //  c) IncrementoStockEscaneo no tiene campo `tipo` (se infiere del prefijo del código);
  //     el spec lo envía y Jackson lo ignora -> se manda igual para respetar el contrato.
  const lotPost = (lotes) => request("/api/escaneos/lote", { method: "POST", body: lotes });

  const empLot = await request("/api/empleados", { method: "POST", body: { nombre: "LoteEmp " + runId } });
  const empLotId = empLot.data.id;
  const empLotCod = empLot.data.codigo;
  const contratoLot = await request("/api/contratos", {
    method: "POST",
    body: { empleado: { id: empLotId }, fechaInicio: "2026-01-01" },
  });
  ok("lote: empleado contratado (fixture)", contratoLot.status === 201 && contratoLot.data.estado === "ACTIVO");
  const herrLotA = await request("/api/herramientas", { method: "POST", body: { nombre: "LoteA " + runId, cantidadTotal: 5 } });
  const herrLotACod = herrLotA.data.codigo;
  const herrLotB = await request("/api/herramientas", { method: "POST", body: { nombre: "LoteB " + runId, cantidadTotal: 3 } });
  const herrLotBCod = herrLotB.data.codigo;
  const proyLot = await request("/api/proyectos", { method: "POST", body: { nombre: "LoteProy " + runId } });
  const proyLotCod = proyLot.data.codigo;
  const consLot = await request("/api/consumibles", { method: "POST", body: { nombre: "LoteCons " + runId, unidad: "u", stock: 10 } });
  const consLotCod = consLot.data.codigo;

  // 1) Lote ASIGNACION feliz (herramientas): E# contratado + 2 H#
  const lot1 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [
      { codigo: herrLotACod, cantidad: 2 },
      { codigo: herrLotBCod, cantidad: 1 },
    ]},
  ]);
  ok("lote 1: ASIGNACION herramientas ok", lot1.status === 200 && lot1.data[0]?.ok === true && lot1.data[0]?.registrosCreados === 2, JSON.stringify(lot1.data));
  ok("lote 1: sin errores ni pendientes", Array.isArray(lot1.data[0]?.errores) && lot1.data[0].errores.length === 0 && Array.isArray(lot1.data[0]?.pendientes) && lot1.data[0].pendientes.length === 0, JSON.stringify(lot1.data));
  const hA1 = await request(`/api/herramientas/${herrLotA.data.id}`);
  ok("lote 1: disponible H<A> = 3 (5-2)", hA1.data.cantidadDisponible === 3, `disp=${hA1.data.cantidadDisponible}`);
  const hB1 = await request(`/api/herramientas/${herrLotB.data.id}`);
  ok("lote 1: disponible H<B> = 2 (3-1)", hB1.data.cantidadDisponible === 2, `disp=${hB1.data.cantidadDisponible}`);
  const asigLot1 = await request("/api/asignaciones-herramientas");
  const filaLot1 = asigLot1.data.find((a) => a.empleado?.id === empLotId && a.herramienta?.codigo === herrLotACod);
  ok("lote 1: fila creada con cantidad 2", filaLot1 && filaLot1.cantidad === 2, JSON.stringify(filaLot1));

  // 2) Lote ASIGNACION consumibles: P# ACTIVO + C# -> stock decrece
  const lot2 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: proyLotCod, items: [{ codigo: consLotCod, cantidad: 4 }] },
  ]);
  ok("lote 2: ASIGNACION consumibles ok", lot2.status === 200 && lot2.data[0]?.ok === true && lot2.data[0]?.registrosCreados === 1, JSON.stringify(lot2.data));
  const cLot2 = await request(`/api/consumibles/${consLot.data.id}`);
  ok("lote 2: stock consumible = 6 (10-4)", Number(cLot2.data.stock) === 6, `stock=${cLot2.data.stock}`);
  const asigConsLot2 = await request("/api/asignaciones-consumibles");
  const filaCons2 = asigConsLot2.data.find((a) => a.proyecto?.id === proyLot.data.id && a.consumible?.id === consLot.data.id);
  ok("lote 2: AsignacionConsumible.cantidad = 4", filaCons2 && Number(filaCons2.cantidad) === 4, JSON.stringify(filaCons2));

  // 3) Rechazo tipo cruzado: E# con C# -> error por ítem, nada creado
  const stockCons3 = (await request(`/api/consumibles/${consLot.data.id}`)).data.stock;
  const lot3 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [{ codigo: consLotCod, cantidad: 1 }] },
  ]);
  ok("lote 3: rechaza C# en destino E# (TIPO_CRUZADO)", lot3.data[0]?.ok === false && lot3.data[0]?.registrosCreados === 0 && lot3.data[0]?.errores?.[0]?.motivo === "TIPO_CRUZADO", JSON.stringify(lot3.data));
  const stockCons3b = (await request(`/api/consumibles/${consLot.data.id}`)).data.stock;
  ok("lote 3: nada creado (stock intacto)", Number(stockCons3b) === Number(stockCons3), `stock=${stockCons3b}`);

  // 4) Rechazo contrato no activo: empleado sin contrato -> error, nada creado
  const empSinContrato = await request("/api/empleados", { method: "POST", body: { nombre: "LoteSinContrato " + runId } });
  const lot4 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empSinContrato.data.codigo, items: [{ codigo: herrLotACod, cantidad: 1 }] },
  ]);
  ok("lote 4: rechaza empleado sin contrato (CONTRATO_INACTIVO)", lot4.data[0]?.ok === false && lot4.data[0]?.registrosCreados === 0 && lot4.data[0]?.errores?.[0]?.motivo === "CONTRATO_INACTIVO", JSON.stringify(lot4.data));
  const hA4 = await request(`/api/herramientas/${herrLotA.data.id}`);
  ok("lote 4: nada creado (disponible intacto)", hA4.data.cantidadDisponible === 3, `disp=${hA4.data.cantidadDisponible}`);

  // 5) Rechazo sin stock/disponibilidad + increment express -> el lote revalidado pasa
  const lot5 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [{ codigo: herrLotBCod, cantidad: 3 }] },
  ]);
  ok("lote 5: rechaza herramientas sin disponibilidad (SIN_DISPONIBILIDAD)", lot5.data[0]?.ok === false && lot5.data[0]?.registrosCreados === 0 && lot5.data[0]?.errores?.[0]?.motivo === "SIN_DISPONIBILIDAD", JSON.stringify(lot5.data));
  const lot5c = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: proyLotCod, items: [{ codigo: consLotCod, cantidad: 999 }] },
  ]);
  ok("lote 5: rechaza consumible sin stock (STOCK_INSUFICIENTE)", lot5c.data[0]?.ok === false && lot5c.data[0]?.registrosCreados === 0 && lot5c.data[0]?.errores?.[0]?.motivo === "STOCK_INSUFICIENTE", JSON.stringify(lot5c.data));
  const incH = await request("/api/escaneos/incrementar-stock", {
    method: "POST",
    body: { tipo: "HERRAMIENTA", codigo: herrLotBCod, cantidad: 2 },
  });
  ok("lote 5: increment express H# ok", incH.status === 200 && incH.data?.ok === true && incH.data?.codigo === herrLotBCod && incH.data?.id === herrLotB.data.id, JSON.stringify(incH.data));
  const hB5 = await request(`/api/herramientas/${herrLotB.data.id}`);
  ok("lote 5: cantidadTotal tras incremento = 5", hB5.data.cantidadTotal === 5, `total=${hB5.data.cantidadTotal}`);
  const movsH5 = await request("/api/movimientos-herramientas");
  ok("lote 5: movimiento 'Incremento por escaneo' registrado", Array.isArray(movsH5.data) && movsH5.data.some((m) => m.herramienta?.id === herrLotB.data.id && m.observacion === "Incremento por escaneo"), JSON.stringify(movsH5.data?.slice?.(0, 3)));
  const lot5b = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [{ codigo: herrLotBCod, cantidad: 3 }] },
  ]);
  ok("lote 5: el mismo lote revalidado pasa", lot5b.data[0]?.ok === true && lot5b.data[0]?.registrosCreados === 1, JSON.stringify(lot5b.data));

  // 6) Ítem no registrado bloquea el lote + creación express con código fijo -> revalidado pasa
  const herramientasTotal = await request("/api/herramientas");
  const maxH = herramientasTotal.data.reduce((m, h) => {
    const n = parseInt(String(h.codigo || "").replace(/^H/, ""), 10);
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  // Código libre garantizado (avanza entre corridas) y distinto del "H<id>" que asignaría
  // la creación normal: el id nuevo será ~maxH+1, nunca maxH+1000 -> la aserción
  // "codigo !== H<id>" distingue de verdad el bug de regeneración (S-EE-2).
  const codigoFijo = "H" + (maxH + 1000);
  const lot6 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [
      { codigo: codigoFijo, cantidad: 1 },
      { codigo: herrLotACod, cantidad: 1 },
    ]},
  ]);
  ok("lote 6: ítem no registrado bloquea el lote (ITEM_NO_REGISTRADO)", lot6.data[0]?.ok === false && lot6.data[0]?.registrosCreados === 0 && lot6.data[0]?.pendientes?.[0]?.motivo === "ITEM_NO_REGISTRADO", JSON.stringify(lot6.data));
  const hA6 = await request(`/api/herramientas/${herrLotA.data.id}`);
  ok("lote 6: el otro ítem NO se aplicó (bloqueo total)", hA6.data.cantidadDisponible === 3, `disp=${hA6.data.cantidadDisponible}`);
  const creaH = await request("/api/escaneos/items", {
    method: "POST",
    body: { tipo: "HERRAMIENTA", codigo: codigoFijo, nombre: "Llave fija " + runId, marca: "Stanley", cantidadTotal: 2 },
  });
  ok("lote 6: creación express H# ok", creaH.status === 200 && creaH.data?.ok === true && creaH.data?.codigo === codigoFijo && creaH.data?.id > 0, JSON.stringify(creaH.data));
  const hCreada = await request(`/api/herramientas/${creaH.data.id}`);
  ok("lote 6: código fijo persistido (no H<id>)", hCreada.data.codigo === codigoFijo && hCreada.data.codigo !== "H" + creaH.data.id, `codigo=${hCreada.data.codigo}`);
  const colision = await request("/api/escaneos/items", {
    method: "POST",
    body: { tipo: "HERRAMIENTA", codigo: codigoFijo, nombre: "Llave fija 2 " + runId, marca: "Stanley", cantidadTotal: 1 },
  });
  ok("lote 6: colisión de código rechazada (400)", colision.status === 400 && typeof colision.data?.mensaje === "string" && colision.data.mensaje.includes("Ya existe un ítem con el código"), `status=${colision.status} ${JSON.stringify(colision.data)}`);
  const lot6b = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [
      { codigo: codigoFijo, cantidad: 1 },
      { codigo: herrLotACod, cantidad: 1 },
    ]},
  ]);
  ok("lote 6: lote revalidado tras creación pasa", lot6b.data[0]?.ok === true && lot6b.data[0]?.registrosCreados === 2, JSON.stringify(lot6b.data));
  const hA6b = await request(`/api/herramientas/${herrLotA.data.id}`);
  ok("lote 6: disponible H<A> = 2 tras revalidar", hA6b.data.cantidadDisponible === 2, `disp=${hA6b.data.cantidadDisponible}`);

  // 7) Lote DEVOLUCION FIFO: 2 asignaciones (cantidad 2 y 1), devolver 2 -> cierra la primera
  const empFifo = await request("/api/empleados", { method: "POST", body: { nombre: "LoteFifo " + runId } });
  const empFifoId = empFifo.data.id;
  await request("/api/contratos", { method: "POST", body: { empleado: { id: empFifoId }, fechaInicio: "2026-01-01" } });
  const herrFifo = await request("/api/herramientas", { method: "POST", body: { nombre: "LoteFifoH " + runId, cantidadTotal: 5 } });
  const herrFifoCod = herrFifo.data.codigo;
  const lotF1 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 2 }] }]);
  const lotF2 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 1 }] }]);
  ok("FIFO: 2 asignaciones creadas (2 y 1)", lotF1.data[0]?.ok === true && lotF2.data[0]?.ok === true, JSON.stringify([lotF1.data, lotF2.data]));
  const asigFifo = await request("/api/asignaciones-herramientas");
  const filasFifo = asigFifo.data
    .filter((a) => a.empleado?.id === empFifoId && a.herramienta?.codigo === herrFifoCod && a.cantidad > 0)
    .sort((a, b) => a.id - b.id);
  ok("FIFO: filas abiertas [2, 1] por id asc", filasFifo.length === 2 && filasFifo[0].cantidad === 2 && filasFifo[1].cantidad === 1, JSON.stringify(filasFifo.map((f) => ({ id: f.id, c: f.cantidad }))));
  const filaFifoA = filasFifo[0];
  const filaFifoB = filasFifo[1];
  const lotF3 = await lotPost([{ tipo: "DEVOLUCION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 2 }] }]);
  ok("FIFO: devolución ok (1 fila tocada)", lotF3.data[0]?.ok === true && lotF3.data[0]?.registrosCreados === 1, JSON.stringify(lotF3.data));
  const asigFifo2 = await request("/api/asignaciones-herramientas");
  const filaA2 = asigFifo2.data.find((a) => a.id === filaFifoA.id);
  const filaB2 = asigFifo2.data.find((a) => a.id === filaFifoB.id);
  ok("FIFO: primera fila cerrada (devuelta acumulado)", filaA2.cantidad === 0 && filaA2.devuelta === true, JSON.stringify(filaA2));
  ok("FIFO: segunda fila queda en 1", filaB2.cantidad === 1 && filaB2.devuelta === false, JSON.stringify(filaB2));
  const hFifo2 = await request(`/api/herramientas/${herrFifo.data.id}`);
  ok("FIFO: disponible = 4 (5-1)", hFifo2.data.cantidadDisponible === 4, `disp=${hFifo2.data.cantidadDisponible}`);

  // 8) Devolución SIN contrato: contrato concluido pero asignaciones abiertas -> DV ok
  const empDev = await request("/api/empleados", { method: "POST", body: { nombre: "LoteDev " + runId } });
  const empDevId = empDev.data.id;
  const contrDev = await request("/api/contratos", { method: "POST", body: { empleado: { id: empDevId }, fechaInicio: "2026-01-01" } });
  const herrDev = await request("/api/herramientas", { method: "POST", body: { nombre: "LoteDevH " + runId, cantidadTotal: 3 } });
  const herrDevCod = herrDev.data.codigo;
  const lotDev1 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: empDev.data.codigo, items: [{ codigo: herrDevCod, cantidad: 2 }] }]);
  ok("DV sin contrato: asignación previa ok", lotDev1.data[0]?.ok === true, JSON.stringify(lotDev1.data));
  const concluidoDev = await request(`/api/contratos/${contrDev.data.id}/concluir`, { method: "POST" });
  ok("DV sin contrato: contrato concluido", concluidoDev.status === 200 && concluidoDev.data.estado === "CONCLUIDO");
  const lotDev2 = await lotPost([{ tipo: "DEVOLUCION", destinoCodigo: empDev.data.codigo, items: [{ codigo: herrDevCod, cantidad: 2 }] }]);
  ok("DV sin contrato: devolución permitida (ok)", lotDev2.data[0]?.ok === true && lotDev2.data[0]?.registrosCreados === 1, JSON.stringify(lotDev2.data));
  const hDev2 = await request(`/api/herramientas/${herrDev.data.id}`);
  ok("DV sin contrato: disponible restaurado = 3", hDev2.data.cantidadDisponible === 3, `disp=${hDev2.data.cantidadDisponible}`);

  // 9) Devolución en exceso: devolver más de lo asignado -> rechazo con error
  const empEx = await request("/api/empleados", { method: "POST", body: { nombre: "LoteEx " + runId } });
  const empExId = empEx.data.id;
  await request("/api/contratos", { method: "POST", body: { empleado: { id: empExId }, fechaInicio: "2026-01-01" } });
  const herrEx = await request("/api/herramientas", { method: "POST", body: { nombre: "LoteExH " + runId, cantidadTotal: 3 } });
  const herrExCod = herrEx.data.codigo;
  await lotPost([{ tipo: "ASIGNACION", destinoCodigo: empEx.data.codigo, items: [{ codigo: herrExCod, cantidad: 1 }] }]);
  const lotEx = await lotPost([{ tipo: "DEVOLUCION", destinoCodigo: empEx.data.codigo, items: [{ codigo: herrExCod, cantidad: 2 }] }]);
  ok("lote exceso: rechaza devolver más de lo asignado (EXCESO_DEVOLUCION)", lotEx.data[0]?.ok === false && lotEx.data[0]?.registrosCreados === 0 && lotEx.data[0]?.errores?.[0]?.motivo === "EXCESO_DEVOLUCION", JSON.stringify(lotEx.data));
  const asigEx = await request("/api/asignaciones-herramientas");
  const filaEx = asigEx.data.find((a) => a.empleado?.id === empExId && a.herramienta?.codigo === herrExCod);
  ok("lote exceso: fila intacta (cantidad 1)", filaEx && filaEx.cantidad === 1, JSON.stringify(filaEx));

  // 10) Decimales en consumibles: asignar 1.5 -> stock 3.5; 1.25 -> CANTIDAD_INVALIDA
  const proyDec = await request("/api/proyectos", { method: "POST", body: { nombre: "LoteDec " + runId } });
  const consDec = await request("/api/consumibles", { method: "POST", body: { nombre: "LoteDecC " + runId, unidad: "u", stock: 5 } });
  const consDecCod = consDec.data.codigo;
  const lotDec = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: proyDec.data.codigo, items: [{ codigo: consDecCod, cantidad: 1.5 }] }]);
  ok("decimales: asignación 1.5 ok", lotDec.data[0]?.ok === true && lotDec.data[0]?.registrosCreados === 1, JSON.stringify(lotDec.data));
  const cDec1 = await request(`/api/consumibles/${consDec.data.id}`);
  ok("decimales: stock = 3.5 (5 - 1.5)", Number(cDec1.data.stock) === 3.5, `stock=${cDec1.data.stock}`);
  const asigDec = await request("/api/asignaciones-consumibles");
  const filaDec = asigDec.data.find((a) => a.proyecto?.id === proyDec.data.id && a.consumible?.id === consDec.data.id);
  ok("decimales: AsignacionConsumible.cantidad = 1.5", filaDec && Number(filaDec.cantidad) === 1.5, JSON.stringify(filaDec));
  const incDec = await request("/api/escaneos/incrementar-stock", {
    method: "POST",
    body: { tipo: "CONSUMIBLE", codigo: consDecCod, cantidad: 1.5 },
  });
  ok("decimales: increment express 1.5 ok", incDec.status === 200 && incDec.data?.ok === true, JSON.stringify(incDec.data));
  const cDec2 = await request(`/api/consumibles/${consDec.data.id}`);
  ok("decimales: stock restaurado = 5", Number(cDec2.data.stock) === 5, `stock=${cDec2.data.stock}`);
  const movsDec = await request("/api/movimientos-consumibles");
  ok("decimales: movimiento 'Incremento por escaneo' 1.5 registrado", Array.isArray(movsDec.data) && movsDec.data.some((m) => m.consumible?.id === consDec.data.id && m.observacion === "Incremento por escaneo" && Number(m.cantidad) === 1.5), JSON.stringify(movsDec.data?.slice?.(0, 3)));
  const lotDec2 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: proyDec.data.codigo, items: [{ codigo: consDecCod, cantidad: 1.25 }] }]);
  ok("decimales: 1.25 rechazado (CANTIDAD_INVALIDA)", lotDec2.data[0]?.ok === false && lotDec2.data[0]?.registrosCreados === 0 && lotDec2.data[0]?.errores?.[0]?.motivo === "CANTIDAD_INVALIDA", JSON.stringify(lotDec2.data));
  const cDec3 = await request(`/api/consumibles/${consDec.data.id}`);
  ok("decimales: stock intacto tras rechazo", Number(cDec3.data.stock) === 5, `stock=${cDec3.data.stock}`);

  // 11) Destino no registrado: E# inexistente -> error claro, nada creado (la UI usa selector, la API rechaza)
  const dispA11 = (await request(`/api/herramientas/${herrLotA.data.id}`)).data.cantidadDisponible;
  const lot11 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: "E999999", items: [{ codigo: herrLotACod, cantidad: 1 }] }]);
  ok("lote 11: destino E# no registrado (DESTINO_NO_REGISTRADO)", lot11.data[0]?.ok === false && lot11.data[0]?.registrosCreados === 0 && lot11.data[0]?.errores?.[0]?.motivo === "DESTINO_NO_REGISTRADO", JSON.stringify(lot11.data));
  const dispA11b = (await request(`/api/herramientas/${herrLotA.data.id}`)).data.cantidadDisponible;
  ok("lote 11: nada creado (disponible intacto)", dispA11b === dispA11, `disp=${dispA11b}`);

  // 12) Remap 'Cuadrar devoluciones': asignaciones explícitas válidas -> ok; suma != escaneada -> rechazo
  const lotR1 = await lotPost([{ tipo: "DEVOLUCION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 1, asignaciones: [{ id: filaFifoB.id, cantidad: 1 }] }] }]);
  ok("remap: distribución explícita válida ok", lotR1.data[0]?.ok === true && lotR1.data[0]?.registrosCreados === 1, JSON.stringify(lotR1.data));
  const asigR1 = await request("/api/asignaciones-herramientas");
  const filaB3 = asigR1.data.find((a) => a.id === filaFifoB.id);
  ok("remap: fila objetivo cerrada", filaB3.cantidad === 0 && filaB3.devuelta === true, JSON.stringify(filaB3));
  const hFifo3 = await request(`/api/herramientas/${herrFifo.data.id}`);
  ok("remap: disponible = 5 (todo devuelto)", hFifo3.data.cantidadDisponible === 5, `disp=${hFifo3.data.cantidadDisponible}`);
  const lotR2a = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 3 }] }]);
  ok("remap: nueva fila de 3 (fixture)", lotR2a.data[0]?.ok === true, JSON.stringify(lotR2a.data));
  const asigR2 = await request("/api/asignaciones-herramientas");
  const filaR2 = asigR2.data.find((a) => a.empleado?.id === empFifoId && a.herramienta?.codigo === herrFifoCod && a.cantidad > 0);
  const lotR2 = await lotPost([{ tipo: "DEVOLUCION", destinoCodigo: empFifo.data.codigo, items: [{ codigo: herrFifoCod, cantidad: 2, asignaciones: [{ id: filaR2.id, cantidad: 3 }] }] }]);
  ok("remap: suma != escaneada rechazada (ASIGNACION_REMAP_INVALIDA)", lotR2.data[0]?.ok === false && lotR2.data[0]?.registrosCreados === 0 && lotR2.data[0]?.errores?.[0]?.motivo === "ASIGNACION_REMAP_INVALIDA", JSON.stringify(lotR2.data));
  const asigR3 = await request("/api/asignaciones-herramientas");
  const filaR3 = asigR3.data.find((a) => a.id === filaR2.id);
  ok("remap: fila intacta tras rechazo", filaR3.cantidad === 3, JSON.stringify(filaR3));

  // 13) Proyecto FINALIZADO -> PROYECTO_INACTIVO (más estricto que el flujo legacy)
  const finProy = await request(`/api/proyectos/${proyLot.data.id}/finalizar`, { method: "POST" });
  ok("lote 13: proyecto finalizado (fixture)", finProy.status === 200 && finProy.data.estado === "FINALIZADO");
  const stockP13 = (await request(`/api/consumibles/${consLot.data.id}`)).data.stock;
  const lot13 = await lotPost([{ tipo: "ASIGNACION", destinoCodigo: proyLotCod, items: [{ codigo: consLotCod, cantidad: 1 }] }]);
  ok("lote 13: proyecto FINALIZADO rechazado (PROYECTO_INACTIVO)", lot13.data[0]?.ok === false && lot13.data[0]?.registrosCreados === 0 && lot13.data[0]?.errores?.[0]?.motivo === "PROYECTO_INACTIVO", JSON.stringify(lot13.data));
  const stockP13b = (await request(`/api/consumibles/${consLot.data.id}`)).data.stock;
  ok("lote 13: stock intacto", Number(stockP13b) === Number(stockP13), `stock=${stockP13b}`);

  // 14) Multi-lote parcial: un lote fallido no corta a los demás (REQUIRES_NEW, orden preservado)
  const dispA14 = (await request(`/api/herramientas/${herrLotA.data.id}`)).data.cantidadDisponible;
  const dispB14 = (await request(`/api/herramientas/${herrLotB.data.id}`)).data.cantidadDisponible;
  const lot14 = await lotPost([
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [{ codigo: herrLotACod, cantidad: 1 }] },
    { tipo: "ASIGNACION", destinoCodigo: "E999999", items: [{ codigo: herrLotACod, cantidad: 1 }] },
    { tipo: "ASIGNACION", destinoCodigo: empLotCod, items: [{ codigo: herrLotBCod, cantidad: 1 }] },
  ]);
  ok("lote 14: orden preservado (ok, fallo, ok)", lot14.data.length === 3 && lot14.data[0]?.ok === true && lot14.data[1]?.ok === false && lot14.data[2]?.ok === true, JSON.stringify(lot14.data));
  const dispA14b = (await request(`/api/herramientas/${herrLotA.data.id}`)).data.cantidadDisponible;
  const dispB14b = (await request(`/api/herramientas/${herrLotB.data.id}`)).data.cantidadDisponible;
  ok("lote 14: aislamiento (lote 3 aplicado, lote 2 no)", dispA14b === dispA14 - 1 && dispB14b === dispB14 - 1, `A=${dispA14b} B=${dispB14b}`);

  // 15) Estructura inválida: lista vacía -> 400
  const lot15 = await lotPost([]);
  ok("lote 15: lista vacía -> 400", lot15.status === 400, `status=${lot15.status} ${JSON.stringify(lot15.data)}`);

  // ===== PR1 (fase-a1-catalogos-configurables): round-trip de columnas nuevas =====
  const preId = runId;
  const preNuevo = {
    nombre: `Prestación PR1 ${preId}`,
    tipo: "LABORAL",
    obligatoria: true,
    activo: true,
    codigo: `PRE_PR1_${preId}`,
    categoria: "PRESTACION",
    quienPaga: "EMPLEADOR",
    porcentaje: 12.34,
    valorBase: 45000,
  };
  const preCreada = await request("/api/prestaciones", { method: "POST", body: preNuevo });
  ok(
    "PR1 POST prestacion con columnas nuevas (201)",
    preCreada.status === 201 &&
      preCreada.data.codigo === preNuevo.codigo &&
      preCreada.data.categoria === preNuevo.categoria &&
      preCreada.data.quienPaga === preNuevo.quienPaga &&
      Number(preCreada.data.porcentaje) === preNuevo.porcentaje &&
      Number(preCreada.data.valorBase) === preNuevo.valorBase,
    `status=${preCreada.status} ${JSON.stringify(preCreada.data)}`
  );
  ok("PR1 POST prestacion conserva campo legacy tipo", preCreada.data.tipo === "LABORAL", `tipo=${preCreada.data.tipo}`);

  const preObtenida = await request(`/api/prestaciones/${preCreada.data.id}`);
  ok(
    "PR1 GET prestacion devuelve columnas nuevas intactas",
    preObtenida.status === 200 &&
      preObtenida.data.codigo === preNuevo.codigo &&
      preObtenida.data.categoria === preNuevo.categoria &&
      preObtenida.data.quienPaga === preNuevo.quienPaga &&
      Number(preObtenida.data.porcentaje) === preNuevo.porcentaje &&
      Number(preObtenida.data.valorBase) === preNuevo.valorBase &&
      preObtenida.data.tipo === "LABORAL",
    `status=${preObtenida.status} ${JSON.stringify(preObtenida.data)}`
  );

  const preLegacy = await request("/api/prestaciones", {
    method: "POST",
    body: { nombre: `Prestación legacy ${preId}`, tipo: "PRESTACION_SERVICIOS", obligatoria: false, activo: true },
  });
  ok(
    "PR1 payload legacy sin columnas nuevas aceptado (201)",
    preLegacy.status === 201 &&
      preLegacy.data.codigo == null &&
      preLegacy.data.categoria == null &&
      preLegacy.data.quienPaga == null &&
      preLegacy.data.porcentaje == null &&
      preLegacy.data.valorBase == null,
    `status=${preLegacy.status} ${JSON.stringify(preLegacy.data)}`
  );

  const preDup = await request("/api/prestaciones", { method: "POST", body: preNuevo });
  ok("PR1 rechaza codigo duplicado de prestacion (400)", preDup.status === 400, `status=${preDup.status}`);

  await request(`/api/prestaciones/${preCreada.data.id}`, { method: "DELETE" });
  await request(`/api/prestaciones/${preLegacy.data.id}`, { method: "DELETE" });

  console.log(`\nResumen: ${pasos} pasos, ${fallos} fallos`);
  process.exit(fallos === 0 ? 0 : 1);
}

async function crearImagenPng() {
  const base64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const bytes = Uint8Array.from(Buffer.from(base64, "base64"));
  const form = new FormData();
  form.append("archivo", new Blob([bytes], { type: "image/png" }), "prueba.png");
  return form;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
