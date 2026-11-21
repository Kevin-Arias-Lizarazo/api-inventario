# Iteración 2026-11-20 — usabilidad (1/5): primera instalación y token de instalación

## Investigación
- Checklist (Operador): "Primer arranque: el token de instalación se encuentra fácil (log y `/data/install-token`) y la guía dice dónde" → **Hallazgo**.
- Evidencia:
  - `CONFIGURAR-CLIENTE.md` (antes del cambio, líneas 66-73 y 118-120): describe el asistente del backend Java (root/admin/secreto) y no menciona el token de instalación (C3) ni la API `api/`. Ninguna guía (`DEPLOY-WINDOWS.md`, `INSTRUCCIONES_DESPLIEGUE_LINUX.md`, `README.md`) menciona `install-token`.
  - `frontend/src/pages/Instalacion.jsx:97-99` (antes): la única ayuda era "Está en el archivo `/data/install-token` del servidor y en el log de arranque". En Windows + Docker Desktop un operador no técnico no sabe leer un archivo dentro de un volumen.
  - `api/src/main.js:546` + `api/src/plataforma/seguridad/token-instalacion.js:24-30`: el token se regenera en cada arranque mientras la instalación está pendiente; un token copiado antes de un reinicio falla con "Token de instalación inválido" sin explicar por qué.
  - `api/example.txt:24-26`: `SECRETO_FIRMA` obligatorio se genera "con `openssl rand -hex 32`", que no existe en Windows PowerShell 5.1.
  - `Instalacion.jsx:20-27` (antes): errores de validación mostrados al pie del formulario, sin foco ni asociación al campo.
- Otros candidatos vistos (siguientes iteraciones): errores de red en inglés ("Failed to fetch") y expiración de sesión muda (`frontend/src/api.js:43-71`); descargas de respaldo sin manejo de error (`frontend/src/pages/Mantenimiento.jsx:313`); sin página de diagnóstico.

## Hallazgo
- Prioridad: P1 (fricción que provoca errores del operador al instalar)
- Perfiles: ambos (on-premise sobre todo; servidor: lectura del token por terminal)
- Evidencia: ver arriba
- Riesgo o fricción: el operador no puede terminar la instalación inicial sin saber dónde está el token ni cómo generar `SECRETO_FIRMA`.

## Requisitos (criterios de aceptación)
1. **CA1** Dado un operador en Windows con Docker Desktop, cuando ejecuta `scripts\Instalar-Api.ps1` sin `api\.env`, entonces se crea `api\.env` con un `SECRETO_FIRMA` aleatorio de ≥ 32 caracteres sin usar openssl, y un `api\.env` existente nunca se sobrescribe.
2. **CA2** Dado que la instalación está pendiente, cuando el script termina, entonces imprime el token de instalación leído de `/data/install-token` y explica que cambia al reiniciar.
3. **CA3** Dado un operador en la pantalla de instalación, cuando abre "¿Dónde encuentro el token?", entonces ve tres formas concretas (Docker Desktop → Logs, comando PowerShell, script), válidas en ambos perfiles.
4. **CA4** Dado un token viejo (servidor reiniciado), cuando envía el formulario, entonces el error aparece junto al campo del token, con foco en él, y explica que el token cambia al reiniciar.
5. **CA5** Dado un formulario con token vacío, contraseña < 8 o confirmación distinta, cuando envía, entonces el error se muestra junto al campo culpable (`aria-invalid`, `aria-describedby`, `role="alert"`) y el foco va a ese campo, sin llamar a la API.
6. **CA6** Dado que el servidor está apagado, cuando envía, entonces ve un mensaje en español ("No se pudo conectar con el servidor…") y no "Failed to fetch".
7. **CA7** La guía `CONFIGURAR-CLIENTE.md` documenta instalación de la API nueva, dónde está el token en ambos perfiles y variables del perfil servidor (`TRUST_PROXY`, `CORS_ORIGENES`).
8. **CA8** El texto del log (`Install token: <token>`) y el archivo coinciden, un nuevo arranque invalida el token anterior y usarlo borra el archivo (prueba automatizada que protege lo que la guía promete).
9. **CA9** Sin regresiones: pruebas API, tsc, eslint, lint y build del frontend iguales o mejores que la línea base.

## Plan
- `frontend/src/pages/Instalacion.jsx`: ayuda desplegable, errores por campo con foco, validación de cliente alineada al mínimo por defecto (el servidor revalida con `PASSWORD_MIN`), error de red en español.
- `frontend/src/index.css`: estilos mínimos para `details` y `aria-invalid` (agregados al final).
- `scripts/Instalar-Api.ps1` (nuevo, ASCII, compatible con PowerShell 5.1).
- `CONFIGURAR-CLIENTE.md`: "OPCIÓN C — API nueva" + filas de problemas.
- `api/test/usabilidad.test.js` (nuevo; archivo propio para no chocar con la rama de seguridad).

## Cambio
- Archivos: `frontend/src/pages/Instalacion.jsx`, `frontend/src/index.css`, `scripts/Instalar-Api.ps1`, `CONFIGURAR-CLIENTE.md`, `api/test/usabilidad.test.js`.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no. Código de `api/src`: sin cambios.

## Verificación
- Pruebas agregadas: `api/test/usabilidad.test.js` (2 pruebas).
- Ejecutado: sí ("puedes ejecutar"). API 124/124 (base 122/122), tsc 0 errores, eslint 0, oxlint 0 avisos, `vite build` OK.
- Script: analizado con el parser de PowerShell (0 errores); generación del secreto probada (64 hex); reemplazo de `SECRETO_FIRMA=` probado sobre `api/example.txt` (solo cambia esa línea). No se ejecutó Docker (no disponible).
- Revisado en: on-premise y servidor (por inspección).

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA1 | PASS | Prueba manual de las líneas de generación y reemplazo con PowerShell 5.1; `Test-Path` protege el `.env` existente |
| CA2 | PASS (inspección) | `docker compose exec -T api cat /data/install-token`; ejecución real pendiente de Docker |
| CA3 | PASS | `Instalacion.jsx`, bloque `details#inst-token-ayuda` |
| CA4 | PASS | rama `res.status === 403` → `fallar('token', …)` |
| CA5 | PASS | `fallar()` + `errorDe()`/`invalido()` por campo |
| CA6 | PASS | `catch` del `fetch` con mensaje en español |
| CA7 | PASS | `CONFIGURAR-CLIENTE.md` sección "OPCIÓN C" y tabla "Si algo falla" |
| CA8 | PASS | `api/test/usabilidad.test.js` |
| CA9 | PASS | ver Verificación |

## Pendientes
- Errores de red y expiración de sesión en todo el frontend (`frontend/src/api.js`).
