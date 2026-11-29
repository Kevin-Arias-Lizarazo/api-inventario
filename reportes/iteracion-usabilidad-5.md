# Iteración 2026-11-20 — usabilidad (5/5): arranque desde una copia limpia y errores de arranque accionables

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
- Estado: instalación, errores/sesión, respaldo y diagnóstico resueltos (it. 1-4). Se reaudita "Operador → Actualizar versión sin perder datos: migraciones automáticas al arrancar" y "La config inválida detiene el arranque con un mensaje accionable (sin volcar secretos)".
- Evidencia:
  - `.gitignore:12` (`sesiones/`, pensado para la carpeta de sesiones en tiempo de ejecución) ignora también `api/drizzle/sesiones/`. `git ls-files api/drizzle` solo lista `principal/`. Una copia limpia (clon, worktree, carpeta copiada desde git) no arranca: `ENOENT: no such file or directory, scandir '…\api\drizzle\sesiones'` en `api/src/plataforma/db/migrador.js:22`, llamado desde `api/src/main.js:121`. Reproducido en esta rama durante la prueba de humo de la iteración 4. La imagen Docker copia `drizzle` desde el árbol de trabajo (`api/Dockerfile`: `COPY drizzle ./drizzle`), así que una instalación hecha desde git falla al arrancar → **P1 operador** (instalar/actualizar imposible sin saber por qué).
  - `api/src/main.js:600-603` (antes): cualquier fallo de arranque imprime solo la traza en inglés.
  - `api/src/config/index.js:73-77` (antes): `Invalid configuration: SECRETO_FIRMA: Invalid input: expected string, received undefined` no dice qué hacer ni dónde.
  - `api/src/main.js` (antes): un error de `listen` (puerto en uso) se emite como evento y no pasa por el `catch` de `iniciar()`.

## Hallazgo
- Prioridad: P1 (fricción que impide instalar o actualizar)
- Perfiles: ambos
- Riesgo o fricción: el servidor no arranca desde una copia limpia y los errores de arranque no son accionables para un operador no técnico.

## Requisitos (criterios de aceptación)
1. **CA1** Dada una copia limpia del repositorio, entonces `api/drizzle/sesiones/0000_sesiones.sql` está versionado, y `sesiones/` en cualquier otra ruta sigue ignorado.
2. **CA2** Una prueba falla si alguna de las carpetas de migraciones (`principal`, `sesiones`) queda sin `.sql`.
3. **CA3** Dada una configuración inválida, el error mantiene el prefijo `Invalid configuration` (lo buscan la guía y el script), nombra cada variable con una línea en español de cómo corregirla y remite a `api/.env` / `api/example.txt`.
4. **CA4** El error de configuración nunca incluye el valor recibido (p. ej. un `SECRETO_FIRMA` corto).
5. **CA5** Dado cualquier fallo de arranque (configuración, migraciones faltantes, permisos en `/data`, disco lleno, puerto en uso, otro), la primera línea en el log empieza con "El servidor no arrancó:" y dice qué hacer; la traza original sigue debajo para soporte.
6. **CA6** Un puerto en uso termina el proceso con ese mensaje (antes quedaba como excepción no controlada).
7. **CA7** Sin cambios de contrato ni de controles: la validación Zod sigue siendo la misma (mismas reglas, mismo rechazo de `INSTALL_TOKEN` en producción).
8. **CA8** Sin regresiones: API, tsc y eslint.

## Plan
- `.gitignore`: negación `!api/drizzle/sesiones/` y versionar `api/drizzle/sesiones/0000_sesiones.sql` (el mismo archivo con el que se probó la API en la it. 4).
- `api/src/config/index.js`: mapa `AYUDA` y líneas de ayuda en el mensaje (sin tocar el esquema `Entorno`, para fusionar fácil con la rama de seguridad).
- `api/src/plataforma/arranque.js` (nuevo): `explicarErrorArranque(err)`.
- `api/src/main.js`: usarlo en el `catch` final y en `servidor.on('error')`.
- `api/test/usabilidad.test.js`: 3 pruebas. Doc: fila de problemas en `CONFIGURAR-CLIENTE.md`.

## Cambio
- Archivos: `.gitignore`, `api/drizzle/sesiones/0000_sesiones.sql` (ahora versionado), `api/src/config/index.js`, `api/src/plataforma/arranque.js` (nuevo), `api/src/main.js`, `api/test/usabilidad.test.js`, `CONFIGURAR-CLIENTE.md`.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no.

## Verificación
- Pruebas agregadas: 3 en `api/test/usabilidad.test.js`.
- Ejecutado: sí. API 132/132, tsc 0, eslint 0.
- Manual: `node src/main.js` sin `SECRETO_FIRMA` → "El servidor no arrancó: la configuración es inválida…" + línea de ayuda; con el puerto ocupado → "El servidor no arrancó: el puerto ya está en uso…" y salida del proceso.
- `git check-ignore`: `sesiones/x`, `api/data/sesiones/x`, `backend/sesiones/x` siguen ignorados; `api/drizzle/sesiones/0000_sesiones.sql` ya no.
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA1 | PASS | `git check-ignore` + `git ls-files api/drizzle/sesiones` |
| CA2 | PASS | prueba "both migration folders exist" |
| CA3 | PASS | prueba "config errors name the variable…" + ejecución manual |
| CA4 | PASS | misma prueba (`!e.message.includes(secretoCorto)`) |
| CA5 | PASS | prueba "startup failures get one actionable Spanish line" + manual |
| CA6 | PASS | manual con puerto 18081 ocupado |
| CA7 | PASS | esquema `Entorno` intacto; prueba con `INSTALL_TOKEN` en producción sigue fallando |
| CA8 | PASS | ver Verificación |

## Pendientes
- Docker no se ejecutó en ninguna iteración: falta validar `scripts/Instalar-Api.ps1` y `statfs` bajo `--permission` en el contenedor real.
- `CONFIGURAR-CLIENTE.md` sigue describiendo las opciones A/B del backend Java; cuando se haga el corte, la opción C debería pasar a ser la principal.
- Los iconos `Inventario - Iniciar/Detener` usan `docker-compose.prod.yml` de la raíz (Java); faltan equivalentes para `api/docker-compose.prod.yml`.
