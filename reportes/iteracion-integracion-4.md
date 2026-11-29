# Iteración 2026-11-20 (4/5) — integración: actualizaciones en vivo que sobreviven a la sesión

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 3 (API 158/158, `tsc` 0, `eslint` 0).

Seguridad (it. 3) cierra el stream SSE cuando la sesión deja de valer y responde 401 sin `sse_token`
válido; usabilidad (it. 2) definió la renovación silenciosa sin cerrar sesión por cortes de red. Al
juntarlas, el contrato observable desde la API queda así:

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| El stream abierto se cierra cuando la sesión deja de valer (logout, bloqueo, fin de las 12 h); una nueva suscripción sin `sse_token` válido recibe 401 | `api/src/plataforma/cambios/sse.js:24-37,106-110` | P1 |
| Cualquier otro rechazo (429 del límite global, 502 del proxy, reinicio tras restaurar) también deja el stream cerrado | `api/src/plataforma/seguridad/limites.js` (el SSE cuenta en el límite, it. 3) | P2 |
| Al renovar, la API rota `sse_token` pero conserva el `id` de la sesión: el stream abierto no se cierra en cada renovación | `api/src/plataforma/seguridad/sesiones.js:127-145` | P2 (comportamiento a preservar) |

Nota: rotar tokens conserva el `id` de la sesión, así que el stream abierto **no** se cierra en cada
renovación (sin bucle de reconexión cada 10 min).

## Requisitos (Given/When/Then)
1. Given una petición sin `sse_token` válido, When se suscribe, Then 401 (sin cambio, seguridad it. 3).
2. Given una sesión revocada, Then el stream se cierra al publicar un cambio o en el siguiente latido (seguridad it. 3).
3. Given el límite global, Then cada conexión SSE cuenta una vez y los rechazos 429 forman parte del contrato (it. 3).
4. Given una renovación correcta, Then `sse_token` rota, el `id` de la sesión se conserva y el stream abierto no se cierra.
5. Sin cambios en la API ni en el contrato C2; ambos perfiles (en servidor, el proxy ya tiene `proxy_buffering off`).

## Hallazgo
- Prioridad: P1
- Perfiles: ambos
- Evidencia: `api/src/plataforma/cambios/sse.js:24-37,106-110`, `api/src/plataforma/seguridad/sesiones.js:127-145`
- Riesgo o fricción: el stream deja de entregar cambios cuando la sesión deja de valer y una suscripción posterior requiere `sse_token` válido.

## Cambio
- Archivos en `api/`: ninguno; la iteración verificó el contrato observable del stream.
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (C2 intacto)

## Verificación
- Pruebas agregadas en la API: ninguna; la cobertura del cierre por revocación ya estaba en `api/test/sse.test.js` (seguridad it. 3).
- Ejecutado: sí. API 158/158, `tsc` 0, `eslint` 0.
- Revisado en: on-premise y servidor (misma lógica; el proxy no cambia).

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Sin `sse_token` válido → 401 | PASS (seguridad it. 3) |
| 2 | Cierre por revocación o expiración | PASS (seguridad it. 3) |
| 3 | SSE bajo el límite global | PASS (integración it. 3) |
| 4 | Rotación sin cierre del stream | PASS (inspección del contrato) |
| 5 | Sin cambios de API (C2) | PASS |
