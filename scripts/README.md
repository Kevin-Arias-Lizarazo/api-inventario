# Suites HTTP de contrato de `api-inventario`

Esta carpeta contiene únicamente las suites que ejecuta el compose de pruebas [`../api/docker-compose.test.yml`](../api/docker-compose.test.yml) (servicio `pruebas`, montadas en `/scripts` como solo lectura), junto con la biblioteca compartida que estas importan.

| Archivo | Propósito |
| --- | --- |
| `test-auth.mjs` | Instalación inicial, sesión y autenticación. Exige una base nueva (`{"pendiente":true}`), instala con `AdminTest2026` y crea usuarios. |
| `test-api.mjs` | Contrato HTTP general de la API (requiere una corrida previa de `test-auth.mjs`). |
| `test-sse.mjs` | Suscripción a cambios en tiempo real (SSE) con la cookie `sse_token`. |
| `test-listados.mjs` | Listados paginados y filtrables: valores por defecto, búsqueda `q`, filtros combinados y filtro `estado`. |
| `auth-lib.mjs` | Utilidades compartidas por las suites: inicio de sesión, cookies, CSRF y cabeceras autenticadas. |

Orden de ejecución y variables: [`../../docs/api-inventario/GUIA-PRUEBAS.md`](../../docs/api-inventario/GUIA-PRUEBAS.md).

Ninguno de estos archivos registra arranque automático ni modifica la regla `restart: "no"` de los compose.
