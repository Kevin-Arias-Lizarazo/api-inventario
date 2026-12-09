# API de Inventario

Este repositorio contiene **solo la API REST de Inventario**: Node.js 26.13.0, Express 5, Drizzle y SQLite. Expone los recursos de empleados, contratos, inventario, compras, proyectos, auditoría y respaldos. El cliente web vive en un repositorio separado; aquí no hay código fuente ni compilación de SPA. La API solo sirve archivos estáticos de una SPA ya compilada si `SPA_DIR` apunta a una carpeta con `index.html` (`api/src/plataforma/http/spa.js`); sin esa carpeta responde únicamente la API.

## Ruta rápida

Requisitos: **Node.js 26.13.0** y **pnpm 12.16.1**, fijados en `api/package.json`.

```bash
cd api
pnpm install
pnpm dev
```

Comprobación mínima:

```bash
curl http://127.0.0.1:8080/api/instalacion/estado
# {"pendiente":true} en una base nueva
```

Para completar la instalación se necesita el token de un solo uso que la API escribe en `/data/install-token` y en el log de arranque; la referencia es [`INSTALACION-SERVIDOR.md`](INSTALACION-SERVIDOR.md).

### Verificación

La guía completa de desarrollo, entorno Docker, variables y orden de pruebas está en [`api/GUIA-PRUEBAS.md`](api/GUIA-PRUEBAS.md).

```bash
cd api
pnpm test        # node --test test/
pnpm typecheck   # tsc --noEmit -p jsconfig.json
pnpm lint        # eslint .
```

Registro histórico de una ejecución anterior: **250/250** pruebas, `tsc` 0 errores, `eslint` 0 errores. No es el resultado de leer esta documentación; ejecute los comandos para obtener un resultado actual.

### Migraciones

```bash
cd api
pnpm migraciones:generar   # drizzle-kit generate: escribe SQL versionado en drizzle/
```

Nunca usar `drizzle-kit push`: las migraciones se generan, se versionan y se aplican al arrancar. El contrato completo está en [`CLAUDE.md`](CLAUDE.md).

## Docker

Los archivos de este repositorio están bajo `api/`. Ejecutar estos comandos desde la raíz del repositorio:

```bash
# Desarrollo con recarga de código (sin servicio web ni build de SPA)
docker compose -f api/docker-compose.dev.yml up --build

# Pruebas efímeras: BD en tmpfs, node --test y suites HTTP de API
docker compose -f api/docker-compose.test.yml up --build \
  --abort-on-container-exit --exit-code-from pruebas

# Producción: una imagen, contenedor no root, solo /data y /tmp escribibles
docker compose -f api/docker-compose.prod.yml up --build -d

docker compose -f api/docker-compose.prod.yml logs -f api
docker compose -f api/docker-compose.prod.yml down       # conserva los datos
```

Regla del dueño: ningún contenedor se levanta solo. Todos los compose declaran `restart: "no"`; está prohibido `always`, `unless-stopped` y `on-failure`, y también registrar Docker o scripts del proyecto en el inicio de Windows. El arranque y la detención siempre son manuales.

`docker compose down -v` **borra** la base, los uploads, las sesiones, los logs y los respaldos. No usarlo si esos datos deben conservarse.

### Pruebas incluidas y excluidas

`api/docker-compose.test.yml` ejecuta `api/test/` y las suites HTTP `test-api.mjs`, `test-auth.mjs`, `test-sse.mjs` y `test-listados.mjs` desde `scripts/`. Se excluyeron `test-react-api.mjs` y `test-prestaciones.mjs`: importan el cliente HTTP de otro repositorio, que no está en este árbol. Los scripts siguen disponibles en `scripts/` para el entorno que tenga ese cliente, pero no forman parte del flujo API-only.

## Archivos clave

| Ruta | Contenido |
| --- | --- |
| `api/src/main.js` | Raíz de composición: config, dependencias, BD, app y arranque. |
| `api/src/config/index.js` | Variables de entorno validadas con Zod. |
| `api/src/nucleo/` | Errores de dominio, tipos base, paginación, dinero; sin dependencias. |
| `api/src/dependencias/` | Contratos propios para bcrypt, pino, Decimal, PDF, CSV, ZIP, reloj y crypto. |
| `api/src/plataforma/http/` | Express, ayudante `ruta()`, errores, registro de peticiones y SPA opcional. |
| `api/src/plataforma/seguridad/` | Sesiones, tokens, CSRF, intentos de login, límites y secretos. |
| `api/src/plataforma/auditoria/` | Bitácora encadenada por hash y logs de acceso JSONL. |
| `api/src/plataforma/db/` | Drizzle, conexión, migrador, integridad, respaldos, transacciones y listados. |
| `api/src/modulos/<modulo>/` | `dominio.js`, `casos-de-uso.js`, `repositorio.js`, `esquemas.js`, `rutas.js`. |
| `api/drizzle/principal/` y `api/drizzle/sesiones/` | Migraciones SQL numeradas de `inventario.db` y `sesiones.db`. |
| `api/test/` | Pruebas unitarias y de integración con `node --test`. |
| [`api/GUIA-PRUEBAS.md`](api/GUIA-PRUEBAS.md) | Guía API-only: comandos, variables, compose de pruebas, orden y gotchas. |
| `api/Dockerfile`, `api/docker-compose.*.yml` | Imagen base fijada por digest y perfiles dev/test/prod. |

## Persistencia

Todo lo persistente vive bajo `DATA_DIR` (`/data` en Docker, volumen `inventario-data`):

- `inventario.db`: base operativa; la auditoría está en la misma base y transacción.
- `sesiones/sesiones.db`: sesiones y tokens opacos (solo el hash SHA-256).
- `uploads/`: archivos subidos; `uploads-backups/`: copias del ZIP de imágenes.
- `logs/`: logs JSONL diarios; `backups/`: copias de la base.
- `install-token`: token de instalación de un solo uso.
- `.secreto-firma` y `.env.auth`: clave HMAC y secreto de recuperación; nunca se versionan ni viajan en la imagen.

`docker compose down` conserva el volumen; `down -v` lo elimina. La restauración es manual y se valida con C03 antes de abrir la base.

## Configuración

La plantilla de variables es [`api/example.txt`](api/example.txt); la configuración se valida en `api/src/config/index.js` y una variable inválida detiene el arranque. El perfil on-premise y el perfil servidor (proxy inverso, TLS, `TRUST_PROXY`, `CORS_ORIGENES`, cookies `Secure`) están documentados en [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md). Los secretos los genera la API si faltan y los guarda bajo `/data`.

| Variable | Referencia | Fuente |
| --- | --- | --- |
| `NODE_ENV` | `development`, `test` o `production` | [`api/example.txt`](api/example.txt), [`api/docker-compose.test.yml`](api/docker-compose.test.yml) |
| `HOST`, `PORT` | `127.0.0.1`, `8080`; Docker publica `127.0.0.1:8080` | [`api/example.txt`](api/example.txt), [`api/docker-compose.prod.yml`](api/docker-compose.prod.yml) |
| `DATA_DIR` | `/data` en Docker | [`api/example.txt`](api/example.txt) |
| `SECRETO_FIRMA` | vacío: la API lo genera y persiste | [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md) |
| `INSTALL_TOKEN` | solo pruebas; rechazado en producción | [`api/docker-compose.test.yml`](api/docker-compose.test.yml), [`api/example.txt`](api/example.txt) |
| `TRUST_PROXY`, `CORS_ORIGENES` | vacíos por defecto; proxy y orígenes exactos validados | [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md) |
| `LIMITE_GLOBAL_POR_MINUTO`, `LIMITE_AUTH_POR_MINUTO` | `600` y `30`; `100000` en pruebas | [`api/example.txt`](api/example.txt), [`api/docker-compose.test.yml`](api/docker-compose.test.yml) |

| Documento | Para qué sirve |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Contrato vigente: C1–C6, stack fijado, capas, seguridad y reglas de ejecución. |
| [`AGENTS.md`](AGENTS.md) | Instrucciones operativas para agentes y convenciones del repositorio. |
| [`INSTALACION-SERVIDOR.md`](INSTALACION-SERVIDOR.md) | Instalación on-premise, token de instalación y respaldos. |
| [`INSTRUCCIONES_DESPLIEGUE_LINUX.md`](INSTRUCCIONES_DESPLIEGUE_LINUX.md) | Despliegue manual en Linux con `api/docker-compose.prod.yml`. |
| [`api/GUIA-PORT.md`](api/GUIA-PORT.md) | Guía práctica de la implementación: arranque, módulos y decisiones aplicadas. |
| [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md) | Variables, secretos, proxy inverso y operación en servidor. |
| [`ROADMAP.md`](ROADMAP.md) | Contratos de datos pendientes o presentes, por fase. |
| [`HANDOFF.md`](HANDOFF.md) | Mapa rápido de módulos, invariantes y gotchas. |
| [`docs/diseno-port.md`](docs/diseno-port.md) | Registro histórico del diseño del port; no es la fuente operativa del contrato. |

## Módulos de la API

- **Personas y RRHH:** `empleados`, `contratos`, `catalogos-prestaciones`, `minutas`, `entregas`.
- **Inventario y compras:** `inventario`, `asignaciones`, `devoluciones`, `ordenes-compra`, `compras`, `proveedores`, `importacion`, `reportes`.
- **Proyectos:** `proyectos`, `detalle-proyecto`, `gastos-proyecto`.
- **Plataforma:** `auth`, `usuarios`, `instalacion`, `respaldo`, `auditoria`, `busqueda`, `dashboard`, `historial`, `sistema`.

Todas las rutas se registran con `ruta()` (`acceso`, `entrada`, `salida`), los listados usan `{contenido,pagina,tamano,total,totalPaginas}` con `tamano` máximo 100, el dinero viaja en centavos enteros y los documentos de negocio se anulan en vez de borrarse. Los cambios se notifican por SSE dentro de la transacción correspondiente (C16).
