# Despliegue de la API Node (`api/`)

Dos perfiles con la misma imagen. La diferencia vive solo en variables de entorno validadas en
`src/config/index.js`; sin `api/.env` se aplica el perfil más seguro (on-premise).
`docker-compose.prod.yml` lee `api/.env` si existe (no se versiona).

| Perfil | Red | Qué configurar |
| --- | --- | --- |
| A. On-premise (1 cliente + 1 servidor) | `127.0.0.1:8080`, http en loopback, sin internet | Nada |
| B. Servidor | Proxy inverso con TLS delante | Ver "Variables" y "Perfil servidor: proxy inverso" |

Qué guía leer:

| Quién | Guía |
| --- | --- |
| Operador on-premise en Windows (paso a paso, sin terminal salvo un comando) | Guía vigente: [`../INSTALACION-SERVIDOR.md`](../INSTALACION-SERVIDOR.md) y [`../README.md`](../README.md). `CONFIGURAR-CLIENTE.md` existe solo como archivo histórico en el repositorio paraguas. |
| Administrador del perfil servidor, o quien necesite el detalle de variables y secretos | Este archivo |
| Backend Java actual (opciones A/B) | `DEPLOY-WINDOWS.md` es histórico del repositorio paraguas; para el despliegue vigente en Linux use [`../INSTRUCCIONES_DESPLIEGUE_LINUX.md`](../INSTRUCCIONES_DESPLIEGUE_LINUX.md) y [`../README.md`](../README.md). |

En ambos perfiles, **Administración → Mantenimiento → Estado del sistema** (`GET /api/sistema/estado`,
ADMIN/ROOT) muestra la postura sin secretos: perfil (`TRUST_PROXY` configurado o no), origen de la clave de
firma (`generada` o `entorno`), cantidad de orígenes CORS y un aviso si llegan peticiones con
`X-Forwarded-For` sin `TRUST_PROXY`.

```sh
cd api
docker compose -f docker-compose.prod.yml up -d --build
```

## Variables

| Variable | Default | Perfil | Para qué |
| --- | --- | --- | --- |
| `SECRETO_FIRMA` | vacío (se genera) | ambos | Clave HMAC de CSRF y URL firmadas. Déjela vacía (`scripts/Instalar-Api.ps1` ya no la escribe) |
| `SECRETO_FIRMA_FILE` | `.secreto-firma` (relativo a `DATA_DIR`) | ambos | Dónde se guarda la clave generada |
| `HOST` | `127.0.0.1` | ambos | Interfaz donde escucha. Fuera de Docker solo este equipo; la imagen y los `docker-compose*.yml` fijan `0.0.0.0` **dentro** del contenedor y publican el puerto en `127.0.0.1:8080`. Vacío equivale a `127.0.0.1` |
| `TRUST_PROXY` | vacío (no confía en ningún proxy) | servidor | IP, CIDR o `loopback` del proxy; se valida al arrancar |
| `CORS_ORIGENES` | vacío | servidor | Orígenes exactos; se valida al arrancar; vacío si la SPA sale de esta API |
| `APP_BACKUPS_DIR` | `backups` (relativo a `DATA_DIR`) | ambos | Carpeta de las copias `.db` y de las copias `antes-de-restaurar-*`/`antes-de-migrar-*`. Por defecto `/data/backups` en Docker |
| `APP_UPLOADS_BACKUPS_DIR` | `uploads-backups` (relativo a `DATA_DIR`) | ambos | Carpeta del ZIP de uploads exportado; el archivo se conserva. No puede quedar dentro de `DATA_DIR/tmp`, que se vacía en cada arranque |

Ejemplo de `api/.env` para el perfil servidor:

```dotenv
TRUST_PROXY=10.0.0.5
CORS_ORIGENES=
```

## Perfil servidor: proxy inverso

- `TRUST_PROXY` acepta solo IP, rango CIDR (`172.18.0.0/16`) o `loopback`/`linklocal`/`uniquelocal`.
  `true`, `*` o un número de saltos detienen el arranque: confiar en cualquiera deja falsificar la IP
  con `X-Forwarded-For` y saltarse el bloqueo de login por IP.
- Si el proxy corre en el mismo equipo y entra por el puerto publicado `127.0.0.1:8080`, el contenedor
  lo ve con la IP de la puerta de enlace de la red Docker. Si llega `X-Forwarded-For` sin
  `TRUST_PROXY`, la API escribe una vez el aviso `X-Forwarded-For received but TRUST_PROXY is empty`
  con el campo `ipProxy`: esa es la IP que va en `TRUST_PROXY`. Sin ese ajuste todos los usuarios
  comparten la IP del proxy y 30 claves fallidas bloquean el login de todos durante 15 minutos.
- `CORS_ORIGENES` acepta solo orígenes exactos (`https://inventario.empresa.com`), sin `*`, ruta ni
  barra final. Déjelo vacío si la SPA se sirve desde la misma API.
- El proxy debe reenviar `Host` y `X-Forwarded-Proto`: la API compara el `Origin` de cada escritura
  con `protocolo://host` y marca las cookies `Secure` solo si sabe que la petición llegó por HTTPS.
- HSTS se configura en el proxy.

Ejemplo nginx:

```nginx
server {
  listen 443 ssl;
  server_name inventario.empresa.com;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  client_max_body_size 12m;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;           # SSE /api/cambios/suscripcion
    proxy_read_timeout 1h;
  }
}
```

## Instalación

- `POST /api/instalacion/completar` es público (lo protege el token de `/data/install-token`). Una vez
  instalado, responde `400 La instalación ya fue completada` **antes** de leer el cuerpo, así nadie
  puede subir 20 MB anónimos a `/tmp` (tmpfs en memoria con `docker-compose.prod.yml`).
- Mientras está pendiente, la pantalla de instalación envía el token también en la cabecera
  `X-Install-Token`; la API la verifica **antes** de leer el cuerpo y responde `403 Token de instalación
  inválido` sin recibir los archivos. Un cliente que solo manda el campo `tokenInstalacion` (contrato
  original) sigue funcionando, pero su cuerpo se lee antes de validar el token.
- En el perfil servidor, complete la instalación antes de abrir el proxy a internet: un cliente que omite
  la cabecera todavía puede subir hasta 20 MB por petición mientras la instalación esté pendiente (sin el
  token no instala). Exigir la cabecera cambiaría el contrato C3: decisión del dueño.

## Límites de peticiones

- `LIMITE_GLOBAL_POR_MINUTO` (600) cuenta toda petición a `/api`, incluida la suscripción SSE
  `/api/cambios/suscripcion`: una conexión abierta cuenta una sola vez, y los reintentos anónimos
  (401 sin `sse_token`) quedan limitados. `LIMITE_AUTH_POR_MINUTO` (30) aplica a `/api/auth` e
  `/api/instalacion`. Ambos son por IP: detrás de un proxy sin `TRUST_PROXY` todos comparten la IP
  del proxy.

## Login bloqueado y auditoría

- Cada clave fallida queda en la auditoría (`auth.login_fallido`). Tras 30 fallos en 15 minutos la IP
  queda bloqueada; mientras dure el bloqueo, los rechazos se auditan **una vez por IP y ventana** con
  motivo `Demasiados intentos`, no uno por petición: la auditoría es permanente y un cliente anónimo
  no debe poder hacerla crecer sin límite. El detalle de cada petición sigue en el log de accesos
  JSONL (`/data/logs`, retención `LOG_RETENCION_DIAS`).

## Secretos en `/data`

| Archivo | Qué es | Origen |
| --- | --- | --- |
| `/data/.secreto-firma` | Clave HMAC de CSRF y de las URL firmadas de `/archivos` | Se genera en el primer arranque (384 bits, permisos 0600) si `SECRETO_FIRMA` está vacío |
| `/data/.env.auth` | Hash bcrypt del secreto de recuperación de root | Instalación |
| `/data/install-token` | Token de un solo uso para completar la instalación | Arranque con instalación pendiente; se borra al instalar |

- No ponga `SECRETO_FIRMA` en `docker-compose*.yml` ni en git. Si lo fija, use 32+ caracteres
  aleatorios (`openssl rand -base64 48`). Con `NODE_ENV=production` el arranque se detiene si recibe
  un valor de ejemplo del repositorio o uno de baja entropía (el mensaje no repite el valor).
- Si `/data/.secreto-firma` se daña, el arranque se detiene con un mensaje. Bórrelo para generar otro:
  las sesiones siguen; las URL de fotos y el token CSRF se renuevan al recargar la página.
- Los respaldos de BD (`/api/backup`) no incluyen estos archivos. Una copia del volumen `/data` sí:
  guárdela como dato sensible.

## Backup y restauración

Dos descargas, ambas ADMIN/ROOT y auditadas:

- `GET /api/backup`: copia en caliente del SQLite en `APP_BACKUPS_DIR` (por defecto `/data/backups`) y
  la descarga. La copia queda en disco.
- `POST /api/backup/exportar-uploads`: ZIP de los archivos regulares de `APP_UPLOADS_DIR`; se guarda en
  `APP_UPLOADS_BACKUPS_DIR` (por defecto `/data/uploads-backups`) y se descarga. El ZIP no se borra al
  terminar la descarga.

No hay endpoints para subir un respaldo: `POST /api/backup/restaurar` y `POST /api/backup/restaurar-uploads`
ya no existen. La restauración es manual, con el servicio detenido:

1. **Base de datos**: copiar el `.db` como `restaurar-pendiente.db` en `DATA_DIR`, junto a
   `inventario.db`. Al arrancar, antes de abrir la base, el staging se inspecciona con la validación C03
   completa; si es inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db` (no se borra), se
   registra `backup.restauracion_rechazada` y la base actual queda intacta. Si es válido se intercambia y,
   si no se puede preparar (migración fallida) y la base anterior era legible, se vuelve a la anterior
   `antes-de-restaurar-<marca>.db` de `APP_BACKUPS_DIR`, se registra `backup.restauracion_fallida` y el
   servicio arranca igual; si la anterior estaba corrupta (apartada como `<base>.corrupta-<marca>.db`), el
   arranque se detiene y se conservan la restaurada y la copia dañada.
2. **Imágenes y archivos**: extraer el ZIP sobre `APP_UPLOADS_DIR` (por defecto `/data/uploads`),
   reemplazando los archivos. No hay reemplazo en caliente.

En ambos casos, detener y volver a iniciar el contenedor con el método habitual (`docker compose stop` /
`start` o los botones de Docker Desktop) y conservar el backup descargado hasta comprobar que los datos
quedaron bien.
