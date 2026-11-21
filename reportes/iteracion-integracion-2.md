# Iteración 2026-11-20 (2/5) — integración: token de instalación en cabecera antes del cuerpo

## Investigación
Estado tras la iteración 1 (API 152/152, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, 8/8).

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| Seguridad cerró la instalación **completada** antes de leer el multipart, pero mientras está **pendiente** el cuerpo (hasta 2 × 10 MB) se lee antes de validar el token: el gancho `antesDelCuerpo` no recibe la petición y solo llama `verificarPendiente()`. La API ya acepta `X-Install-Token`, pero solo como respaldo del campo y después del cuerpo | `api/src/modulos/instalacion/rutas.js:21,27` (antes), `api/src/plataforma/http/ruta.js:61,138` (antes), `reportes/iteracion-seguridad-5.md` (Pendientes) | P1 servidor / P2 on-premise |
| La pantalla de instalación (rehecha por usabilidad) envía el token solo como campo del formulario | `frontend/src/pages/Instalacion.jsx:51-57` (antes) | P2 |
| Con `CORS_ORIGENES` (SPA en otro origen), una cabecera nueva no listada en `allowedHeaders` haría fallar el preflight y la instalación mostraría "No se pudo conectar" | `api/src/plataforma/http/app.js:90` | P2 (regresión que causaría el cambio) |
| Un token pegado con caracteres no ASCII haría que `fetch` lance `TypeError` al armar la cabecera → el usuario vería "servidor apagado" en vez de "token inválido" | comportamiento de `Headers` en el navegador | P2 (UX del cambio) |

## Requisitos (Given/When/Then)
1. Given instalación pendiente, When llega un multipart de 5 MB (solo se envían 64 KB) con `X-Install-Token` incorrecto, Then 403 `{"mensaje":"Token de instalación inválido"}` sin esperar el cuerpo y sin llamar al caso de uso.
2. Given `X-Install-Token` válido y un campo `tokenInstalacion` viejo, Then pasa al caso de uso con el token de la cabecera (ya verificado) y responde la siguiente regla (contraseña de root).
3. Given un cliente sin la cabecera (contrato original), Then sigue igual: 403 por token de formulario inválido (contrato C3 intacto, cambio solo aditivo).
4. Given instalación completada, Then 400 antes del cuerpo (sin cambio).
5. Given la SPA, When envía la instalación, Then manda el token recortado en `X-Install-Token` y en el campo; un 403 llega con su mensaje para mostrarse junto al campo del token; un fallo de red sigue rechazando (mensaje "No se pudo conectar…").
6. Given un token con caracteres no imprimibles/no ASCII, Then la SPA responde "Token de instalación inválido" sin petición.
7. Given `CORS_ORIGENES=http://127.0.0.1:5173`, Then el preflight de ese origen permite `X-Install-Token`; un origen ajeno no recibe `Access-Control-Allow-Origin`.

## Plan
- `api/src/plataforma/http/ruta.js`: `antesDelCuerpo(req)` (solo cabeceras).
- `api/src/modulos/instalacion/casos-de-uso.js`: `verificarAntesDelCuerpo(tokenCabecera)`; `rutas.js`: usarlo y preferir la cabecera.
- `api/src/plataforma/http/app.js`: `X-Install-Token` en `allowedHeaders` (solo afecta a orígenes listados).
- `frontend/src/instalacion-api.js` (nuevo, testeable sin DOM) y `Instalacion.jsx` lo usa.
- Pruebas: `api/test/instalacion.test.js` (+3), `frontend/test/instalacion.test.js` (nuevo, 4). Docs: `api/DESPLIEGUE.md`, `api/GUIA-PORT.md`.

## Hallazgo
- Prioridad: P1 (servidor) / P2 (on-premise)
- Perfiles: ambos
- Evidencia: `api/src/modulos/instalacion/rutas.js:21`, `frontend/src/pages/Instalacion.jsx:51-57`
- Riesgo o fricción: mientras la instalación está pendiente, cualquiera con red hacia la API sube 20 MB por petición antes de que se valide el token.

## Cambio
- Archivos: `api/src/plataforma/http/ruta.js`, `api/src/plataforma/http/app.js`, `api/src/modulos/instalacion/casos-de-uso.js`, `api/src/modulos/instalacion/rutas.js`, `api/test/instalacion.test.js`, `api/DESPLIEGUE.md`, `api/GUIA-PORT.md`, `frontend/src/instalacion-api.js` (nuevo), `frontend/src/pages/Instalacion.jsx`, `frontend/test/instalacion.test.js` (nuevo)
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (aditivo: la cabecera ya se aceptaba; ahora se valida antes del cuerpo cuando viene)

## Verificación
- Pruebas agregadas: 3 en `api/test/instalacion.test.js`, 4 en `frontend/test/instalacion.test.js`
- Ejecutado: sí. API 155/155, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 12/12.
- Prueba de mutación: volviendo el gancho a `verificarPendiente()`, la prueba del criterio 1 falla (el servidor espera los 5 MB).
- Revisado en: on-premise (misma origen) y servidor (preflight CORS con origen listado)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Cabecera incorrecta: 403 antes del cuerpo | PASS |
| 2 | Cabecera válida gana al campo | PASS |
| 3 | Cliente sin cabecera: contrato intacto | PASS (prueba existente) |
| 4 | Instalado: 400 antes del cuerpo | PASS (prueba existente) |
| 5 | SPA envía cabecera y campo; 403 y red | PASS |
| 6 | Token no ASCII: error local correcto | PASS |
| 7 | Preflight CORS | PASS |

## Pendientes
- Exigir `X-Install-Token` a todo cliente (cerrar el cuerpo anónimo del todo) cambia el contrato C3: decisión del dueño.
- Siguiente: exclusión del SSE en el límite global y `HOST` seguro por defecto fuera de Docker.
