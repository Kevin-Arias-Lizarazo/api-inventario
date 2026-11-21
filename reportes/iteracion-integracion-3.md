# Iteración 2026-11-20 (3/5) — integración: valores de red seguros por defecto y límite global real

## Investigación
Estado tras la iteración 2 (API 155/155, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, 12/12).

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| `HOST` por defecto `0.0.0.0`: una API arrancada sin Docker (prueba de humo de usabilidad it. 4, soporte, un operador que sigue `GUIA-PORT.md`) queda abierta a toda la LAN; además `HOST=` vacío también escucha en todas las interfaces. `api/example.txt` (que `Instalar-Api.ps1` copia a `api\.env`) fija `HOST=0.0.0.0` | `api/src/config/index.js:61` (antes), `api/example.txt:10` (antes), `api/src/main.js:585` | P2 on-premise |
| Los compose no fijan `HOST`; dependen del default inseguro. Cambiar el default sin fijarlo dentro del contenedor rompería Docker (el puerto publicado no llegaría a un proceso en loopback del contenedor, y `pruebas` no alcanzaría `http://api:8080`) | `api/docker-compose.{prod,dev,test}.yml`, `api/Dockerfile` | P1 si se cambia el default sin esto |
| Exclusión del SSE en el límite global nunca coincide: `req.path` es relativo al montaje `/api`. Hacer que coincida quitaría el límite a un endpoint **anónimo** (`acceso: 'publico'`, 401 sin cookie): sería debilitar un control. El comentario promete algo que no pasa | `api/src/plataforma/seguridad/limites.js:90-91` (antes), `api/src/plataforma/http/app.js:104`, `api/src/plataforma/cambios/sse.js:102` | P2 |

Decisión sobre el SSE: **no exentarlo**. Una conexión abierta cuenta una vez (no consume cuota mientras
dura); los reintentos se manejan del lado del cliente con espera creciente (iteración 4). Se quita el
`skip` muerto y se prueba que el límite aplica.

## Requisitos (Given/When/Then)
1. Given ninguna variable `HOST` (on-premise sin Docker), Then la API escucha en `127.0.0.1`; Given `HOST=` vacío o con espacios, Then también `127.0.0.1`; Given `HOST=0.0.0.0`, Then se respeta.
2. Given las imágenes `dev` y `final` y los tres compose, Then fijan `HOST=0.0.0.0` dentro del contenedor y siguen publicando solo en `127.0.0.1:…`; `restart: "no"` intacto.
3. Given límite global 10/min, When llegan 11 suscripciones SSE anónimas desde una IP, Then las 10 primeras reciben 401 y la 11.ª 429.
4. `api/example.txt` y `api/DESPLIEGUE.md` documentan `HOST` y qué cuentan los límites.

## Plan
- `api/src/config/index.js`: default `127.0.0.1`, vacío → default.
- `api/Dockerfile` (etapas `dev` y `final`), `api/docker-compose.{prod,dev,test}.yml`: `HOST: 0.0.0.0`.
- `api/src/plataforma/seguridad/limites.js`: quitar el `skip` y explicar por qué.
- `api/test/apoyo/app-prueba.js`: opción `limites` (límites reales con `sesiones.db` en memoria). Prueba nueva `api/test/integracion.test.js`.
- `api/example.txt`, `api/DESPLIEGUE.md`.

## Hallazgo
- Prioridad: P2
- Perfiles: on-premise (HOST) y ambos (límite)
- Evidencia: `api/src/config/index.js:61`, `api/src/plataforma/seguridad/limites.js:91`
- Riesgo o fricción: una API sin Docker queda expuesta en la red local; un comentario de seguridad que no se cumple.

## Cambio
- Archivos: `api/src/config/index.js`, `api/src/plataforma/seguridad/limites.js`, `api/Dockerfile`, `api/docker-compose.prod.yml`, `api/docker-compose.dev.yml`, `api/docker-compose.test.yml`, `api/example.txt`, `api/DESPLIEGUE.md`, `api/test/apoyo/app-prueba.js`, `api/test/integracion.test.js` (nuevo)
- Variables de entorno nuevas/cambiadas: `HOST` default `0.0.0.0` → `127.0.0.1` (ambos perfiles fuera de Docker); dentro de Docker se fija `0.0.0.0` explícito
- Contrato HTTP afectado: no

## Verificación
- Pruebas agregadas: `api/test/integracion.test.js` (3)
- Ejecutado: sí. API 158/158, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 12/12.
- Manual: `node src/main.js` sin `HOST` → `netstat` muestra `127.0.0.1:18094 LISTENING` y `/api/instalacion/estado` responde 200.
- Docker no se ejecutó: la prueba de los compose es textual (variables y puertos), no un arranque real.
- Revisado en: on-premise (loopback) y servidor (detrás del proxy el contenedor sigue en `0.0.0.0` interno)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Loopback por defecto, vacío seguro | PASS (prueba + manual) |
| 2 | Docker fija `HOST` y publica en loopback | PASS (verificación textual; arranque real pendiente de Docker) |
| 3 | SSE anónimo limitado | PASS |
| 4 | Docs | PASS |

## Pendientes
- Validar `docker compose up` real de los tres compose con el nuevo `HOST` (Docker no disponible).
- Siguiente: reconexión del SSE en el frontend ahora que el servidor cierra el stream al terminar la sesión.
