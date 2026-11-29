# Instalación del servidor de la API de Inventario

Esta guía deja la API de Inventario funcionando en modo on-premise (un equipo servidor y clientes en la misma máquina o LAN fija). El cliente HTTP se entrega por separado: este repositorio solo publica la API. Para variables, secretos, proxy inverso con TLS y límites por IP, la referencia es [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md).

## Requisitos

| Requisito | Detalle |
| --- | --- |
| Docker Engine y Docker Compose v2 | En Windows se usa Docker Desktop; en Linux se puede usar `sudo` o agregar el usuario al grupo `docker`. |
| `curl` | Para comprobar el estado de la API. |
| Disco y memoria | Al menos 2 GB libres de disco y 2 GB de memoria (4 GB recomendados). |

Verificar antes de empezar:

```bash
docker version
docker compose version
```

`docker version` debe mostrar `Client` y `Server`. Si falta `Server`, esperar a que el motor esté listo; no reconstruir ni borrar volúmenes hasta que `docker info` funcione.

## Levantar el servicio

Desde la raíz del repositorio:

```bash
docker compose -f api/docker-compose.prod.yml up --build -d
docker compose -f api/docker-compose.prod.yml ps
```

El puerto se publica solo en `127.0.0.1:8080`. Para exponerlo en una LAN, cambiar explícitamente la sección `ports:` del compose. El contenedor declara `restart: "no"`: el arranque y la detención son siempre manuales.

Comprobar que la API responde:

```bash
curl http://127.0.0.1:8080/api/instalacion/estado
# {"pendiente":true} en una instalación nueva
```

Para detener sin perder datos:

```bash
docker compose -f api/docker-compose.prod.yml down
```

**No ejecutar** `down -v`: elimina el volumen `inventario-data`, es decir, base de datos, uploads, sesiones, logs y respaldos.

## Instalación inicial (una sola vez)

La API genera un token de instalación de un solo uso mientras la instalación está pendiente. Se escribe en `/data/install-token` y se imprime en el log de arranque como `Install token:`. Cambia en cada reinicio y se borra al completar la instalación.

```bash
#Desde la raíz del repositorio
docker compose -f api/docker-compose.prod.yml logs api | grep "Install token"
docker compose -f api/docker-compose.prod.yml exec api cat /data/install-token
```

`POST /api/instalacion/completar` es público y está exento de CSRF, pero exige ese token en la cabecera `X-Install-Token` (o en el campo `tokenInstalacion` del formulario). Acepta `multipart/form-data` con:

| Campo | Uso |
| --- | --- |
| `rootPassword` | Contraseña del usuario root (mínimo 8 caracteres). Obligatoria. |
| `adminPassword` | Contraseña del admin. Si se omite, se genera una temporal y se muestra una sola vez. |
| `db` | Opcional: archivo `.db` para inicializar/reemplazar la base. |
| `uploads` | Opcional: ZIP para inicializar la carpeta de imágenes. |

Ejemplo sin importar datos previos:

```bash
TOKEN="$(docker compose -f api/docker-compose.prod.yml exec -T api cat /data/install-token | tr -d '\r\n')"

curl -i -X POST http://127.0.0.1:8080/api/instalacion/completar \
  -H "X-Install-Token: $TOKEN" \
  -F 'rootPassword=contraseña-segura' \
  -F 'adminPassword=otra-contraseña-segura'
```

La respuesta incluye `usuario`, `secretoRecuperacion` y, si se generó, `adminPasswordTemporal`. Guardar el secreto de recuperación y la contraseña temporal en un lugar seguro: no se vuelven a mostrar. El secreto se conserva hasheado en `DATA_DIR` (`AUTH_SECRET_FILE`, por defecto `.env.auth`), fuera de la base.

Si se importan `db` y `uploads`, la API valida la base antes de abrirla (integridad, esquema y cadena de auditoría; C03) y extrae el ZIP sin permitir rutas fuera de la carpeta de destino. Tras la instalación, el endpoint queda cerrado de forma permanente.

## Datos en `/data`

```text
/data/inventario.db              base operativa (incluye la tabla auditoria)
/data/sesiones/sesiones.db       sesiones; solo hashes SHA-256 de los tokens
/data/uploads/                   archivos subidos
/data/uploads-backups/           copias del ZIP de imágenes
/data/backups/                   copias de la base
/data/logs/                      logs JSONL diarios
/data/install-token              token de instalación mientras esté pendiente
/data/.secreto-firma             clave HMAC generada por el servidor
/data/.env.auth                  secreto de recuperación hasheado
```

La clave HMAC y el secreto de recuperación se generan si faltan y nunca se versionan ni viajan en la imagen. `GET /api/instalacion/estado` debe responder `{"pendiente":false}` después de completar la instalación.

## Respaldos y restauración

La descarga requiere ADMIN o ROOT:

```bash
# Con cookie de sesión y token CSRF válidos (ver api/DESPLIEGUE.md)
curl -O -J -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8080/api/backup
curl -O -J -X POST -H "Authorization: Bearer $TOKEN" \
  -H "X-XSRF-TOKEN: $CSRF" http://127.0.0.1:8080/api/backup/exportar-uploads
```

Copiar ambos archivos fuera del equipo: son la única copia si falla el disco. Contienen datos sensibles, así que se guardan con el mismo cuidado que las contraseñas.

La restauración es manual y con el servicio detenido:

1. Descargar primero un respaldo actual.
2. Copiar el `.db` descargado como `restaurar-pendiente.db` en `/data`, junto a `inventario.db`.
3. Extraer el ZIP sobre `/data/uploads`, reemplazando los archivos.
4. Levantar el servicio con `docker compose -f api/docker-compose.prod.yml up -d`.

Al arrancar se aplica la validación C03 completa: firma SQLite, `integrity_check`, tablas, `esquema_version` contra las migraciones, objetos del esquema, triggers de auditoría, cadena de hashes y referencia ROOT. Un archivo inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db` y nunca se borra; la base actual queda intacta. Si la base restaurada no migra y la anterior era legible, se revierte desde `antes-de-restaurar-<marca>.db` en `backups/`. No existen endpoints HTTP para subir restauraciones ni reemplazo en caliente.

## Servidor detrás de proxy inverso

- El proxy termina TLS y es el único proceso expuesto a internet; el contenedor sigue publicando `127.0.0.1:8080`.
- `TRUST_PROXY` debe contener la IP con la que el proxy **llega al contenedor** (con Docker suele ser la puerta de enlace de la red, no `127.0.0.1`). Si falta, la API registra una vez `X-Forwarded-For received but TRUST_PROXY is empty` con el campo `ipProxy`.
- `CORS_ORIGENES` queda vacío si la SPA y la API se sirven desde el mismo dominio; si no, se enumeran orígenes exactos, nunca `*`. Los clientes detrás de HTTPS necesitan cookies `Secure`; HSTS se configura en el proxy.
- Los ejemplos de nginx, los límites por IP real y el resto de variables están en [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md).
- Completar la instalación antes de abrir el proxy: quien tenga el token puede crear el usuario root. Nunca enviar el token por un canal inseguro.

## Si algo falla

| Síntoma | Acción |
| --- | --- |
| No se puede conectar con Docker | Iniciar Docker, esperar `Engine running` y repetir `docker info`. |
| Puerto 8080 ocupado | Cerrar el proceso que lo usa o cambiar el mapeo en el compose. |
| La API no arranca | Revisar `docker compose -f api/docker-compose.prod.yml logs api`. El mensaje nombra la variable inválida, migración faltante, permisos de `/data`, disco lleno o puerto ocupado. |
| `{"pendiente":true}` después de instalar | La base no es la esperada o la instalación no terminó; revisar la respuesta de `/api/instalacion/completar` y la ruta `DATA_DIR`. |
| Token de instalación inválido | El servicio se reinició y generó otro. Volver a leerlo de `/data/install-token` o del log. |
| Restauración rechazada | Revisar `restaurar-pendiente.rechazado-<marca>.db` y los logs; la base actual sigue intacta. |
| Se olvidó la contraseña de admin | Usar el secreto de recuperación guardado al instalar, según [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md). |
