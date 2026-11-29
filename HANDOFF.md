# HANDOFF — API de Inventario

Este repositorio contiene **solo la API** en `api/`: Node.js 26.13.0, Express 5, Drizzle, SQLite. El contrato vigente es [`CLAUDE.md`](CLAUDE.md); la guía práctica de la implementación es [`api/GUIA-PORT.md`](api/GUIA-PORT.md). El cliente HTTP se mantiene en otro repositorio.

## Mapa de módulos

Cada módulo en `api/src/modulos/<modulo>/` sigue `dominio.js`, `casos-de-uso.js`, `repositorio.js`, `esquemas.js` y `rutas.js`.

| Área | Módulos |
| --- | --- |
| Personas y RRHH | `empleados`, `contratos`, `catalogos-prestaciones`, `minutas`, `entregas` |
| Inventario y compras | `inventario`, `asignaciones`, `devoluciones`, `ordenes-compra`, `compras`, `proveedores`, `importacion`, `reportes` |
| Proyectos | `proyectos`, `detalle-proyecto`, `gastos-proyecto` |
| Plataforma | `auth`, `usuarios`, `instalacion`, `respaldo`, `auditoria`, `busqueda`, `dashboard`, `historial`, `sistema` |

La composición está en `api/src/main.js`. Las migraciones versionadas están en `api/drizzle/principal/` y `api/drizzle/sesiones/`.

## Invariantes de plataforma

- Toda ruta usa `ruta()` con `acceso`, `entrada` y `salida`; segmentos estáticos antes que parámetros. El servidor no arranca si falta una declaración.
- Listados: `{contenido,pagina,tamano,total,totalPaginas}`, `tamano` máx 100, filtros y orden en SQL con lista blanca.
- Roles ROOT/ADMIN/SUPERVISOR/USUARIO/LECTOR; tokens opacos con solo SHA-256 en `sesiones.db`, refresh rotado, CSRF con token del cuerpo de `GET /api/auth/csrf` y SSE con cookie `sse_token`.
- Auditoría encadenada por hash en la misma transacción del cambio (C16 para SSE: una publicación por recurso tras el commit). Restauración validada con C03 antes de abrir la base.
- Dinero en centavos enteros (C5); compras y facturas unificadas en `/api/compras` (C6); borrados de negocio son anulaciones (C4); URLs de archivos firmadas (C1); instalación con token de un solo uso (C3).
- No hay borrado físico de usuarios: bloquear es soft-delete. No hay restauración por HTTP: se detiene el servicio y se coloca `restaurar-pendiente.db` o se extrae el ZIP sobre `uploads/`.
- La SPA es opcional: `SPA_DIR` solo se monta si existe `index.html`. El cliente se entrega de forma independiente.

## Comandos

Desde `api/`: `pnpm install`, `pnpm dev`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm migraciones:generar`. Nunca `drizzle-kit push`.

Desde la raíz:

```bash
docker compose -f api/docker-compose.dev.yml up --build
docker compose -f api/docker-compose.test.yml up --build \
  --abort-on-container-exit --exit-code-from pruebas
docker compose -f api/docker-compose.prod.yml up --build -d
docker compose -f api/docker-compose.prod.yml down
```

Última suite registrada: 250/250, `tsc` 0, `eslint` 0. Todos los compose usan `restart: "no"`. `down -v` destruye datos.

## Gotchas

- `GET /api/movimientos-*` no son endpoints muertos: alimentan las actualizaciones por SSE y las suites de contrato. No eliminarlos.
- `test-auth.mjs` exige instalación pendiente: ejecutar primero, con base fresca; crea `admin` / `AdminTest2026`. El compose de pruebas usa `/data` en tmpfs.
- `/archivos/*` devuelve URLs con `exp` y `sig`: las pruebas deben usar la URL firmada que serializa la API, no reconstruirla.
- Las suites `test-react-api.mjs` y `test-prestaciones.mjs` importan el cliente de otro repositorio; quedaron fuera del compose de pruebas de este repo.
- Root no inicia sesión: el actor operativo de respaldos es ADMIN. La regla ROOT es defensiva.
- Los esquemas de entrada aceptan `id` opcional en PUT; los clientes envían el objeto completo.
- La integridad de las migraciones depende de finales de línea LF (`*.sql text eol=lf` en `.gitattributes`).
