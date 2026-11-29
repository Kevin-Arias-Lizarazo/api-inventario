# Iteración 2026-11-20 (1/5) — seguridad

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

## Investigación
Auditoría de `api/` contra `references/checklist.md` (ambos perfiles). Línea base: 122/122 pruebas,
`tsc` 0 errores, `eslint` 0 problemas.

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| `SECRETO_FIRMA` obligatorio, sin generación ni guía; el único valor visible es el de desarrollo, versionado en git. Copiarlo a producción permite falsificar URL firmadas de `/archivos` (fotos y firmas de empleados) sin sesión y tokens CSRF | `api/src/config/index.js:24`, `api/docker-compose.dev.yml:16`, `api/docker-compose.prod.yml` (no lo define), sin `.env` de ejemplo | P0 |
| `api/.env` no está en `.gitignore` | `.gitignore` | P1 |
| Instalación: `multer` acepta 20 MB sin autenticar antes de validar token o si ya se instaló | `api/src/modulos/instalacion/rutas.js:16-19`, `api/src/plataforma/http/ruta.js:212-215` | P2 |

Elegido: el P0.

## Requisitos (Given/When/Then)
1. Given `SECRETO_FIRMA` vacío, When arranca en cualquier perfil, Then genera una clave ≥ 256 bits en `DATA_DIR/.secreto-firma` con permisos 0600 y la reutiliza en reinicios.
2. Given `NODE_ENV=production` y `SECRETO_FIRMA` igual a un valor versionado o de baja entropía, When arranca, Then se detiene con un mensaje que nombra la variable sin repetir su valor.
3. Given `SECRETO_FIRMA` válido en el entorno, When arranca, Then se usa ese valor y no se escribe archivo.
4. Given `.secreto-firma` corrupto, When arranca, Then se detiene con un mensaje accionable (no rota en silencio).
5. Given desarrollo con el valor de `docker-compose.dev.yml`, When arranca, Then sigue funcionando.
6. La clave nunca aparece en el log.
7. Perfil on-premise y servidor: arranque sin `.env` funciona; `api/.env` no se puede versionar por error.

## Plan
- `api/src/config/index.js`: `SECRETO_FIRMA` opcional, `SECRETO_FIRMA_FILE`, rechazo de valores públicos/débiles en producción.
- Nuevo `api/src/plataforma/seguridad/secreto-firma.js`: leer o generar (`flag: 'wx'`, 0600).
- `api/src/main.js`: resolver la clave antes de crear CSRF y URL firmadas.
- Prueba `api/test/configuracion.test.js`; doc `api/DESPLIEGUE.md`; `.gitignore`.

## Hallazgo
- Prioridad: P0
- Perfiles: ambos
- Evidencia: `api/src/config/index.js:24`, `api/docker-compose.dev.yml:16`
- Riesgo o fricción: una clave HMAC pública permite leer archivos privados sin sesión y anular el CSRF.

## Cambio
- Archivos: `api/src/config/index.js`, `api/src/plataforma/seguridad/secreto-firma.js` (nuevo), `api/src/main.js`, `api/test/configuracion.test.js` (nuevo), `api/DESPLIEGUE.md` (nuevo), `.gitignore`
- Variables de entorno nuevas/cambiadas: `SECRETO_FIRMA` (ahora opcional, default vacío = generar; ambos perfiles), `SECRETO_FIRMA_FILE` (default `.secreto-firma` en `DATA_DIR`; ambos)
- Contrato HTTP afectado: no

## Verificación
- Pruebas agregadas: `api/test/configuracion.test.js` (6 pruebas)
- Ejecutado: sí. 128/128 pruebas, `tsc` 0, `eslint` 0. Arranque real con `NODE_ENV=production` sin secreto: genera `.secreto-firma`, `/api/instalacion/estado` responde, la clave no está en el log. Con el valor de desarrollo: se detiene con el mensaje esperado.
- Revisado en: on-premise (loopback) y servidor (solo variables; sin proxy real)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Genera y reutiliza, 0600 | PASS (modo verificado solo en POSIX; en Windows el test lo omite) |
| 2 | Rechaza valor público/débil en producción sin eco | PASS |
| 3 | Valor de entorno gana, sin archivo | PASS |
| 4 | Archivo corrupto detiene el arranque | PASS |
| 5 | Desarrollo sigue funcionando | PASS |
| 6 | La clave no se registra | PASS |
| 7 | Arranque sin `.env`; `.env` ignorado por git | PASS |

## Pendientes
- No se pudo crear `api/.env.example`: los archivos `.env*` están denegados por la configuración de permisos de la sesión. Las variables quedaron documentadas en `api/DESPLIEGUE.md`.
- `api/drizzle/sesiones/` no está versionado (lo ignora el patrón `sesiones/` de `.gitignore`): una imagen construida desde un clon limpio no arranca. Fuera del eje de seguridad; avisar al dueño.
- Siguiente: endurecer instalación (rechazar antes de procesar multipart) o perfil servidor (cookies `Secure`/origen tras proxy).
