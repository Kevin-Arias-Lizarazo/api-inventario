# Iteración 2026-11-20 — usabilidad (2/5): errores de red y sesión expirada

## Investigación
- Estado tras la iteración 1: instalación y token resueltos. Se reaudita el bloque "Usuario final" del checklist.
- Checklist: "Errores de la API mostrados en español…" y "Sesión expirada: renovación silenciosa; si falla, vuelve al login conservando la ruta" → **Hallazgo**.
- Evidencia (antes del cambio):
  - `frontend/src/api.js:43-48`: `fetch` sin `try/catch`; con el servidor apagado (on-premise, tras "Inventario - Detener") o el proxy caído, el `TypeError: Failed to fetch` llega tal cual a ~80 pantallas que muestran `err.message` (`rg "err.message" frontend/src` → 82).
  - `frontend/src/api.js:63-71`: respuestas 502/503/504 del proxy (HTML) → "Error del servidor" genérico; el `requestId` de los 500 (`api/src/plataforma/http/errores.js:69`) se descartaba, así que el usuario no podía dar un código de soporte al operador.
  - `frontend/src/api.js:57-60`: cualquier fallo al renovar (incluido un corte de red momentáneo) cerraba la sesión; además la expiración llevaba al login sin explicar nada (`AuthContext.jsx:21-28`).
  - `frontend/src/auth/AuthContext.jsx:12-19`: si el servidor estaba caído al abrir la página, el token CSRF quedaba vacío y toda escritura posterior fallaba con 403 hasta recargar.
  - `frontend/src/App.jsx:8-14`: servidor caído al abrir → se muestra un login que no puede funcionar.
- La ruta se conserva al volver del login (App renderiza `<Login/>` en la misma URL), así que ese punto ya estaba OK.

## Hallazgo
- Prioridad: P1 (mensajes confusos que provocan errores del usuario; cierre de sesión por cortes de red)
- Perfiles: ambos (on-premise: servidor apagado; servidor: proxy 502/504 y redes inestables)
- Riesgo o fricción: "Failed to fetch", sesiones perdidas sin aviso y sin código para reportar fallos.

## Requisitos (criterios de aceptación)
1. **CA1** Dado el servidor apagado, cuando cualquier pantalla hace una petición, entonces el error es "No se pudo conectar con el servidor…" en español.
2. **CA2** Dado un proxy que responde 502/503/504 sin JSON, entonces el mensaje dice que el servidor no está disponible y que reintente.
3. **CA3** Dado un 500 con `requestId`, entonces el mensaje conserva el texto de la API y agrega "(código de soporte: <id>)".
4. **CA4** Dado un 4xx con `{mensaje}`, entonces el mensaje de la API se muestra sin cambios (los errores en contexto de cada formulario siguen igual).
5. **CA5** Dado un access token vencido y refresh válido, entonces se renueva en silencio y se reintenta, sin eventos de cierre.
6. **CA6** Dado un refresh rechazado, entonces se emite `auth:cerrada` con `motivo: 'expirada'`, se lanza "Su sesión expiró…", y el login muestra ese aviso en la misma URL (al entrar vuelve a la pantalla donde estaba). Una visita nueva o un "Cerrar sesión" voluntario NO muestran el aviso.
7. **CA7** Dado un fallo de red durante la renovación, entonces el usuario NO pierde la sesión.
8. **CA8** Dado que no hay token CSRF (servidor caído al cargar), cuando se hace la primera escritura, entonces se obtiene el token antes de enviarla.
9. **CA9** Dado el servidor caído al abrir la aplicación, entonces se muestra "Sin conexión con el servidor" con botón "Reintentar" en vez del login.
10. **CA10** Sin regresiones (pruebas API, tsc, eslint, oxlint, build) y sin debilitar controles (CSRF y renovación iguales en el servidor).

## Plan
- `frontend/src/api.js`: `ErrorApi` (mensaje + `estado` + `requestId`), `fetchSeguro`, `errorDeRespuesta`, `conRenovacion` compartido por `peticion` y `descargar`, `asegurarCsrf` perezoso.
- `frontend/src/auth/AuthContext.jsx`: `aviso`, `sinConexion`, `reintentar`.
- `frontend/src/App.jsx`: pantalla sin conexión. `frontend/src/pages/Login.jsx`: aviso + foco inicial.
- `frontend/test/api.test.js` (nuevo) + script `npm test` con `node --test` (sin dependencias nuevas).

## Cambio
- Archivos: `frontend/src/api.js`, `frontend/src/auth/AuthContext.jsx`, `frontend/src/App.jsx`, `frontend/src/pages/Login.jsx`, `frontend/test/api.test.js`, `frontend/package.json` (solo script `test`).
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no. `api/`: sin cambios.

## Verificación
- Pruebas agregadas: `frontend/test/api.test.js` (8 pruebas, `fetch` simulado).
- Ejecutado: sí. Frontend `npm test` 8/8, oxlint 0 avisos, build OK. API 124/124, tsc y eslint sin errores.
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA1 | PASS | prueba "server off" |
| CA2 | PASS | prueba "proxy down (502 HTML page)" |
| CA3 | PASS | prueba "500 keeps the API message…" |
| CA4 | PASS | prueba "4xx keeps the API message unchanged" |
| CA5 | PASS | prueba "expired access token is renewed silently" |
| CA6 | PASS | prueba "refresh refused" + inspección de `AuthContext.jsx` (`usuarioRef`, `logout`) y `Login.jsx` |
| CA7 | PASS | prueba "network failure while renewing does NOT log the user out" |
| CA8 | PASS | prueba "missing CSRF token…" |
| CA9 | PASS (inspección + build) | `App.jsx` rama `sinConexion` |
| CA10 | PASS | ver Verificación; el servidor sigue exigiendo CSRF y refresh |

## Pendientes
- Mantenimiento: descargas de respaldo sin manejo de error y restauración sin guía de reinicio.
