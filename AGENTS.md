# Instrucciones del proyecto — API de Inventario

Este repositorio contiene **solo la API de Inventario** (Node.js/Express/Drizzle/SQLite), en `api/`. El contrato normativo es [`CLAUDE.md`](CLAUDE.md); [`api/GUIA-PORT.md`](api/GUIA-PORT.md) explica la implementación; [`docs/diseno-port.md`](docs/diseno-port.md) es el registro histórico del diseño. El cliente HTTP vive en otro repositorio y no forma parte de este árbol.

> **Tareas pendientes:** los contratos de datos por fase están en [`ROADMAP.md`](ROADMAP.md). Revisar allí antes de empezar una sesión de desarrollo.

## Skills del proyecto

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `iterar-seguridad-usabilidad` | Iterar mejoras de seguridad y usabilidad válidas para despliegue en servidor y on-premise (1 cliente + 1 servidor) | `.claude/skills/iterar-seguridad-usabilidad/SKILL.md` |

## Prohibido: arranque o reinicio automático (regla del dueño)

Ningún contenedor, servicio ni programa del proyecto puede levantarse solo. **No se habilita por ningún motivo**, ni en desarrollo ni en producción:

- En todos los `docker-compose*.yml` va `restart: "no"`. Prohibido `always`, `unless-stopped` y `on-failure`.
- Prohibido usar `docker run --restart` con cualquier valor que no sea `no`.
- Prohibido registrar Docker Desktop o cualquier script del proyecto en el inicio de Windows: clave `Run` del registro, carpeta de Inicio o tareas programadas.

Los contenedores se levantan y se detienen siempre a mano.

## Comandos

Los compose files están en `api/`; ejecutar desde la raíz del repositorio.

```bash
docker compose -f api/docker-compose.dev.yml up --build
docker compose -f api/docker-compose.test.yml up --build \
  --abort-on-container-exit --exit-code-from pruebas
docker compose -f api/docker-compose.prod.yml up --build -d
docker compose -f api/docker-compose.prod.yml down
```

Local, con Node 26.13.0 y pnpm 12.16.1:

```bash
cd api
pnpm install
pnpm dev
pnpm test
pnpm typecheck
pnpm lint
pnpm migraciones:generar
```

`pnpm migraciones:generar` produce SQL versionado; **nunca** `drizzle-kit push`. `GET /api/instalacion/estado` debe responder `{"pendiente":true}` en una base nueva. `docker compose down -v` borra base, uploads, sesiones, logs y backups: no ejecutarlo si hay datos que conservar.

## Estructura y capas

```text
api/
├── src/main.js                # raíz de composición: config, dependencias, BD, app y arranque
├── src/config/                # variables de entorno validadas con Zod
├── src/nucleo/                # ErrorDominio, tipos marcados, diff, paginación, dinero; sin dependencias
├── src/dependencias/          # contratos propios + adaptadores de librerías de terceros
├── src/plataforma/
│   ├── http/                  # Express, ruta(), errores, cabeceras, CORS, SPA opcional
│   ├── seguridad/             # sesiones, CSRF, políticas, intentos de login, límites
│   ├── auditoria/             # bitácora encadenada por hash + log de accesos JSONL
│   ├── db/                    # Drizzle: conexión, esquema, migrador, integridad, respaldos, transacciones
│   ├── archivos/              # subidas con magic bytes y URLs firmadas
│   └── cambios/               # SSE
├── src/modulos/<modulo>/      # dominio.js, casos-de-uso.js, repositorio.js, esquemas.js, rutas.js
├── drizzle/principal/         # migraciones de inventario.db
├── drizzle/sesiones/          # migraciones de sesiones.db
└── test/                      # node --test
```

Reglas de capas: `dominio.js` y `nucleo/` no importan librerías ni otras capas; `casos-de-uso.js` recibe puertos por parámetros; los tipos inferidos de Zod/Drizzle no salen de su adaptador (mapeadores explícitos `aComando`, `aSalida`, `aDominio`, `aFila`); ningún módulo importa a otro: la composición se hace en `main.js`. Solo `src/dependencias/` importa bcrypt, pino, Decimal, PDF, CSV y ZIP. JavaScript ESM con `// @ts-check` y JSDoc; sin enums (lo variable es tabla catálogo, lo fijo es unión de literales).

## Convenciones HTTP

- Toda ruta se registra con `ruta()` y declara `acceso`, `entrada` y `salida`. El servidor no arranca si falta alguno. Prohibido `app.get/post/...` o `router.get/post/...` fuera de `plataforma/http/ruta.js`. El registro ordena los paths de más específico a más general, así que los segmentos estáticos (`/paginado`, `/tipo/:id`) preceden a los parámetros.
- `ruta()` aplica: política → regla LECTOR (solo GET/HEAD/OPTIONS salvo `permiteLector: true`) → CSRF en escrituras (salvo `csrf: false`) → validación Zod → handler → filtrado por esquema de salida. Errores de dominio → 400/401/403/404/409; el cuerpo de error es `{"mensaje":"..."}` en español.
- GET usa query params; POST/PUT/PATCH/DELETE usan JSON. Excepciones: `multipart/form-data` para subidas, `application/octet-stream` para descargas y `text/event-stream` para SSE.
- Paginación: `{contenido,pagina,tamano,total,totalPaginas}`; `pagina` default 0, `tamano` default 50 y máximo 100 (auditoría default 30). Query `pagina, tamano, q, orden, dir` más filtros por campo con lista blanca; filtro u orden desconocido → 400. Filtros y orden en SQL, nunca en memoria; LIKE con escape de `%` y `_`.
- No modificar endpoints existentes: la funcionalidad nueva va en endpoints nuevos. Los esquemas de entrada aceptan `id` opcional en PUT porque los clientes envían el objeto completo.

## Seguridad y trazabilidad

- Niveles: ROOT, ADMIN, SUPERVISOR, USUARIO, LECTOR. Root se identifica por `niveles_acceso.usuario_raiz_id`, no por nombre, y no inicia sesión. Admin gestiona SUPERVISOR/USUARIO/LECTOR; no se toca a sí mismo ni a root. **No existe borrado físico de usuarios**: bloquear es `activo=false` con `fechaBloqueo`/`motivoBloqueo`; desbloquear limpia esos campos.
- Tokens opacos de 256 bits; en `sesiones.db` solo SHA-256. Access 10 min (Bearer), refresh 12 h (cookie HttpOnly `refresh_token`, SameSite=Strict, path `/api/auth`), rotado en cada renovación: reutilizar un refresh rotado revoca la sesión. Cambiar nivel, bloquear o cambiar contraseña revoca las sesiones del usuario. Renovación en `POST /api/auth/renovar`.
- CSRF de doble envío firmado: `GET /api/auth/csrf` devuelve `{token}`; el header `X-XSRF-TOKEN` debe usar el token **del body**, no el de la cookie. Exentas: login, `cambiar-contrasena-usuario`, csrf e instalación. Cambio de clave propio en `/api/auth/cambiar-contrasena`; para terceros, `/api/auth/cambiar-contrasena-usuario` (ADMIN cambia USUARIO/LECTOR; ROOT solo al admin; cambiar la clave de root → 400).
- Instalación: `GET /api/instalacion/estado` → `{pendiente:true}` mientras no exista root. `POST /api/instalacion/completar` (multipart: `rootPassword`, opcional `adminPassword`, `db`, `uploads`) exige token de un solo uso (C3) en `X-Install-Token` o en el campo `tokenInstalacion`; el token se lee en `/data/install-token` y en el log, cambia en cada reinicio y se borra al completar. Devuelve `secretoRecuperacion` y, si aplica, `adminPasswordTemporal` una sola vez.
- SSE: `/api/cambios/suscripcion` exige la cookie HttpOnly `sse_token` (path `/api/cambios`), emitida en login/renovar (C2). C16: las notificaciones por recurso se acumulan en la transacción y se publican **una sola vez tras el commit**; si hay rollback se descartan.
- `/archivos/*` exige URL firmada HMAC con expiración de 10 min (C1); la API serializa `fotoUrl`/`firmaUrl` ya firmadas. Los bcrypt nuevos usan costo 12; se verifican hashes `$2a$10$` y se rehashea tras login correcto. Contraseñas > 72 bytes UTF-8 se rechazan; usuario inexistente compara contra hash ficticio. Intentos de login persistentes por usuario (retardo progresivo) y por IP (bloqueo temporal).
- Auditoría: tabla `auditoria` en el mismo `inventario.db`, escrita **en la misma transacción** que el cambio; solo inserción (triggers `RAISE(ABORT)` en UPDATE/DELETE). Cadena `hash = sha256(json_canonico(evento sin hash) + hashPrevio)`, con `seq, id, fecha, actor, origen, accion, entidad, cambios, motivo, resultado`. Redactar contraseñas, tokens y secretos. Logs de acceso JSONL diarios (`log_dd_MM_yyyy.jsonl`, `log_get_...`) con `fecha,usuario,rol,ip,metodo,ruta,recurso,accion,resultado,duracionMs,detalle` y `requestId`; nunca secretos. `GET /api/auditoria` es solo ADMIN.
- better-sqlite3 es síncrono: bcrypt u otro trabajo asíncrono va antes de `db.transaction(...)`, y la función de transacción es síncrona.

## Contratos de negocio

- C5: todo el dinero de entrada y salida va en **centavos enteros** (`*_centavos`); las cantidades pueden ir en milésimas. Los totales se calculan con Decimal y redondeo definido, nunca con `float` de punto binario.
- C6: `/api/compras` unifica el documento de compra/factura del proveedor: precios, total, pagos y saldo por documento. `saldo = total − pagos` en centavos; un pago no puede exceder el saldo. La compra es entrada a stock sin precio en las líneas de movimiento (`"Compra #<id>"`); `ultimoCosto` se fija al facturar y se recalcula al editar/anular.
- C4: `DELETE` de documentos de negocio **anula** (`anulado_en`, `anulado_por`, `motivo_anulacion`) y responde 204; no hay borrado físico.
- Órdenes de compra: CRUD `/api/ordenes-compra` con líneas (`tipo`, `productoId` o `descripcion`, `cantidad`, `costoUnitario`), total calculado; **no mueven stock**.
- Movimientos de stock: cada tipo de producto tiene su propia persistencia y endpoints `/api/movimientos-*`. Los ajustes pueden enviar `cantidadDisponible` como objetivo y la API calcula ingreso/egreso sin alterar unidades asignadas, dañadas o perdidas; el formato `tipoMovimiento` + `cantidad` sigue válido.
- Herramientas: `/api/herramientas/{id}/reparar` devuelve una unidad dañada a disponible; `/desechar-danada` la pasa a perdida; `/perdida` marca una unidad disponible como perdida.
- Asignaciones de materiales: CRUD `/api/asignaciones-materiales` (cantidad entera > 0, `material`/`proyecto` embebidos; filtros `materialId`, `q`). Cada asignación crea un EGRESO `"Asignación #<id>"` vinculado por `movimientoId`. **Todo cambio de stock se delega en los métodos de movimiento de Material (único escritor)**; nunca se escribe `stock` directamente. Editar con el mismo material ajusta el delta; cambiar de material revierte el egreso anterior y crea el nuevo; eliminar restaura una sola vez (con autorreparación si el movimiento fue borrado). Borrar un material con movimientos queda bloqueado. La pila de cambios de `/api/materiales/{id}/movimientos` publica `materiales` + `movimientos-materiales`; la asignación publica `asignaciones-materiales`.
- Consultas transversales: `GET /api/dashboard?desde&hasta`, `GET /api/empleados/{id}/equipamiento` y `GET /api/buscar?q=...` → `[{recurso,id,etiqueta}]`. La mayoría de recursos tiene CRUD por id restringido por nivel; LECTOR solo lee. Los usuarios no tienen edición genérica ni borrado: se gestionan solo desde `/api/usuarios`.

## Respaldos y restauración

- `GET /api/backup` descarga una copia en caliente de `inventario.db` y deja otra en `APP_BACKUPS_DIR` (`/data/backups`).
- `POST /api/backup/exportar-uploads` descarga un ZIP de `APP_UPLOADS_DIR` y lo conserva en `APP_UPLOADS_BACKUPS_DIR` (`/data/uploads-backups`).
- No hay endpoints HTTP de restauración: con el servicio detenido se copia el `.db` como `restaurar-pendiente.db` junto a la base y se extrae el ZIP sobre `/data/uploads`. Al arrancar se aplica la validación C03 completa (firma, `integrity_check`, tablas, `esquema_version` contra migraciones, objetos del esquema, triggers de auditoría, cadena y ROOT). Un staging inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db`, nunca se borra. Si la base restaurada no migra y la anterior era legible se revierte desde `antes-de-restaurar-<marca>.db`; si la anterior estaba corrupta el arranque se detiene y se conservan ambos archivos.
- Todas las descargas requieren ADMIN o ROOT. No subir restauraciones por HTTP ni reemplazar archivos en caliente.
