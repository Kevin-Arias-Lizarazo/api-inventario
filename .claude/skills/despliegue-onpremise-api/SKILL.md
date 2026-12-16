---
name: despliegue-onpremise-api
description: "Trigger: desplegar, despliegue, on-premise, proxy inverso, TLS, TRUST_PROXY, CORS_ORIGENES, SPA_DIR, variables de entorno. Verifica y aplica el perfil de despliegue de la API de Inventario."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando el usuario pida desplegar, revisar o diagnosticar la API de Inventario (`api-inventario/api/`): elegir perfil A (on-premise) o B (servidor), definir variables, publicar detrás de un proxy con TLS, servir la SPA con `SPA_DIR` o comprobar el arranque manual.

## Hard Rules

- `../../../../docs/api-inventario/reglas.md` manda; si el pedido lo contradice, preguntar una vez.
- Arranque y detención manuales: `restart: "no"` en todo compose; prohibido cualquier otro valor y todo registro de arranque automático (clave `Run`, carpeta de Inicio, tareas programadas).
- Prohibido `docker compose down -v`: destruye `inventario-data` (base, uploads, sesiones, logs, respaldos). Usar `down`, `stop`, `start`.
- El perfil vive solo en variables validadas en `api/src/config/index.js`; configuración inválida detiene el arranque. Sin `api/.env` corre el perfil más seguro: `HOST=127.0.0.1`, sin `TRUST_PROXY`, `CORS_ORIGENES` vacío.
- Secretos: `SECRETO_FIRMA` y `AUTH_RECOVERY_SECRET` vacíos (se generan en `/data`); `INSTALL_TOKEN` prohibido en producción; nunca en compose, git ni en la respuesta.
- No ejecutar `docker`, `curl` ni pruebas sin "puedes ejecutar"; sin permiso, entregar comandos sin ejecutarlos. Endurecer la postura es una iteración: usar `iterar-seguridad-usabilidad`.

## Decision Gates

| Situación | Acción |
| --- | --- |
| 1 cliente + 1 servidor, loopback o LAN fija | Perfil A: sin variables obligatorias; `HOST` solo si se publica en LAN |
| Proxy inverso con TLS delante | Perfil B: `TRUST_PROXY` con la IP o CIDR con que el proxy llega al contenedor; `CORS_ORIGENES` exactos o vacío |
| `X-Forwarded-For` sin `TRUST_PROXY` | Leer el aviso `X-Forwarded-For received but TRUST_PROXY is empty` y usar su campo `ipProxy` |
| La SPA sale de la misma API | `SPA_DIR` a la carpeta con `index.html`; si falta, la API arranca y sirve solo HTTP |
| Sincronización con la nube | `NUBE_SYNC_HABILITADA=false` por defecto; `NUBE_URL` por entorno o `DATA_DIR/nube-url` |

## Execution Steps

1. Elegir perfil y revisar en `references/perfiles-y-variables.md` solo sus variables; validar valores (`HOST` vacío = `127.0.0.1`; `TRUST_PROXY` IP, CIDR o `loopback`/`linklocal`/`uniquelocal`, nunca `true` ni `*`; `CORS_ORIGENES` exactos).
2. Con "puedes ejecutar", correr `references/comandos-verificacion.md`: build, `up -d`, `ps` y `curl --fail http://127.0.0.1:8080/api/instalacion/estado`.
3. Leer la postura sin secretos en `GET /api/sistema/estado` (ADMIN/ROOT): perfil, clave de firma, orígenes CORS, aviso de proxy.
4. Completar la instalación antes de abrir el proxy y confirmar `{"pendiente":false}`.
5. Si el arranque falla, el primer mensaje del log nombra la causa (variable inválida, migración faltante, permisos de `/data`, disco lleno, puerto ocupado). Dejar el servicio en marcha o detenido según lo pidió el operador.

## Output Contract

- Perfil aplicado (A o B) y por qué; variables definidas y su origen (`api/.env`, compose o valor por defecto), sin secretos.
- Comprobación de arranque manual con resultado observado (`ps`, `curl`, postura) o "no ejecutado: falta puedes ejecutar".
- Riesgos abiertos: proxy sin `TRUST_PROXY`, CORS con `*`, puerto fuera de `127.0.0.1`, `SPA_DIR` ausente.

## References

- `references/perfiles-y-variables.md` — variables por perfil, secretos y validaciones.
- `references/comandos-verificacion.md` — arranque, instalación, comprobación y diagnóstico.
- `../../../../docs/api-inventario/DESPLIEGUE.md` — fuente de variables y proxy inverso.
- `../../../../docs/api-inventario/reglas.md` — reglas no negociables (3.1, 3.2, 7).
- `../../../../docs/api-inventario/INSTALACION-SERVIDOR.md` — guía on-premise del operador.
