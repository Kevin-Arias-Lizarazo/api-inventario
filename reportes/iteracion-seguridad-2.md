# Iteración 2026-11-20 (2/5) — seguridad

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 1 (128/128, `tsc` 0, `eslint` 0). Revisados de nuevo: usuarios (sin escalada:
`nivelGestionable` en `api/src/modulos/usuarios/dominio.js:24-27`), ZIP con límites
(`api/src/dependencias/zip-yauzl.js`), CSRF, URL firmadas. Hallazgos abiertos:

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| `TRUST_PROXY` y `CORS_ORIGENES` sin validar: `true` llega a Express como texto y falla tarde; `*`, rutas o barra final se aceptan y nunca coinciden. Detrás de un proxy sin `TRUST_PROXY` todos comparten la IP del proxy: 30 fallos bloquean el login de todos 15 min (`MAX_FALLOS_IP`) y el límite de auth es común, sin ningún aviso | `api/src/config/index.js:6-9,25-26`, `api/src/plataforma/http/app.js:137`, `api/src/plataforma/seguridad/intentos-login.js:13-14,42` | P1 (sesión / límites por IP real, perfil servidor) |
| SSE sigue abierto tras logout o bloqueo del usuario | `api/src/plataforma/cambios/sse.js:39-49,81-89` | P1 |
| Instalación procesa multipart anónimo antes de validar nada | `api/src/modulos/instalacion/rutas.js:16-19` | P2 |

Elegido: validación del perfil servidor (afecta a todos los usuarios cuando se configura mal).

## Requisitos (Given/When/Then)
1. Given `TRUST_PROXY` con `true`, `*`, número de saltos, CIDR inválido o nombre DNS, When arranca, Then se detiene nombrando `TRUST_PROXY` y cómo corregirlo.
2. Given `TRUST_PROXY` con IP, CIDR (v4/v6) o `loopback`, When arranca, Then se acepta tal cual.
3. Given `CORS_ORIGENES` con `*`, `null`, ruta, barra final, esquema no http(s) o sin esquema, When arranca, Then se detiene nombrando `CORS_ORIGENES`.
4. Given perfil on-premise (sin variables), Then no confía en proxies ni en orígenes cruzados.
5. Given `TRUST_PROXY` vacío y una petición con `X-Forwarded-For`, Then la IP usada es la del socket y se registra un único aviso con la IP del proxy (sin IP de clientes).
6. Given `TRUST_PROXY` = IP del proxy, Then `ctx.ip` es la del cliente real; Given un emisor que no es el proxy configurado, Then no puede falsificar su IP.

## Plan
- `api/src/config/index.js`: `proxyValido`, `origenValido`, `listaValidada` (Zod `superRefine`, `node:net` `isIP`).
- `api/src/plataforma/http/app.js`: aviso único si llega `X-Forwarded-For` sin `TRUST_PROXY`.
- Arnés `api/test/apoyo/app-prueba.js` (app real con `crearApp` + `ruta()`, sin BD) y pruebas en `api/test/configuracion.test.js`.
- `api/DESPLIEGUE.md`: sección del proxy con ejemplo nginx.

## Hallazgo
- Prioridad: P1
- Perfiles: servidor (y on-premise como default seguro)
- Evidencia: `api/src/config/index.js:25-26`, `api/src/plataforma/http/app.js:137`
- Riesgo o fricción: una configuración de proxy mal escrita deja falsificar IP o bloquea el login de todos sin avisar.

## Cambio
- Archivos: `api/src/config/index.js`, `api/src/plataforma/http/app.js`, `api/test/apoyo/app-prueba.js` (nuevo), `api/test/configuracion.test.js`, `api/DESPLIEGUE.md`
- Variables de entorno nuevas/cambiadas: `TRUST_PROXY` y `CORS_ORIGENES` ahora se validan (default vacío, sin cambio)
- Contrato HTTP afectado: no

## Verificación
- Pruebas agregadas: 5 en `api/test/configuracion.test.js` (2 por HTTP real con `fetch`)
- Ejecutado: sí. 133/133, `tsc` 0, `eslint` 0. Arranque real con `TRUST_PROXY=true CORS_ORIGENES=https://x.com/`: se detiene con ambos mensajes. Los valores de `docker-compose.dev.yml` siguen siendo válidos.
- Revisado en: on-premise (default) y servidor (proxy simulado en loopback)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | `TRUST_PROXY` inválido detiene el arranque | PASS |
| 2 | `TRUST_PROXY` válido se acepta | PASS |
| 3 | `CORS_ORIGENES` inexacto detiene el arranque | PASS |
| 4 | Default on-premise sin proxy ni CORS | PASS |
| 5 | Aviso único, IP del socket, sin IP de clientes | PASS |
| 6 | IP real con proxy confiable; sin suplantación desde otro emisor | PASS |

## Pendientes
- Siguiente: cerrar el SSE al revocar la sesión (P1) o cortar multipart anónimo en instalación (P2).
