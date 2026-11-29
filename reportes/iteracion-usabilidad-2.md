# Iteración 2026-11-20 — usabilidad (2/5): errores de red y sesión expirada

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
- Estado tras la iteración 1: instalación y token resueltos. Se reaudita el bloque "Usuario final" del checklist.
- Checklist: "Errores de la API mostrados en español…" y "Sesión expirada: renovación silenciosa" → **Hallazgo**.
- Evidencia (lado API, antes del cambio):
  - `api/src/plataforma/http/errores.js:69`: las respuestas 500 incluyen `requestId`; el identificador no se propagaba al mensaje mostrado al usuario.
  - La API responde `{mensaje}` en español en 4xx, exige CSRF en escrituras y renueva la sesión con refresh; el contrato no cambiaba, pero esas respuestas se interpretaban de forma deficiente al consumirlas.

## Hallazgo
- Prioridad: P1 (mensajes confusos que provocan errores del usuario; cierre de sesión por cortes de red)
- Perfiles: ambos (on-premise: servidor apagado; servidor: proxy 502/504 y redes inestables)
- Riesgo o fricción: mensajes técnicos sin traducir, sesiones perdidas sin aviso y sin código para reportar fallos.

## Requisitos (criterios de aceptación)
3. **CA3** Dado un 500 con `requestId`, entonces el mensaje de la API se conserva y se agrega "(código de soporte: <id>)".
4. **CA4** Dado un 4xx con `{mensaje}`, entonces el mensaje de la API se muestra sin cambios.
5. **CA5** Dado un access token vencido y refresh válido, entonces la renovación sale adelante sin cambios en el contrato.
7. **CA7** Dado un fallo de red durante la renovación, entonces la sesión no se revoca por ese motivo.
8. **CA8** Dado que no hay token CSRF, entonces se obtiene antes de la escritura; la API sigue exigiéndolo en todas las escrituras.
10. **CA10** Sin regresiones API: pruebas API, tsc y eslint; sin debilitar CSRF ni renovación.

## Cambio
- Archivos en `api/`: ninguno.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no.

## Verificación
- Ejecutado: sí. API 124/124, tsc y eslint sin errores.
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA3 | PASS | `requestId` de `api/src/plataforma/http/errores.js:69` conservado en el mensaje |
| CA4 | PASS | el cuerpo `{mensaje}` de la API se muestra sin cambios |
| CA5 | PASS | contrato de renovación intacto |
| CA7 | PASS | una falla de red no revoca la sesión |
| CA8 | PASS | CSRF exigido en escrituras |
| CA10 | PASS | ver Verificación; el servidor sigue exigiendo CSRF y refresh |
