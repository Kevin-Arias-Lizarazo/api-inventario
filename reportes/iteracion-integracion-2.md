# Iteración 2026-11-20 (2/5) — integración: token de instalación en cabecera antes del cuerpo

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 1 (API 152/152, `tsc` 0, `eslint` 0).

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| Seguridad cerró la instalación **completada** antes de leer el multipart, pero mientras está **pendiente** el cuerpo (hasta 2 × 10 MB) se lee antes de validar el token: el gancho `antesDelCuerpo` no recibe la petición y solo llama `verificarPendiente()`. La API ya acepta `X-Install-Token`, pero solo como respaldo del campo y después del cuerpo | `api/src/modulos/instalacion/rutas.js:21,27` (antes), `api/src/plataforma/http/ruta.js:61,138` (antes), `reportes/iteracion-seguridad-5.md` (Pendientes) | P1 servidor / P2 on-premise |
| Con `CORS_ORIGENES` (origen distinto), una cabecera nueva no listada en `allowedHeaders` haría fallar el preflight y la instalación no podría completarse | `api/src/plataforma/http/app.js:90` | P2 (regresión que causaría el cambio) |

## Requisitos (Given/When/Then)
1. Given instalación pendiente, When llega un multipart de 5 MB (solo se envían 64 KB) con `X-Install-Token` incorrecto, Then 403 `{"mensaje":"Token de instalación inválido"}` sin esperar el cuerpo y sin llamar al caso de uso.
2. Given `X-Install-Token` válido y un campo `tokenInstalacion` viejo, Then pasa al caso de uso con el token de la cabecera (ya verificado) y responde la siguiente regla (contraseña de root).
3. Given un cliente sin la cabecera (contrato original), Then sigue igual: 403 por token de formulario inválido (contrato C3 intacto, cambio solo aditivo).
4. Given instalación completada, Then 400 antes del cuerpo (sin cambio).
7. Given `CORS_ORIGENES` con un origen listado, When llega el preflight, Then permite `X-Install-Token`; un origen ajeno no recibe `Access-Control-Allow-Origin`.

## Plan
- `api/src/plataforma/http/ruta.js`: `antesDelCuerpo(req)` (solo cabeceras).
- `api/src/modulos/instalacion/casos-de-uso.js`: `verificarAntesDelCuerpo(tokenCabecera)`; `rutas.js`: usarlo y preferir la cabecera.
- `api/src/plataforma/http/app.js`: `X-Install-Token` en `allowedHeaders` (solo afecta a orígenes listados).
- Pruebas: `api/test/instalacion.test.js` (+3). Docs: `api/DESPLIEGUE.md`, `api/GUIA-PORT.md`.

## Hallazgo
- Prioridad: P1 (servidor) / P2 (on-premise)
- Perfiles: ambos
- Evidencia: `api/src/modulos/instalacion/rutas.js:21`
- Riesgo o fricción: mientras la instalación está pendiente, cualquiera con red hacia la API sube 20 MB por petición antes de que se valide el token.

## Cambio
- Archivos: `api/src/plataforma/http/ruta.js`, `api/src/plataforma/http/app.js`, `api/src/modulos/instalacion/casos-de-uso.js`, `api/src/modulos/instalacion/rutas.js`, `api/test/instalacion.test.js`, `api/DESPLIEGUE.md`, `api/GUIA-PORT.md`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (aditivo: la cabecera ya se aceptaba; ahora se valida antes del cuerpo cuando viene)

## Verificación
- Pruebas agregadas: 3 en `api/test/instalacion.test.js`
- Ejecutado: sí. API 155/155, `tsc` 0, `eslint` 0.
- Prueba de mutación: volviendo el gancho a `verificarPendiente()`, la prueba del criterio 1 falla (el servidor espera los 5 MB).
- Revisado en: on-premise (misma origen) y servidor (preflight CORS con origen listado)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Cabecera incorrecta: 403 antes del cuerpo | PASS |
| 2 | Cabecera válida gana al campo | PASS |
| 3 | Cliente sin cabecera: contrato intacto | PASS (prueba existente) |
| 4 | Instalado: 400 antes del cuerpo | PASS (prueba existente) |
| 7 | Preflight CORS | PASS |

## Pendientes
- Exigir `X-Install-Token` a todo cliente (cerrar el cuerpo anónimo del todo) cambia el contrato C3: decisión del dueño.
- Siguiente: exclusión del SSE en el límite global y `HOST` seguro por defecto fuera de Docker.
