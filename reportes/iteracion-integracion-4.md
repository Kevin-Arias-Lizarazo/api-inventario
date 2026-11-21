# Iteración 2026-11-20 (4/5) — integración: actualizaciones en vivo que sobreviven a la sesión

## Investigación
Estado tras la iteración 3 (API 158/158, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, 12/12).

Seguridad (it. 3) cierra el stream SSE cuando la sesión deja de valer y responde 401 sin `sse_token`
válido; usabilidad (it. 2) hizo la renovación silenciosa y evita cerrar sesión por cortes de red. Al
juntarlas:

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| El `EventSource` se crea **una sola vez** al montar la app, antes del login (`EventosProveedor` envuelve todo y su efecto tiene `[]`). En una visita nueva la API responde 401 y `EventSource` se rinde para siempre (`readyState` CLOSED, sin reintentos): tras iniciar sesión **no hay actualizaciones en vivo** hasta recargar la página | `frontend/src/eventos.jsx:7-23` (antes), `frontend/src/main.jsx:12-13`, `api/src/plataforma/cambios/sse.js:106-110` | P1 (el usuario trabaja con datos viejos sin saberlo) |
| Tras cerrar sesión y volver a entrar, o tras expirar las 12 h y entrar de nuevo, igual: el stream cerrado por el servidor reintenta con la cookie vieja → 401 → nunca se recupera | `api/src/plataforma/cambios/sse.js:24-37` (cierre por sesión), `frontend/src/eventos.jsx:21` (`onerror` vacío) | P1 |
| Cualquier otro rechazo (429 del límite global, 502 del proxy, reinicio tras restaurar) también deja la página sin stream para siempre | idem; `api/src/plataforma/seguridad/limites.js` (el SSE cuenta en el límite, it. 3) | P2 |
| Al renovar, la API rota `sse_token`, pero el frontend no avisa a nadie: no hay forma de reconectar en cuanto vuelve a haber sesión | `api/src/plataforma/seguridad/sesiones.js:127-145` (`rotar` emite `sse` nuevo), `frontend/src/api.js:74-92` (antes) | P2 |
| Los cambios publicados mientras el stream estaba caído se pierden: las vistas quedan desactualizadas tras reconectar | `frontend/src/eventos.jsx` (antes) | P2 |

Nota: rotar tokens conserva el `id` de la sesión, así que el stream abierto **no** se cierra en cada
renovación (sin bucle de reconexión cada 10 min).

## Requisitos (Given/When/Then)
1. Given una página sin usuario, Then no se abre el stream; Given el login (o una recarga con sesión válida), Then se abre una sola vez.
2. Given un corte de red con el stream abierto, Then el navegador reintenta solo (sin stream extra ni temporizador propio).
3. Given que la API rechaza el stream (401/429/5xx), Then se reintenta con espera creciente 2 s, 5 s, 15 s, 30 s, 60 s y luego cada 60 s, con un único reintento pendiente a la vez (nunca un bucle rápido).
4. Given una reconexión exitosa, Then la espera vuelve a 2 s y cada vista suscrita recarga una vez.
5. Given una renovación de sesión correcta, Then se emite `auth:renovada` (y ningún `auth:cerrada`) y, si el stream estaba caído, se reconecta en el acto; si estaba sano, no se hace nada.
6. Given logout o sesión expirada (`usuario = null`), Then se cierra el stream, se cancela el reintento y se ignoran renovaciones y errores tardíos.
7. Given errores del stream, Then nunca disparan un cierre de sesión (solo el cliente de API decide eso; un corte de red no desloguea — usabilidad it. 2 intacta).
8. Sin cambios en la API ni en el contrato C2; ambos perfiles (en servidor, el proxy ya tiene `proxy_buffering off`).

## Plan
- `frontend/src/sse-conexion.js` (nuevo, sin React ni DOM, inyectable): máquina de estado de la conexión.
- `frontend/src/eventos.jsx`: abrir/cerrar según `useAuth().usuario`, escuchar `auth:renovada`, recargar suscriptores al reconectar.
- `frontend/src/api.js`: emitir `auth:renovada` tras renovar.
- Pruebas: `frontend/test/sse-conexion.test.js` (7), ajuste en `frontend/test/api.test.js`.

## Hallazgo
- Prioridad: P1
- Perfiles: ambos
- Evidencia: `frontend/src/eventos.jsx:7-23`, `api/src/plataforma/cambios/sse.js:24-37,106-110`
- Riesgo o fricción: tras iniciar sesión la aplicación deja de actualizarse sola y el usuario opera con datos viejos.

## Cambio
- Archivos: `frontend/src/sse-conexion.js` (nuevo), `frontend/src/eventos.jsx`, `frontend/src/api.js`, `frontend/test/sse-conexion.test.js` (nuevo), `frontend/test/api.test.js`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no

## Verificación
- Pruebas agregadas: 7 en `frontend/test/sse-conexion.test.js`; `frontend/test/api.test.js` ahora exige `auth:renovada` y ningún `auth:cerrada` en la renovación silenciosa.
- Ejecutado: sí. API 158/158, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 19/19.
- No verificado en un navegador real (sin entorno gráfico en esta sesión): el comportamiento de `EventSource` (CONNECTING al cortar, CLOSED ante no-200) se modela según la especificación WHATWG.
- Revisado en: on-premise y servidor (misma lógica; el proxy no cambia).

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Sin usuario no hay stream; una sola apertura | PASS (prueba de la conexión + inspección del efecto `[hayUsuario]`) |
| 2 | Corte de red: lo maneja el navegador | PASS |
| 3 | Espera creciente y acotada | PASS |
| 4 | Reconexión resetea y recarga vistas | PASS |
| 5 | Renovación reconecta | PASS |
| 6 | Logout detiene todo | PASS |
| 7 | El stream no desloguea | PASS |
| 8 | Sin cambios de API | PASS |

## Pendientes
- Prueba manual en navegador (login → crear proveedor en otra pestaña → se actualiza; logout/login → sigue actualizando).
- Siguiente: estado de seguridad en `GET /api/sistema/estado` y unificar las guías de despliegue.
