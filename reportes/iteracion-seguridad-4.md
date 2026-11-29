# Iteración 2026-11-20 (4/5) — seguridad

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Estado tras la iteración 3 (136/136, `tsc` 0, `eslint` 0). Revisado de nuevo el flujo anónimo
(login, recuperación, instalación) y el manejador de errores (`api/src/plataforma/http/errores.js`, sin trazas).

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| Con la IP bloqueada, **cada** login rechazado escribe un evento permanente en `auditoria` (solo inserción, nunca se borra). Sin sesión, una IP llega a ~43 000 filas/día (límite de auth 30/min) y varias IP lo multiplican: crecimiento sin límite de la BD y ruido que tapa eventos reales | `api/src/modulos/auth/casos-de-uso.js:108-110`, triggers de solo inserción en `api/drizzle/principal/0001_auditoria_seguridad.sql`, `api/src/plataforma/seguridad/limites.js` (30/min) | P1 (explotable sin sesión; auditoría) |
| Instalación procesa multipart anónimo antes de validar | `api/src/modulos/instalacion/rutas.js:16-19` | P2 |
| Exclusión del SSE en el límite global no funciona | `api/src/plataforma/seguridad/limites.js:91` | P2 |
| Restaurar no pide confirmar la contraseña del admin (diseño §Backup) | `api/src/modulos/respaldo/rutas.js:65-73` | P1, pero cambia el contrato HTTP: queda para el dueño |

Elegido: el crecimiento de la auditoría por peticiones anónimas.

## Requisitos (Given/When/Then)
1. Given 30 fallos desde una IP, Then hay 30 eventos `auth.login_fallido` (sin cambio).
2. Given la IP bloqueada, When llegan 200 peticiones más, Then se rechazan todas con "Demasiados intentos" y se agrega **un** evento.
3. Given otra IP bloqueada, Then recibe su propio evento único.
4. Given que pasa la ventana (15 min), When la IP vuelve a bloquearse, Then se audita de nuevo una vez.
5. Given el retardo progresivo por usuario, Then sigue rechazando y la clave correcta funciona al terminar el retardo.
6. La cadena de hashes sigue verificando; ambos perfiles (la IP es `req.ip`, real tras proxy con `TRUST_PROXY`).

## Plan
- `api/src/plataforma/seguridad/intentos-login.js`: `primerRechazo(ip)` persistente (tipo `rechazo` en `intentos_login`, sin migración; se purga con el resto).
- `api/src/modulos/auth/casos-de-uso.js`: auditar el rechazo solo si `primerRechazo` es verdadero (puerto nuevo en el `@typedef`).
- Prueba `api/test/auth-intentos.test.js` con BD en memoria, bitácora real y reloj controlado.
- `api/DESPLIEGUE.md`.

## Hallazgo
- Prioridad: P1
- Perfiles: ambos
- Evidencia: `api/src/modulos/auth/casos-de-uso.js:108-110`
- Riesgo o fricción: un cliente anónimo hace crecer sin límite la tabla permanente de auditoría.

## Cambio
- Archivos: `api/src/plataforma/seguridad/intentos-login.js`, `api/src/modulos/auth/casos-de-uso.js`, `api/test/auth-intentos.test.js` (nuevo), `api/DESPLIEGUE.md`
- Variables de entorno nuevas/cambiadas: ninguna
- Contrato HTTP afectado: no (mismos códigos y mensajes)

## Verificación
- Pruebas agregadas: `api/test/auth-intentos.test.js` (2)
- Ejecutado: sí. 138/138, `tsc` 0, `eslint` 0. Prueba de mutación: quitando la condición de `primerRechazo` las 2 pruebas fallan.
- Revisado en: on-premise y servidor (misma lógica por `req.ip`)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | 30 fallos = 30 eventos | PASS |
| 2 | 200 rechazos bloqueados = 1 evento | PASS |
| 3 | Otra IP, su propio evento | PASS |
| 4 | Tras la ventana se audita otra vez | PASS |
| 5 | Retardo por usuario intacto; clave correcta entra después | PASS |
| 6 | Cadena verificable; independiente del perfil | PASS |

## Pendientes
- Restaurar con confirmación de contraseña: requiere cambiar el contrato HTTP; decisión del dueño.
- Siguiente: cerrar instalación antes de procesar multipart (P2).
