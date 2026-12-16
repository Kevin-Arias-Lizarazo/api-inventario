---
name: entorno-pruebas-api
description: "Trigger: pnpm test, typecheck, lint, compose de pruebas, suites HTTP. Ejecuta y ordena la verificación de la API de Inventario y registra el resultado."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando haya que ejecutar o documentar la verificación de la API de Inventario: `pnpm test`, `pnpm typecheck`, `pnpm lint`, el compose `api/docker-compose.test.yml`, las suites HTTP de `api-inventario/scripts/`, o escribir una prueba HTTP que no necesite Docker. Si la tarea es de contrato de listados o de capas del módulo, cargar además `contrato-api-y-paginacion` o `modulo-api-drizzle`.

## Hard Rules

- `../../../../docs/api-inventario/reglas.md` (§0, §3.0, §3.1, §3.2) y `../../../../docs/api-inventario/GUIA-PRUEBAS.md` mandan sobre esta skill.
- **Gate «puedes ejecutar»**: sin esa frase literal solo se leen archivos y se documentan comandos; no se ejecuta `pnpm`, `node`, `docker`, pruebas, migraciones ni linters.
- Orden mínimo antes de cerrar un cambio: `pnpm test` → `pnpm typecheck` → `pnpm lint`, desde `api/`.
- Compose de pruebas, siempre desde la raíz de `api-inventario`, con el comando exacto de la sección 3 de `GUIA-PRUEBAS.md`. **No publica puerto al host**.
- **Arranque y detención manuales**: nunca registrar arranque automático; todo compose declara `restart: "no"`.
- Después de cada corrida Docker: `docker compose -f api/docker-compose.test.yml down --volumes`.
- `/data` es tmpfs en el compose de pruebas: cada `up` empieza con base, sesiones, uploads, logs y secretos vacíos. `test-auth.mjs` exige base nueva (`{"pendiente":true}`), instala con `AdminTest2026` y falla si ya hay root. Nunca usar una base de desarrollo o producción para las suites.
- Orden de suites del compose: `node --test test/` → `test-auth.mjs` → `test-api.mjs` → `test-sse.mjs` → `test-listados.mjs`, contra `http://api:8080` en la red interna.
- Contratos que explican casi todo fallo aparente: URL firmadas `/archivos/*` (consume `fotoUrl`/`firmaUrl` tal cual, caducan en 10 min), CSRF (cabecera `X-XSRF-TOKEN` con el token del **cuerpo** de `GET /api/auth/csrf`, no el de la cookie) y SSE (cookie HttpOnly `sse_token` de login/renovación; detrás de proxy exige `proxy_buffering off`).
- Antes de la corrida, verificación de vulnerabilidades (§3.0 de `reglas.md`): reutilizar el reporte de menos de 24 h para el mismo `pnpm-lock.yaml` e imagen; nunca `pnpm audit --fix`; nunca `drizzle-kit push`; nunca dependencias nuevas.
- **Patrón recomendado para pruebas nuevas: mundo en memoria, sin Docker.** Usar `api/test/paginado-cobertura/apoyo.js` (SQLite `:memory:` migrado con `drizzle/principal` y sembrado, repositorios y casos de uso reales, app Express real vía `api/test/apoyo/app-prueba.js`) y `api/test/a7-verificacion/apoyo.js` (añade CSRF y una sesión por rol) antes que levantar el compose. Solo pedir compose cuando la prueba necesite el proceso servidor, el token de instalación o las suites HTTP completas.

## Decision Gates

| Necesito | Uso |
|---|---|
| Unidad o integración HTTP sin Docker | `node --test test/<caso>/` con el mundo en memoria; entra en `pnpm test` |
| Contrato HTTP completo (auth, SSE, listados, instalación) | compose de pruebas |
| Comprobar tipos (`tsc --checkJs`) | `pnpm typecheck` |
| Comprobar capas (`no-restricted-imports`) | `pnpm lint` |
| Suites que importan el cliente HTTP de otro repo | Fuera del flujo API-only: `run-tests.ps1`, `test-react-api.mjs`, `test-prestaciones.mjs`; no se editan ni se ejecutan aquí |
| Falta permiso «puedes ejecutar» | Detenerse y reportar comandos sin ejecutar |

## Execution Steps

Con «puedes ejecutar» y Node 26.13.0 / pnpm 12.16.1:

1. `cd api && pnpm install` si faltan dependencias.
2. Verificación de vulnerabilidades de `reglas.md` §3.0 (reporte vigente o nuevo en `docs/api-inventario/` del paraguas).
3. `pnpm test`, luego `pnpm typecheck`, luego `pnpm lint` (en `api/`).
4. Desde la raíz de `api-inventario`:
   `docker compose -f api/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from pruebas`
5. Al terminar, siempre: `docker compose -f api/docker-compose.test.yml down --volumes`.
6. Registrar los números observados en esta sesión (nunca las cifras históricas del README ni de la guía).

## Output Contract

Responder en español, corto:
- Cada comando ejecutado con su resultado observado (`pnpm test`: total de pruebas; `typecheck` y `lint`: errores).
- Orden de suites HTTP ejecutado y resultado de cada una.
- Confirmación de `down --volumes` tras la corrida Docker.
- Qué no se ejecutó y por qué (por ejemplo, ausencia de «puedes ejecutar»).

## References

Rutas relativas a la raíz de `api-inventario`; `references/` es de esta skill.

- `references/comandos-y-suites.md` — comandos, servicios del compose, variables de prueba, mundo en memoria y limpieza.
- `../../../../docs/api-inventario/GUIA-PRUEBAS.md` — guía de desarrollo y pruebas.
- `../../../../docs/api-inventario/reglas.md` — normas (§0, §3.0, §3.1, §3.2).
- `api/docker-compose.test.yml`, `api/package.json`, `api/test/apoyo/app-prueba.js`, `api/test/paginado-cobertura/apoyo.js`, `api/test/a7-verificacion/apoyo.js`.
