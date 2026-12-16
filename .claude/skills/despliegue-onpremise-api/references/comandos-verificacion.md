# Comandos de despliegue y verificación

Ejecutar solo con "puedes ejecutar". Todos los comandos parten de la raíz del repositorio `api-inventario`.
Fuentes: [`docs/api-inventario/INSTALACION-SERVIDOR.md`](../../../../../docs/api-inventario/INSTALACION-SERVIDOR.md), [`docs/api-inventario/INSTRUCCIONES_DESPLIEGUE_LINUX.md`](../../../../../docs/api-inventario/INSTRUCCIONES_DESPLIEGUE_LINUX.md), [`docs/api-inventario/DESPLIEGUE.md`](../../../../../docs/api-inventario/DESPLIEGUE.md).

## 1. Requisitos

```bash
docker version           # debe mostrar Client y Server
docker compose version
curl --version
```

Si falta `Server` o `docker info` falla, el problema está en el motor Docker: esperar a que esté listo. No reconstruir ni tocar volúmenes hasta que `docker info` funcione. En Linux, si el usuario no accede al daemon: `sudo usermod -aG docker "$USER"` y volver a entrar (mientras tanto, anteponer `sudo`).

## 2. Arranque manual

```bash
docker compose -f api/docker-compose.prod.yml build
docker compose -f api/docker-compose.prod.yml up -d
docker compose -f api/docker-compose.prod.yml ps
```

El primer arranque crea el volumen `inventario-data`. El puerto queda publicado solo en `127.0.0.1:8080`.

## 3. Comprobación de arranque

```bash
curl --fail http://127.0.0.1:8080/api/instalacion/estado
# {"pendiente":true} en una base nueva; {"pendiente":false} tras instalar
```

Postura sin secretos (requiere sesión ADMIN o ROOT): `GET /api/sistema/estado` informa perfil (`TRUST_PROXY` configurado o no), origen de la clave de firma (`generada` o `entorno`), cantidad de orígenes CORS y un aviso si llegan peticiones con `X-Forwarded-For` sin `TRUST_PROXY`.

## 4. Instalación inicial (una sola vez)

El token de un solo uso se escribe en `/data/install-token` y en el log de arranque como `Install token:`; cambia en cada reinicio y se borra al completar la instalación.

```bash
docker compose -f api/docker-compose.prod.yml logs api | grep "Install token"
docker compose -f api/docker-compose.prod.yml exec api cat /data/install-token
```

```bash
TOKEN="$(docker compose -f api/docker-compose.prod.yml exec -T api cat /data/install-token | tr -d '\r\n')"
curl -i -X POST http://127.0.0.1:8080/api/instalacion/completar \
  -H "X-Install-Token: $TOKEN" \
  -F 'rootPassword=contraseña-segura' \
  -F 'adminPassword=otra-contraseña-segura'
```

- Campos opcionales: `db` (archivo `.db`) y `uploads` (ZIP). La base importada se valida con C03 antes de abrirla.
- La respuesta trae `usuario`, `secretoRecuperacion` y, si se generó, `adminPasswordTemporal`: se muestran una sola vez y se guardan fuera del equipo.
- Completar la instalación **antes** de abrir el proxy a internet. Después, el endpoint responde `400 La instalación ya fue completada`.

## 5. Detener y volver a iniciar

```bash
docker compose -f api/docker-compose.prod.yml stop    # conserva los datos
docker compose -f api/docker-compose.prod.yml start
docker compose -f api/docker-compose.prod.yml down    # también conserva los datos
```

**Nunca** `down -v`: elimina el volumen `inventario-data` con la base, los uploads, las sesiones, los logs y los respaldos.

## 6. Diagnóstico

```bash
docker compose -f api/docker-compose.prod.yml logs -f api
docker compose -f api/docker-compose.prod.yml exec api ls -la /data
```

| Síntoma | Acción |
| --- | --- |
| No se puede conectar con Docker | Iniciar Docker, esperar `Engine running` y repetir `docker info` |
| Puerto 8080 ocupado | Cerrar el proceso que lo usa o cambiar el mapeo en el compose |
| La API no arranca | Leer el primer mensaje del log: variable inválida, migración faltante, permisos de `/data`, disco lleno o puerto ocupado |
| `{"pendiente":true}` tras instalar | La base no es la esperada o la instalación no terminó; revisar la respuesta de `/api/instalacion/completar` y la ruta `DATA_DIR` |
| Token de instalación inválido | El servicio se reinició y generó otro; volver a leerlo de `/data/install-token` o del log |
| Aviso `X-Forwarded-For received but TRUST_PROXY is empty` | Usar el campo `ipProxy` del aviso como valor de `TRUST_PROXY` y reiniciar a mano |
| Se olvidó la contraseña de admin | Recuperación desde la pantalla de inicio de sesión con el secreto de recuperación (`POST /api/auth/cambiar-contrasena-usuario` con `secretoRoot`); queda auditado |

## 7. Verificación del perfil B (proxy)

- El proxy reenvía `Host`, `X-Forwarded-For` y `X-Forwarded-Proto`; `proxy_buffering off` para SSE `/api/cambios/suscripcion`.
- `TRUST_PROXY` contiene la IP con la que el proxy llega al contenedor (con Docker suele ser la puerta de enlace de la red, no `127.0.0.1`).
- `CORS_ORIGENES` vacío si la SPA y la API comparten dominio; si no, orígenes exactos.
- Tras el cambio, repetir `GET /api/sistema/estado` y confirmar que el aviso de proxy desaparece.
