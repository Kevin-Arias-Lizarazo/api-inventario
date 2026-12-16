# Comandos, suites y limpieza del entorno de pruebas

Fuentes: `docs/api-inventario/GUIA-PRUEBAS.md`, `docs/api-inventario/reglas.md` (§0, §3.0–§3.2), `api-inventario/api/docker-compose.test.yml`, `api-inventario/api/package.json`, `api-inventario/api/test/apoyo/app-prueba.js`, `api-inventario/api/test/paginado-cobertura/apoyo.js`, `api-inventario/api/test/a7-verificacion/apoyo.js`.

## Gate de ejecución

- Sin la frase literal «puedes ejecutar» no se ejecuta nada: ni `pnpm`, ni `node`, ni `docker`, ni linters, ni migraciones.
- Leer archivos (`cat`, `grep`, `ls`) sí está permitido.

## Comandos locales (desde `api/`)

| Script | Comando real | Uso |
| --- | --- | --- |
| `pnpm start` | `node src/main.js` | Arranque sin recarga |
| `pnpm dev` | `node --watch src/main.js` | Desarrollo |
| `pnpm test` | `node --test test/` | Pruebas unitarias e integración |
| `pnpm typecheck` | `tsc --noEmit -p jsconfig.json` | Tipos sin emitir |
| `pnpm lint` | `eslint .` | Capas y reglas estáticas |
| `pnpm migraciones:generar` | `drizzle-kit generate` | SQL versionado; nunca `drizzle-kit push` |

Comprobación mínima tras `pnpm dev`: `curl http://127.0.0.1:8080/api/instalacion/estado` → `{"pendiente":true}` en base nueva.

## Compose de pruebas (desde la raíz de `api-inventario`)

```bash
docker compose -f api/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from pruebas
docker compose -f api/docker-compose.test.yml down --volumes
```

- `api`: `node src/main.js`, objetivo `dev`; `NODE_ENV=test`, `TZ=America/Bogota`, `DATA_DIR=/data`, `HOST=0.0.0.0`, `SECRETO_FIRMA` fijo, `INSTALL_TOKEN` fijo, límites `100000`. `/data` en tmpfs; **sin puertos publicados**; `restart: "no"`.
- `pruebas`: `node --test test/` y luego, en orden, `test-auth.mjs`, `test-api.mjs`, `test-sse.mjs` y `test-listados.mjs` contra `http://api:8080`; monta `../scripts:/scripts:ro`; `restart: "no"`.
- `down --volumes` tras cada corrida: borra el volumen `api-node-modules` y el tmpfs `/data`. Obligatorio después de cada corrida Docker.
- En dev/prod `/data` es un volumen con nombre y `down -v` elimina datos: no ejecutarlo si hay datos que conservar.
- `INSTALL_TOKEN` y los límites `100000` son solo de pruebas; `NODE_ENV=production` rechaza `INSTALL_TOKEN`.

## Aislamiento y contratos

- `test-auth.mjs` exige base nueva (`{"pendiente":true}`), usa `AdminTest2026` y crea usuarios; sobre una base ya usada falla.
- URL firmadas: `/archivos/*` exige `exp` y `sig` HMAC (10 min); consumir `fotoUrl`/`firmaUrl` tal cual.
- CSRF: `GET /api/auth/csrf` → `{token}`; enviar el token del cuerpo en `X-XSRF-TOKEN` (no el de la cookie); escrituras protegidas sin cabecera → 403.
- SSE: `/api/cambios/suscripcion` exige cookie HttpOnly `sse_token`; sin `proxy_buffering off` el proxy retiene eventos.

## Mundo en memoria (patrón recomendado)

- Base: `api/test/paginado-cobertura/apoyo.js` → `crearMundoPaginado()` (SQLite `:memory:` migrada con `drizzle/principal`, semilla por tabla, repositorios y casos de uso reales, puertos sustituidos solo en lo que la prueba no ejercita) e `iniciarApiPaginada()` (app real, lista las rutas `GET .../paginado` registradas).
- Lecturas y escrituras por rol: `api/test/a7-verificacion/apoyo.js` → `iniciarApiA7()` con `leer` y `escribir` (par CSRF cookie + cabecera) y tokens ADMIN/SUPERVISOR/USUARIO/LECTOR.
- App Express mínima: `api/test/apoyo/app-prueba.js` → `iniciarAppPrueba({ sesiones, registrar })`, `csrf.emitir()`; los temporales multipart van a un `mkdtemp` propio y se borran al cerrar.
- Toda prueba cierra lo que abre (`api.cerrar()` / `app.cerrar()`): servidor, base y carpeta temporal.
- Solo pedir compose cuando la prueba necesite proceso servidor, instalación con token o las suites HTTP completas.

## Registro del resultado

- Anotar los números observados en la sesión actual; las cifras de README y de la guía son históricas.
- Reportar cada comando con su resultado, el orden de suites y la confirmación de `down --volumes`.
