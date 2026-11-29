# Roadmap de la API

Contratos de datos aprobados y estado de implementación en `api/src/modulos/`. Este documento cubre solo la API; el cliente se planifica en otro repositorio. Para decisiones de arquitectura y seguridad, manda [`CLAUDE.md`](CLAUDE.md).

## Fase A — Prestaciones y tipos de contrato

> Los endpoints nuevos nacen con el contrato estándar de listados (paginación, `q`, filtros y orden desde la API). Ver Fase A.5.

Objetivo: normalizar tipos de contrato y calcular prestaciones y seguridad social según la ley colombiana, con desglose persistido como snapshot: cambiar un parámetro no altera valores ya calculados.

### A.1 Catálogos configurables — PRESENTE (`catalogos-prestaciones`)

La fuente única del cálculo son las tablas y sus columnas de configuración; la API expone CRUD con acceso ADMIN y lectura para cualquier usuario autenticado.

- `tipos_contrato`: `id, codigo, nombre, categoria` (LABORAL / PRESTACION_SERVICIOS / APRENDIZAJE).
  - Seed: `LABORAL_FIJO`, `LABORAL_INDEFINIDO`, `LABORAL_OBRA`, `LABORAL_OCASIONAL`, `PRESTACION_SERVICIOS`, `APRENDIZAJE`.
- `prestaciones`: `id, codigo, nombre, tipo` (PRESTACION / SEGURIDAD_SOCIAL / PARAFISCAL / OPCIONAL), `quienPaga` (EMPLEADOR / TRABAJADOR / CONTRATISTA), `porcentaje`, `valorBase`, `obligatoria`.
  - Seed: Prima 8.33%, Cesantías 8.33%, Intereses cesantías 1%, Vacaciones 4.17%, Dotación, Auxilio transporte, Salud 8.5%, Pensión 12%, ARL, Caja 4%, ICBF 3%, SENA 2%.
- `tipo_contrato_prestacion`: `tipo_contrato_id, prestacion_id, aplica, obligatoria, porcentaje` (override). Matriz por tipo.
- `parametros_legales`: `id, anio, smlmv, auxilioTransporte, arl, umbralAuxilioTransporteSmmlv, exencionParafiscalesTrabajadores`. Seed 2026.
- Dinero en centavos enteros (`*Centavos`), por C5.

### A.2 Contrato (base de remuneración) — PRESENTE (`contratos`)

`contratos` con `tipo_contrato_id`, `remuneracionMensualCentavos` y `faseAprendizaje` (LECTIVA / PRACTICA).

### A.3 Resultado calculado (SNAPSHOT) — PRESENTE (`contratos`)

`contrato_prestacion_calculada`: `id, contrato_id, concepto, tipo, quienPaga, base, porcentaje, valorMensual, valorAnual, obligatoria, fechaCalculo`, con importes en centavos. Persiste los valores al momento del cálculo: cambiar parámetros o catálogos no altera estas filas.

### A.4 Extras por contrato — PRESENTE (`contratos`)

`contrato_prestacion_extra`: `id, contrato_id, concepto, tipo` (RECURRENTE / EVENTUAL), `valor`, `fecha` (si EVENTUAL), `vigenciaDesde`/`vigenciaHasta` (si RECURRENTE), `observacion`. Ejemplos: viáticos con fecha y valor, prima extralegal recurrente.

### A.5 Cálculo — PRESENTE (`contratos`)

- `POST /api/contratos/{id}/calcular-prestaciones` regenera el snapshot con catálogo, matriz, parámetros, remuneración y extras.
- Crear o editar contrato (tipo o remuneración) recalcula y persiste automáticamente; cambiar un parámetro solo afecta recálculos futuros.
- **LABORAL** → prestaciones sociales + seguridad social + parafiscales.
- **PRESTACION_SERVICIOS** → 0 líneas calculadas: las obligaciones del contratista no entran en el cálculo del empleador; `aplicaCalculo` sigue en `true` para que el recálculo termine sin error.
- **APRENDIZAJE** → Salud (100% empresa) y ARL (solo fase práctica); sin prima, cesantías ni pensión. Base = auxilio de sostenimiento.

### A.6 API — PRESENTE (`catalogos-prestaciones`, `contratos`)

- `GET /api/tipos-contrato`, `GET /api/prestaciones`, `GET /api/prestaciones/tipo/{id}`, `GET /api/matriz-prestaciones`, `GET /api/parametros-legales` (escrituras: ADMIN).
- `GET/POST /api/contratos`, `GET/PUT /api/contratos/{id}`.
- `POST /api/contratos/{id}/calcular-prestaciones`, `GET /api/contratos/{id}/prestaciones`, `POST /api/contratos/{id}/prestaciones`, `DELETE /api/contratos/{id}/prestaciones/{extraId}`.

### A.7 Seguridad y verificación — A CONFIRMAR

Catálogos y parámetros los edita ADMIN; LECTOR solo lee; USUARIO y SUPERVISOR gestionan contratos. Verificar con `pnpm test`, `pnpm typecheck` y `pnpm lint` que cambiar un parámetro no altera un snapshot previo, pero sí un recálculo.

## Fase A.5 — Listados estándar de la API — PRESENTE (cobertura a confirmar)

Contrato uniforme para recursos con tabla, incluidos historiales (movimientos, devoluciones, asignaciones, minutas, entregas, auditoría):

- `GET /api/{recurso}/paginado?pagina=0&tamano=50&q=...&{campo}={valor}&orden={campo}&dir=asc|desc`.
- `q` = búsqueda libre; filtros por campo (`empleadoId`, `fechaDesde`/`fechaHasta`, `estado`, `devuelta`, ...); `orden`/`dir` validados contra lista blanca.
- Respuesta `{contenido,pagina,tamano,total,totalPaginas}`, `tamano` máx 100. Parámetros opcionales y aditivos.
- Filtros y orden en SQL (Drizzle), nunca en memoria. Filtro desconocido u orden no permitido → 400.
- Caso explícito: buscar minutas de un empleado por rango de fechas (por ejemplo, 10 días de inasistencia) y localizar a quién corresponde por nombre o id.
- Pendiente a confirmar: cobertura total de `/paginado` en todos los recursos con tabla y enabled de filtros en historiales anidados.

## Fase B — Archivo base de siembra — PENDIENTE

Crear un archivo de datos base (SQL, JSON o script idempotente) que inicialice en una sola operación los catálogos legales (tipos de contrato, prestaciones, matriz, parámetros 2026) y datos de ejemplo opcionales. Debe aplicarse sin duplicar ni romper instalaciones existentes. Formato definitivo: **a confirmar**; las migraciones de `api/drizzle/` ya contienen algunos seeds y son la referencia actual.

## Fase C — Detalle de proyecto con costo — PARCIAL

- `GET /api/proyectos/:id/detalle` — **PRESENTE** (`detalle-proyecto`): empleados con tiempos (minutas), consumibles, materiales y estado del proyecto.
- Gastos extra por proyecto — **PRESENTE** (`gastos-proyecto`): `GET /api/proyectos/:id/gastos`, CRUD `/api/gastos-proyecto` y categorías `/api/categorias-gasto`. Los gastos no son consumibles ni materiales (incentivos, carreras pagadas, etc.); se anulan en vez de borrarse (C4).
- Asignaciones de materiales a proyectos — **PRESENTE** (`asignaciones`): `CRUD /api/asignaciones-materiales` con EGRESO `"Asignación #<id>"` vinculado por `movimientoId`; el único escritor del stock es el método de movimientos de Material.
- Costo del proyecto = mano de obra (prestaciones) + consumibles + materiales + gastos extra, en centavos. La agregación completa y su exposición en el detalle: **a confirmar**.
- Vínculo consumibles → proyecto y su imputación al costo: **a confirmar**.
