# Scripts heredados de `api-inventario` (histórico, no operativo como ruta de arranque)

> **Aviso de archivo histórico.** Los 25 archivos de esta carpeta (2 `.bat`, 11 `.ps1`, 7 `.mjs`, 4 `.sh` y 1 `.sql`) preceden al flujo Docker-only y se conservan tal como estaban. **No son operativos como ruta de arranque ni de despliegue**: el arranque es siempre manual con los compose de `api/` y los comandos vigentes están en [`../../docs/api-inventario/GUIA-PRUEBAS.md`](../../docs/api-inventario/GUIA-PRUEBAS.md) y [`../../docs/api-inventario/DESPLIEGUE.md`](../../docs/api-inventario/DESPLIEGUE.md). Las reglas están en [`../../docs/api-inventario/reglas.md`](../../docs/api-inventario/reglas.md).
>
> Según el plan [`../../PLAN-MEJORAS-SKILLS.md`](../../PLAN-MEJORAS-SKILLS.md), conservar el historial con aviso no operativo es la decisión por defecto: archivar o eliminar estos scripts es una decisión del dueño que sigue pendiente, y esta carpeta no se borra por iniciativa propia.

## Excepción vigente: las suites de contrato HTTP

Cuatro archivos `.mjs` **sí se ejecutan** en el compose de pruebas, montados en solo lectura por `api/docker-compose.test.yml` (servicio `pruebas`, antes `node --test test/`): `test-auth.mjs`, `test-api.mjs`, `test-sse.mjs` y `test-listados.mjs`. Su orden y variables están en [`../../docs/api-inventario/GUIA-PRUEBAS.md`](../../docs/api-inventario/GUIA-PRUEBAS.md) §3; `test-react-api.mjs` y `test-prestaciones.mjs` quedan excluidos porque importan el cliente HTTP.

## Qué hay aquí

| Grupo | Archivos | Estado |
| --- | --- | --- |
| Inicio y detención en Windows (PowerShell y `.bat`) | `start.ps1`, `stop.ps1`, `Iniciar-Inventario.bat`, `Detener-Inventario.bat`, `load-y-levanta.ps1`, `Instalar-Accesos.ps1`, `Instalar-Api.ps1`, `install.ps1` | Histórico; quedan sustituidos por `api/docker-compose.dev.yml` y `docker-compose.prod.yml`. |
| Inicio y detención en shell | `start.sh`, `stop.sh`, `install.sh` | Histórico; el compose es la ruta vigente. |
| Construcción, despliegue y verificación | `build.ps1`, `deploy.ps1`, `export-imagen.ps1`, `verify-deploy.ps1`, `verify-deploy.sh`, `run-tests.ps1` | Histórico; ver [`../../docs/api-inventario/DESPLIEGUE.md`](../../docs/api-inventario/DESPLIEGUE.md). |
| Suites HTTP de contrato | `test-auth.mjs`, `test-api.mjs`, `test-sse.mjs`, `test-listados.mjs`, `auth-lib.mjs`, `test-react-api.mjs`, `test-prestaciones.mjs` | Las cuatro primeras, vigentes dentro del compose de pruebas; el resto, histórico o excluido del flujo API-only. |
| Utilidad de datos | `limpiar_duplicados.sql` | Histórico; no forma parte de ninguna ruta documentada. |

Ninguno de estos archivos registra arranque automático ni cambia la regla `restart: "no"` de los compose.
