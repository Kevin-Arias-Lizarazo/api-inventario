# Iteración 2026-11-20 (3/5) — seguridad

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 2 (133/133, `tsc` 0, `eslint` 0). Hallazgos abiertos:

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| El SSE valida la sesión solo al conectar. Tras logout, bloqueo por el admin, cambio de contraseña, restauración o fin de las 12 h, el stream abierto sigue recibiendo la actividad (nombres de recursos) sin límite de tiempo | `api/src/plataforma/cambios/sse.js:39-49` (alta sin sesión asociada), `:52-55` (publica a todos), `:81-89`; revocaciones en `api/src/plataforma/seguridad/sesiones.js:135-157` no lo afectan | P1 (sesión) |
| Instalación procesa multipart anónimo antes de validar token o si ya se instaló | `api/src/modulos/instalacion/rutas.js:16-19`, `api/src/plataforma/http/ruta.js:212-215` | P2 |
| El límite global no excluye el SSE como pretende (`req.path` es relativo al montaje `/api`) | `api/src/plataforma/seguridad/limites.js:91`, `api/src/plataforma/http/app.js` (`app.use('/api', limites.global)`) | P2 |

Elegido: el P1 del SSE (revocación de sesión incompleta).

## Requisitos (Given/When/Then)
1. Given una petición sin `sse_token` válido, When se suscribe, Then 401 (sin cambio).
2. Given dos streams abiertos (sesiones 1 y 2), When se revoca la sesión 1 y se publica un cambio, Then la sesión 1 no recibe ese evento y su stream se cierra; la sesión 2 lo recibe y sigue abierta.
3. Given un stream de una sesión revocada y ninguna publicación, When pasa un latido, Then el stream se cierra.
4. Given la API real con `sesiones.db`, When el usuario hace logout con un stream abierto, Then el servidor cierra el stream en ≤ 25 s.
5. Ambos perfiles: no depende de proxy ni de TLS; sin variables nuevas.

## Plan
- `api/src/plataforma/cambios/sse.js`: guardar `sesionId` por stream; `depurar()` antes de publicar y en cada latido con el puerto `sesionVigente`; `latidoMs` inyectable para pruebas.
- `api/src/plataforma/seguridad/sesiones.js`: `vigentePorId(id)`.
- `api/src/main.js`: crear `sesiones` antes que `cambios` y conectar el puerto.
- Prueba `api/test/sse.test.js` (HTTP real con el arnés); `api/GUIA-PORT.md`.

## Hallazgo
- Prioridad: P1
- Perfiles: ambos
- Evidencia: `api/src/plataforma/cambios/sse.js:39-55`
- Riesgo o fricción: un usuario bloqueado o una sesión cerrada sigue viendo la actividad del sistema en tiempo real.

## Cambio
- Archivos: `api/src/plataforma/cambios/sse.js`, `api/src/plataforma/seguridad/sesiones.js`, `api/src/main.js`, `api/test/sse.test.js` (nuevo), `api/GUIA-PORT.md`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (el stream ya podía cerrarse; una nueva suscripción recibe 401 como antes)

## Verificación
- Pruebas agregadas: `api/test/sse.test.js` (3)
- Ejecutado: sí. 136/136, `tsc` 0, `eslint` 0. Prueba en vivo (API real, `sesiones.db` real): instalación, login de admin, SSE abierto, logout → el servidor cerró el stream en el siguiente latido (curl terminó con 0 antes de su timeout de 45 s).
- Revisado en: on-premise (loopback); servidor no cambia (no depende del proxy)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Sin token → 401 | PASS |
| 2 | Revocada no recibe y se cierra; la otra sigue | PASS |
| 3 | El latido cierra streams revocados | PASS |
| 4 | Logout real cierra el stream ≤ 25 s | PASS |
| 5 | Sin variables ni dependencia de perfil | PASS |

## Pendientes
- `vigentePorId` se probó en vivo, no con prueba automática: las migraciones de `api/drizzle/sesiones/` no están versionadas (ver iteración 1), y una prueba que las use fallaría en un clon limpio.
- Siguiente: cortar multipart anónimo en instalación (P2) o corregir la exclusión del SSE en el límite global (P2).
