# Iteración 2026-11-20 — usabilidad (4/5): diagnóstico para el operador

## Investigación
- Estado: instalación, errores/sesión y respaldo resueltos (it. 1-3). Se reaudita "Operador → Diagnóstico: endpoint o página de estado (versión, espacio en disco, último respaldo) sin exponer secretos" → **Hallazgo**.
- Evidencia:
  - `rg "/api/sistema|/api/salud|/api/version" api/src` → sin resultados: no hay forma de ver versión, disco ni último backup sin terminal.
  - `api/src/modulos/respaldo/casos-de-uso.js:63-75`: cada "Descargar backup" deja una copia en `/data/backups` que nunca se borra → el disco se llena en silencio en equipos chicos (`DEPLOY-WINDOWS.md` apunta a máquinas de bajos recursos).
  - `api/src/main.js:105-111`: el resultado de aplicar una restauración pendiente (aplicada o descartada con motivo) solo va al log; el operador que reinició no sabe si funcionó.
  - `frontend/src/pages/Mantenimiento.jsx` (tras it. 3): no muestra cuándo fue el último backup.

## Hallazgo
- Prioridad: P1 (operador: disco lleno, backups olvidados y restauraciones fallidas pasan desapercibidos)
- Perfiles: ambos (mismo endpoint; en servidor queda detrás de la sesión y del proxy)
- Riesgo o fricción: problemas de mantenimiento invisibles hasta que causan pérdida de datos o caída.

## Requisitos (criterios de aceptación)
1. **CA1** Dado un ADMIN (o ROOT), cuando llama `GET /api/sistema/estado`, entonces recibe `version`, `iniciadoEn`, `segundosEncendido`, `instalacionPendiente`, `restauracionPendiente`, `ultimaRestauracion`, `baseDatosBytes`, `disco`, `backups{cantidad,bytes,ultimo}` y `avisos[]`.
2. **CA2** Dado un usuario sin sesión, entonces 401; dado un rol distinto de ADMIN/ROOT, la ruta lo rechaza (`acceso.roles = ['ADMIN','ROOT']`).
3. **CA3** La respuesta no contiene rutas del sistema de archivos, secretos ni tokens.
4. **CA4** Avisos accionables en español: sin backups; último backup ≥ 7 días; disco libre < 1 GB o < 10 %; restauración pendiente de reinicio; última restauración no aplicada (con motivo). Sistema sano → sin avisos. Disco desconocido → sin aviso de disco.
5. **CA5** Las copias de seguridad previas a una restauración (`antes-de-restaurar-*.db`) no cuentan como backups; un directorio de backups inexistente no es un error.
6. **CA6** Mantenimiento muestra "Estado del sistema" con estados de carga y error (con Reintentar) y se actualiza tras cada acción de backup/restauración.
7. **CA7** Contrato HTTP existente sin cambios (endpoint nuevo y aditivo, declarado con `ruta()`, `acceso`, `entrada`, `salida`), arquitectura de capas respetada (eslint), `// @ts-check`, sin enums, sin dependencias nuevas.
8. **CA8** Sin regresiones: API, tsc, eslint, oxlint y build sin empeorar (el bundle principal no supera la línea base).

## Plan
- Módulo nuevo `api/src/modulos/sistema/` (`dominio.js` reglas puras de avisos; `casos-de-uso.js` con puertos; `repositorio.js` con `node:fs` `statfs`/`readdir`/`stat`; `esquemas.js`; `rutas.js`).
- `api/src/main.js`: 4 importaciones + un bloque de cableado (aditivo, al final de los registros para facilitar la fusión).
- `frontend/src/pages/Mantenimiento.jsx`: panel de estado. `frontend/src/index.css`: `.estado-sistema`.
- `frontend/src/App.jsx`: carga diferida (`React.lazy`) de pantallas de administración e instalación; el panel nuevo hacía pasar el bundle de 500 kB y aparecía un aviso de Vite que no estaba en la línea base.
- Docs: `CONFIGURAR-CLIENTE.md` §4, `docs/diseno-port.md` (anexo de endpoints).

## Cambio
- Archivos `api/`: `src/modulos/sistema/{dominio,casos-de-uso,repositorio,esquemas,rutas}.js` (nuevos), `src/main.js` (aditivo), `test/usabilidad.test.js`.
- Archivos frontend: `src/pages/Mantenimiento.jsx`, `src/App.jsx`, `src/index.css`.
- Docs: `CONFIGURAR-CLIENTE.md`, `docs/diseno-port.md`.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no (endpoint nuevo aditivo `GET /api/sistema/estado`).

## Verificación
- Pruebas agregadas: 5 en `api/test/usabilidad.test.js` (avisos, repositorio sobre archivos reales en un directorio temporal, salida validada con el esquema Zod y sin rutas, acceso de la ruta).
- Ejecutado: sí. API 129/129, tsc 0, eslint 0; frontend oxlint 0, `npm test` 8/8, build OK sin avisos (bundle principal 463,78 kB vs 490,99 kB base).
- Prueba de humo real: API arrancada con Node local en un directorio temporal → instalación con token, login admin, `GET /api/sistema/estado` 200 con aviso "Todavía no hay ningún backup…"; tras `GET /api/backup` el aviso desaparece y `backups.ultimo` se llena; sin sesión → 401.
- No verificado en Docker (no disponible): `statfs` bajo `--permission` con `--allow-fs-read=/data` debería funcionar; si no, `disco` vale `null` y la pantalla muestra "No disponible" (degradación controlada).
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA1 | PASS | prueba de humo + prueba "output matches the HTTP schema" |
| CA2 | PASS | humo: sin sesión 401; prueba "restricted to ADMIN and ROOT" |
| CA3 | PASS | prueba "exposes no paths or secrets"; solo nombres de archivo de backup |
| CA4 | PASS | pruebas "diagnostics notices" |
| CA5 | PASS | prueba "repository reads real files" |
| CA6 | PASS (inspección + build) | `EstadoSistema` con `Cargando`/error/Reintentar; `cargarEstado()` en `finally` de `ejecutar` |
| CA7 | PASS | eslint de capas 0 errores; tsc 0 |
| CA8 | PASS | ver Verificación |

## Hallazgo nuevo (para la iteración 5)
- `.gitignore:12` (`sesiones/`) ignora también `api/drizzle/sesiones/`: la migración `0000_sesiones.sql` no está en git y una copia limpia del repositorio no arranca (`ENOENT … drizzle\sesiones`). Para la prueba de humo se copió el archivo localmente (ignorado, no incluido en este commit).
