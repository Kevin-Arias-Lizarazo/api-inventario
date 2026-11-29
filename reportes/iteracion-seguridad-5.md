# Iteración 2026-11-20 (5/5) — seguridad

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 4 (138/138, `tsc` 0, `eslint` 0). Únicos endpoints públicos con escritura:
login, renovar, `cambiar-contrasena-usuario` y `instalacion/completar`. Solo el último es multipart.

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| `POST /api/instalacion/completar` es público y `multer` lee hasta 2 archivos de 10 MB a `os.tmpdir()` **antes** de que el caso de uso diga "ya fue completada". Tras instalar, el endpoint queda abierto para siempre; en producción `/tmp` es `tmpfs` (RAM) y en el perfil servidor el endpoint está detrás del proxy público | `api/src/modulos/instalacion/rutas.js:16-19`, orden política → multer → handler en `api/src/plataforma/http/ruta.js:208-215`, `api/src/modulos/instalacion/casos-de-uso.js:90`, `api/docker-compose.prod.yml:11-12` | P1 en servidor (explotable sin sesión, agotamiento de memoria); P2 en on-premise |
| Exclusión del SSE en el límite global no funciona (`req.path` relativo a `/api`) | `api/src/plataforma/seguridad/limites.js:91` | P2 |
| `HOST` por defecto `0.0.0.0` fuera de Docker | `api/src/config/index.js` (`HOST`) | P2 (compose ya publica en `127.0.0.1`) |

Elegido: cerrar la instalación antes de leer el cuerpo. El token viaja en el cuerpo de la petición,
así que exigirlo antes de leerlo obligaría a cambiar el contrato C3; se cierra lo que no lo requiere
(instalación completada) sin modificar el contrato.

## Requisitos (Given/When/Then)
1. Given instalación completada, When llega un multipart de 5 MB del que solo se envían 64 KB, Then el servidor responde 400 `{"mensaje":"La instalación ya fue completada"}` sin esperar el resto y sin llamar al caso de uso.
2. Given instalación pendiente, When llega el formulario con token incorrecto, Then sigue respondiendo 403 "Token de instalación inválido" (contrato intacto).
3. Given instalación completada y cuerpo JSON, Then mismo 400 y mensaje de antes.
4. `ruta()` ofrece el gancho genérico `antesDelCuerpo` (tras la política, antes de leer el cuerpo); las demás rutas no cambian.
5. Ambos perfiles: sin variables nuevas.

## Plan
- `api/src/plataforma/http/ruta.js`: opción `antesDelCuerpo` en `DefinicionRuta`, evaluada al final de la política.
- `api/src/modulos/instalacion/casos-de-uso.js`: `verificarPendiente()` (reutilizado por `completar`).
- `api/src/modulos/instalacion/rutas.js`: `antesDelCuerpo: () => casos.verificarPendiente()`.
- Prueba `api/test/instalacion.test.js` (HTTP real, cuerpo incompleto con `node:http`); `api/GUIA-PORT.md`, `api/DESPLIEGUE.md`.

## Hallazgo
- Prioridad: P1 (servidor) / P2 (on-premise)
- Perfiles: ambos
- Evidencia: `api/src/modulos/instalacion/rutas.js:16-19`
- Riesgo o fricción: cualquiera sin sesión puede subir 20 MB por petición a memoria del servidor a un endpoint que ya no sirve.

## Cambio
- Archivos: `api/src/plataforma/http/ruta.js`, `api/src/modulos/instalacion/casos-de-uso.js`, `api/src/modulos/instalacion/rutas.js`, `api/test/instalacion.test.js` (nuevo), `api/GUIA-PORT.md`, `api/DESPLIEGUE.md`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (mismo estado y mensaje; solo se responde antes)

## Verificación
- Pruebas agregadas: `api/test/instalacion.test.js` (3)
- Ejecutado: sí. 141/141, `tsc` 0, `eslint` 0. Prueba de mutación: sin el gancho, la prueba del cuerpo incompleto falla (timeout, el servidor espera los 5 MB).
- Revisado en: on-premise (loopback) y servidor (mismo código; el riesgo es mayor detrás del proxy)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Instalado: 400 antes de leer el cuerpo, sin caso de uso | PASS |
| 2 | Pendiente: 403 por token igual que antes | PASS |
| 3 | Instalado con JSON: mismo 400 | PASS |
| 4 | Gancho genérico sin efecto en otras rutas | PASS (141/141) |
| 5 | Sin variables nuevas | PASS |

## Pendientes
- Mientras la instalación está pendiente el multipart anónimo se sigue leyendo: exigir `X-Install-Token` antes del cuerpo (la API ya lo acepta) cambiaría el contrato C3; decisión del dueño.
- Límite global: corregir la exclusión del SSE (P2). `HOST` por defecto a `127.0.0.1` fuera de Docker (P2).
- Restaurar con confirmación de contraseña del admin (P1, cambia el contrato HTTP).
