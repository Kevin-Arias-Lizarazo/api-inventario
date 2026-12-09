# Guía de desarrollo y pruebas de la API

La ruta API-only se ejecuta sin el cliente web: Node.js 26.13.0 y pnpm 12.16.1 para el desarrollo local, o el compose de pruebas para una base efímera. Esta guía fija comandos, variables y orden de ejecución; el contrato normativo es [`../CLAUDE.md`](../CLAUDE.md).

## 1. Ruta local

Desde la raíz del repositorio:

```bash
cd api
pnpm install
pnpm dev
```

Comprobación mínima en otra terminal:

```bash
curl http://127.0.0.1:8080/api/instalacion/estado
# {"pendiente":true} en una base nueva
```

Los scripts están en [`package.json`](package.json) y se ejecutan desde `api/`:

| Script | Comando real | Uso |
| --- | --- | --- |
| `pnpm start` | `node src/main.js` | Arranque sin recarga. |
| `pnpm dev` | `node --watch src/main.js` | Desarrollo con recarga. |
| `pnpm test` | `node --test test/` | Pruebas unitarias y de integración. |
| `pnpm typecheck` | `tsc --noEmit -p jsconfig.json` | Comprobación de tipos sin emitir JS. |
| `pnpm lint` | `eslint .` | Reglas estáticas. |
| `pnpm migraciones:generar` | `drizzle-kit generate` | SQL versionado; nunca `drizzle-kit push`. |

## 2. Pruebas unitarias y de contrato

La verificación local mínima es:

```bash
cd api
pnpm test
pnpm typecheck
pnpm lint
```

`pnpm test` cubre `api/test/`. Las suites HTTP de contrato viven en `../scripts/` y se ejecutan dentro del compose de pruebas. La cifra `250/250` registrada en el [`README`](../README.md) corresponde a una ejecución anterior: no es el resultado de leer la documentación.

## 3. Entorno Docker de pruebas

Desde la raíz del repositorio, con un solo comando:

```bash
docker compose -f api/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from pruebas
```

| Servicio | Función | Variables | Montajes | Puertos |
| --- | --- | --- | --- | --- |
| `api` | `node src/main.js`, objetivo `dev` | `NODE_ENV=test`, `TZ=America/Bogota`, `DATA_DIR=/data`, `PORT=8080`, `HOST=0.0.0.0`, `SECRETO_FIRMA` fijo, `INSTALL_TOKEN` fijo, límites `100000` | `./:/app`, volumen `api-node-modules:/app/node_modules`, tmpfs `/data` | Ninguno: **no publica puerto al host** |
| `pruebas` | `node --test test/` y cuatro suites HTTP contra `http://api:8080` | `INSTALL_TOKEN` igual al de `api` | `./:/app`, volumen `api-node-modules:/app/node_modules`, `../scripts:/scripts:ro` | Ninguno: usa la red interna de Compose |

El servicio `pruebas` ejecuta, en orden, `/scripts/test-api.mjs`, `/scripts/test-auth.mjs`, `/scripts/test-sse.mjs` y `/scripts/test-listados.mjs`. Ambos servicios declaran `restart: "no"`.

`/data` es tmpfs: cada `up` empieza con base, sesiones, uploads, logs y secretos vacíos, y todo desaparece al detener el entorno. En los perfiles dev y prod, en cambio, el puerto se publica en `127.0.0.1:8080` y `/data` es un volumen con nombre; `docker compose down -v` elimina ese volumen.

## 4. Variables de entorno

Fuentes: [`docker-compose.test.yml`](docker-compose.test.yml), [`example.txt`](example.txt) y [`DESPLIEGUE.md`](DESPLIEGUE.md). `—` significa que el compose de pruebas no la fija; no implica que falte un valor por defecto en la API.

| Variable | Valor en pruebas | Valor de despliegue | Ámbito |
| --- | --- | --- | --- |
| `NODE_ENV` | `test` | `development` o `production` | ambos |
| `PORT` | `8080` | `8080` | ambos |
| `HOST` | `0.0.0.0` solo dentro del contenedor | `127.0.0.1` fuera de Docker; `0.0.0.0` en compose | ambos |
| `TZ` | `America/Bogota` | `America/Bogota` | ambos |
| `DATA_DIR` | `/data` en tmpfs | `/data` en volumen `inventario-data` | ambos |
| `SECRETO_FIRMA` | valor fijo de pruebas | vacío: se genera en `/data/.secreto-firma` | ambos |
| `SECRETO_FIRMA_FILE` | — | ruta relativa a `DATA_DIR`; normalmente vacía | despliegue |
| `INSTALL_TOKEN` | valor fijo; también lo recibe `pruebas` | **rechazado en producción** | **solo pruebas** |
| `LIMITE_GLOBAL_POR_MINUTO` | `100000` | `600` | ambos |
| `LIMITE_AUTH_POR_MINUTO` | `100000` | `30` | ambos |
| `AUTH_RECOVERY_SECRET` | — | vacío: se genera en la instalación | despliegue |
| `CORS_ORIGENES` | — | vacío o orígenes exactos; nunca `*` | despliegue |
| `TRUST_PROXY` | — | IP, CIDR o `loopback` del proxy; vacío lo desactiva | despliegue |
| `SPA_DIR` | — | opcional; carpeta con `index.html` | despliegue |
| `PASSWORD_MIN` | — | `8` (rango `8..72`) | despliegue |
| `LOG_NIVEL` | — | `info` | despliegue |
| `LOG_RETENCION_DIAS` | — | `90` días | despliegue |
| `APP_UPLOADS_DIR` | — | `uploads`, bajo `DATA_DIR` | despliegue |
| `APP_BACKUPS_DIR` | — | `backups`, bajo `DATA_DIR` | despliegue |
| `APP_UPLOADS_BACKUPS_DIR` | — | `uploads-backups`, bajo `DATA_DIR` | despliegue |

## 5. Orden y aislamiento de datos

`scripts/test-auth.mjs` exige una base nueva: comprueba que `GET /api/instalacion/estado` devuelva `{"pendiente":true}`, completa la instalación con `rootPassword` y `adminPassword` iguales a `AdminTest2026`, y luego crea usuarios y cambia claves. Si la base ya tiene root, la suite falla. El compose cumple esto porque `/data` es tmpfs; al ejecutar los scripts a mano, use un `DATA_DIR` nuevo o reinicie el compose. No reutilice una base de desarrollo o producción.

El orden del compose (`test-api`, `test-auth`, `test-sse`, `test-listados`) es el soportado. `test-auth` modifica usuarios y credenciales, por lo que no debe ejecutarse sobre una base ya usada; las suites HTTP comparten el token de instalación y el endpoint `http://api:8080` de la red interna.

Tres contratos explican la mayoría de los fallos aparentes:

- **URL firmadas**: `/archivos/*` exige `exp` y `sig` HMAC con caducidad de 10 minutos. La API devuelve `fotoUrl` y `firmaUrl` ya firmadas; consúmalas tal cual y nunca las reconstruya desde la ruta de almacenamiento.
- **CSRF**: `GET /api/auth/csrf` devuelve `{ "token": "..." }`. Envie el valor del cuerpo en la cabecera `X-XSRF-TOKEN`, no el valor de la cookie. Las escrituras protegidas sin esa cabecera responden `403`.
- **SSE**: `/api/cambios/suscripcion` exige la cookie HttpOnly `sse_token` emitida en login o renovación. Detrás de nginx, `proxy_buffering off` es obligatorio; el stream se cierra si la sesión se revoca o expira.

## 6. Gotchas

- `INSTALL_TOKEN` solo existe para automatizar la instalación en pruebas; el arranque con `NODE_ENV=production` lo rechaza.
- El `SECRETO_FIRMA` fijo y los límites de `100000` son valores de prueba; no los copie a un despliegue.
- Las URL firmadas caducan en 10 minutos y no se reutilizan entre ejecuciones del compose.
- La cabecera CSRF es el token del cuerpo JSON de `/api/auth/csrf`, no el de la cookie.
- `sse_token` viaja como cookie; sin `proxy_buffering off`, un proxy puede retener los eventos.
- `docker compose down -v` borra base, uploads, sesiones, logs y backups. El compose de pruebas no publica puerto en el host.
- Las migraciones SQL requieren LF (`.gitattributes`); use `pnpm migraciones:generar`, nunca `drizzle-kit push`.
- Quedan fuera del flujo API-only `../scripts/run-tests.ps1`, `../scripts/test-react-api.mjs` y `../scripts/test-prestaciones.mjs`: son heredados o importan el cliente HTTP de otro repositorio. No se editan ni se eliminan en esta guía.
- [`GUIA-PORT.md`](GUIA-PORT.md) es un registro histórico de implementación; su tabla de estado no define el contrato vigente.

## 7. Checklist

- [ ] Node.js 26.13.0 y pnpm 12.16.1 disponibles; `pnpm install` completado en `api/`.
- [ ] `pnpm test`, `pnpm typecheck` y `pnpm lint` ejecutados en la sesión actual.
- [ ] Compose de pruebas lanzado desde la raíz con el comando exacto de la sección 3.
- [ ] `GET /api/instalacion/estado` devuelve `{"pendiente":true}` antes de `test-auth.mjs`.
- [ ] Suites HTTP ejecutadas en el orden del compose y contra `http://api:8080`.
- [ ] Sin puerto publicado en el host durante las pruebas; `/data` tratado como efímero.
- [ ] Sin `INSTALL_TOKEN`, secretos de ejemplo ni límites de prueba en producción.
- [ ] Migraciones generadas con `drizzle-kit generate` y confirmadas con LF.

Referencias: [`README`](../README.md), [`CLAUDE.md`](../CLAUDE.md), [`DESPLIEGUE.md`](DESPLIEGUE.md), [`GUIA-PORT.md`](GUIA-PORT.md) y [registros históricos](../reportes/README.md).
