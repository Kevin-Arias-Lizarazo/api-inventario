# Iteración 2026-11-20 (5/5) — integración: postura de seguridad visible y una sola historia de despliegue

## Investigación
Estado tras la iteración 4 (API 158/158, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, 19/19).

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| **Contradicción de docs que rompe el perfil servidor**: `CONFIGURAR-CLIENTE.md` (usabilidad) dice `TRUST_PROXY=` "la IP del proxy (por ejemplo `127.0.0.1`)"; `api/DESPLIEGUE.md` (seguridad) explica que con Docker el proxy llega por la puerta de enlace de la red Docker. Siguiendo la guía de usabilidad, `TRUST_PROXY` nunca coincide: todos comparten la IP del proxy y 30 fallos bloquean el login de todos | `CONFIGURAR-CLIENTE.md:176` (antes), `api/DESPLIEGUE.md:38-42` | P1 (servidor) |
| El único indicio de un proxy mal configurado es una línea en el log (`X-Forwarded-For received but TRUST_PROXY is empty`); el panel "Estado del sistema" (usabilidad) no lo muestra, ni de dónde sale la clave de firma tras el cambio de la it. 1 | `api/src/plataforma/http/app.js:35-46`, `api/src/modulos/sistema/dominio.js` (antes) | P2 |
| Guías partidas sin orientación: `CONFIGURAR-CLIENTE.md` (on-premise, opciones A/B Java + C API), `api/DESPLIEGUE.md` (variables y servidor), `DEPLOY-WINDOWS.md` (solo Java, sin decirlo) | encabezados de los tres archivos | P2 (docs) |

## Requisitos (Given/When/Then)
1. Given `GET /api/sistema/estado` (ADMIN/ROOT), Then incluye `seguridad {perfil, claveFirma, proxyConfiable, origenesCors, proxySinConfigurar}`, validado por el esquema de salida; nunca la clave, las IP del proxy ni los orígenes (cambio aditivo).
2. Given la config por defecto (on-premise), Then `perfil: on-premise`, `claveFirma: generada`, `origenesCors: 0`; Given `SECRETO_FIRMA`, `TRUST_PROXY` y `CORS_ORIGENES`, Then `entorno`, `servidor`, `1`.
3. Given peticiones con `X-Forwarded-For` y `TRUST_PROXY` vacío, Then la app lo informa una sola vez (log + bandera) y el estado agrega un aviso accionable en español (dónde ver la IP y qué hacer si no hay proxy); Given `TRUST_PROXY` configurado o peticiones directas, Then no hay aviso.
4. Given el panel de Mantenimiento, Then muestra perfil de red, origen de la clave de firma y orígenes CORS en español.
5. Docs: una sola historia — `CONFIGURAR-CLIENTE.md` = on-premise paso a paso; `api/DESPLIEGUE.md` = referencia única del perfil servidor y de variables/secretos; `DEPLOY-WINDOWS.md` aclara que es del backend Java. Sin la contradicción de `TRUST_PROXY=127.0.0.1`.

## Plan
- `api/src/config/index.js`: `posturaSeguridad(config)` (pura, sin valores).
- `api/src/modulos/sistema/{dominio,casos-de-uso,esquemas}.js`: tipo `SeguridadSistema`, puerto `seguridad()`, aviso, salida.
- `api/src/plataforma/http/app.js`: callback `alProxySinConfigurar` junto al aviso existente; `api/src/main.js`: cableado.
- `frontend/src/pages/Mantenimiento.jsx`: filas nuevas.
- `api/test/integracion.test.js` (+3), `api/test/usabilidad.test.js` (puerto nuevo), arnés `api/test/apoyo/app-prueba.js`.
- Docs: `CONFIGURAR-CLIENTE.md`, `api/DESPLIEGUE.md`, `DEPLOY-WINDOWS.md`, `docs/diseno-port.md`.

## Hallazgo
- Prioridad: P1 (servidor, por la guía contradictoria) / P2 (visibilidad)
- Perfiles: ambos
- Evidencia: `CONFIGURAR-CLIENTE.md:176`, `api/src/plataforma/http/app.js:35-46`
- Riesgo o fricción: un operador que sigue la guía deja a todos los usuarios bloqueables por la IP del proxy y no lo ve en ningún panel.

## Cambio
- Archivos: `api/src/config/index.js`, `api/src/main.js`, `api/src/modulos/sistema/dominio.js`, `api/src/modulos/sistema/casos-de-uso.js`, `api/src/modulos/sistema/esquemas.js`, `api/src/plataforma/http/app.js`, `api/test/apoyo/app-prueba.js`, `api/test/integracion.test.js`, `api/test/usabilidad.test.js`, `frontend/src/pages/Mantenimiento.jsx`, `CONFIGURAR-CLIENTE.md`, `api/DESPLIEGUE.md`, `DEPLOY-WINDOWS.md`, `docs/diseno-port.md`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (campo nuevo `seguridad` en el endpoint aditivo `/api/sistema/estado`)

## Verificación
- Pruebas agregadas: 3 en `api/test/integracion.test.js`; 1 ajustada en `api/test/usabilidad.test.js`
- Ejecutado: sí. API 161/161, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 19/19.
- Prueba de humo real (API local, `DATA_DIR` temporal): `X-Install-Token` incorrecto → 403; instalación con cabecera correcta → 200; login admin; petición con `X-Forwarded-For` → `GET /api/sistema/estado` devuelve `seguridad {perfil: on-premise, claveFirma: generada, proxyConfiable: false, origenesCors: 0, proxySinConfigurar: true}` y el aviso de `TRUST_PROXY`; el log tiene la advertencia una sola vez.
- Revisado en: on-premise y servidor (variables simuladas; sin proxy real)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Postura en la salida, sin secretos | PASS |
| 2 | Valores por perfil | PASS |
| 3 | Aviso único y accionable; sin falsos avisos con proxy confiable | PASS (prueba + humo) |
| 4 | Panel muestra la postura | PASS (inspección + build) |
| 5 | Docs sin contradicción y con orientación | PASS |

## Pendientes
- El aviso de proxy puede dispararlo cualquiera que envíe `X-Forwarded-For` a mano (igual que el log existente); solo lo ve un ADMIN y no cambia ningún control.
- `.env.auth` (hash del secreto de recuperación) no viaja en el respaldo de BD: migrar de equipo solo con backup + uploads pierde la recuperación de root. Decisión del dueño (documentado en `api/DESPLIEGUE.md` § Secretos).
