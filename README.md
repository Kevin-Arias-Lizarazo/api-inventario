# API de Inventario

API REST de Inventario: empleados, contratos y prestaciones, inventario, compras, proyectos, auditoría y respaldos. Este repositorio contiene solo la API, en `api/`; el cliente web vive en otro repositorio.

## Stack

- Node.js 26.13.0 (`engines`) y pnpm 12.16.1 (`packageManager`), JavaScript ESM con JSDoc y `tsc --checkJs` (TypeScript 6.0.3).
- Express 5.3.0, Zod 4.6.7, Drizzle ORM 0.45.4 (drizzle-kit 0.31.11) y SQLite con better-sqlite3 13.0.3.
- bcrypt 6.0.0, helmet 8.3.0, pino 10.4.0, decimal.js 10.6.0, pdfkit 0.20.2; ESLint 10.13.0.
- Docker con imagen `node:26.13.0-alpine` para desarrollo, pruebas y producción.

Versiones exactas en [`api/package.json`](api/package.json).

## Cómo levantarlo

Local, con Node.js 26.13.0 y pnpm 12.16.1:

```bash
cd api
pnpm install
pnpm dev
curl http://127.0.0.1:8080/api/instalacion/estado   # {"pendiente":true} en una base nueva
```

Con Docker, desde la raíz de este repositorio (arranque y detención siempre manuales, `restart: "no"`):

```bash
docker compose -f api/docker-compose.dev.yml up --build
docker compose -f api/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from pruebas
docker compose -f api/docker-compose.prod.yml up --build -d
docker compose -f api/docker-compose.prod.yml down
```

`docker compose down -v` borra la base, los uploads, las sesiones, los logs y los respaldos.

## Documentación

La documentación completa y las reglas están en el repositorio paraguas, en [`../docs/api-inventario/`](../docs/api-inventario/) (reglas: [`../docs/api-inventario/reglas.md`](../docs/api-inventario/reglas.md)).
