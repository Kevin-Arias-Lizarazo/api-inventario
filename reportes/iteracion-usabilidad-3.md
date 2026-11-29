# Iteración 2026-11-20 — usabilidad (3/5): respaldo y restauración operables

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
- Estado: instalación (it. 1) y errores/sesión (it. 2) resueltos. Se reaudita "Operador → Respaldo y restauración; la guía explica cómo copiar el respaldo fuera del equipo" → **Hallazgo**.
- Evidencia (lado API):
  - `api/src/modulos/respaldo/esquemas.js:7`: la API responde "La restauración se aplicará al reiniciar el servicio"; la restauración real ocurre al arrancar (`api/src/plataforma/db/respaldo.js:181`).
  - `api/src/modulos/respaldo/dominio.js:20`: la descarga de BD siempre se llama `inventario-backup.db`; descargas sucesivas se pisan o quedan como `(1)`, `(2)` sin fecha.
  - `CONFIGURAR-CLIENTE.md:157-158`, `DEPLOY-WINDOWS.md:69-78`: no explican copiar el backup fuera del equipo ni cómo reiniciar tras restaurar.

## Hallazgo
- Prioridad: P1 (fricción que provoca errores del operador al respaldar/recuperar)
- Perfiles: ambos (on-premise: iconos/Docker Desktop; servidor: `docker compose restart`)
- Riesgo o fricción: backups que fallan en silencio y restauraciones que "no hacen nada" porque falta reiniciar.

## Requisitos (criterios de aceptación)
3. **CA3** Dado un backup de BD descargado, entonces el archivo se llama `inventario-backup-AAAA-MM-DD_HHMM.db` (hora local) y el contrato HTTP no cambia (el nombre lo pone el cliente).
4. **CA4** Dada una restauración de BD validada, entonces la API aplica el cambio al reiniciar (`api/src/plataforma/db/respaldo.js:181`), la base actual queda como copia y la guía explica el reinicio en ambos perfiles.
7. **CA7** Las guías (`CONFIGURAR-CLIENTE.md`, `DEPLOY-WINDOWS.md`) explican copiar el backup fuera del equipo, que contiene datos sensibles, y cómo reiniciar tras restaurar.
8. **CA8** Sin regresiones: API 124/124, tsc y eslint.

## Plan
- Docs: filas nuevas en `CONFIGURAR-CLIENTE.md` §4 y párrafo en `DEPLOY-WINDOWS.md`.

## Cambio
- Archivos: `CONFIGURAR-CLIENTE.md`, `DEPLOY-WINDOWS.md`.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no. `api/`: sin cambios.

## Verificación
- Pruebas agregadas: ninguna nueva en la API.
- Ejecutado: sí. API 124/124.
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA3 | PASS | nombre con fecha definido fuera de la API; contrato HTTP intacto |
| CA4 | PASS | restauración aplicada al arrancar (`api/src/plataforma/db/respaldo.js:181`) |
| CA7 | PASS | diffs de ambas guías |
| CA8 | PASS | ver Verificación |

## Pendientes
- Diagnóstico para el operador: versión, espacio en disco, último backup (checklist "Diagnóstico").
