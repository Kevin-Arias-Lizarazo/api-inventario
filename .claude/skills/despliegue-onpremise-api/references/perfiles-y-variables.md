# Perfiles y variables de despliegue

Base de las rutas: la raíz del repositorio `api-inventario` para `api/...`, y la raíz del paraguas para `docs/api-inventario/...`.
Fuentes: [`docs/api-inventario/DESPLIEGUE.md`](../../../../../docs/api-inventario/DESPLIEGUE.md), [`api/src/config/index.js`](../../../../api/src/config/index.js), [`api/docker-compose.prod.yml`](../../../../api/docker-compose.prod.yml).

## Perfiles

| Perfil | Red | Qué configurar |
| --- | --- | --- |
| A. On-premise (1 cliente + 1 servidor) | `127.0.0.1:8080`, http en loopback, sin internet | Nada (opcional: `HOST` para LAN, `SPA_DIR`) |
| B. Servidor | Proxy inverso con TLS delante | `TRUST_PROXY` y `CORS_ORIGENES` |

`GET /api/sistema/estado` (ADMIN/ROOT) informa el perfil activo como `servidor` cuando `TRUST_PROXY` tiene valores, o `on-premise` cuando está vacío.

## Variables

| Variable | Default | Perfil | Para qué |
| --- | --- | --- | --- |
| `HOST` | `127.0.0.1` (vacío equivale al default) | ambos | Interfaz donde escucha. La imagen y los compose fijan `0.0.0.0` **dentro** del contenedor y publican solo `127.0.0.1:8080` en el host |
| `TRUST_PROXY` | vacío (no confía en ningún proxy) | servidor | IP, CIDR o `loopback`/`linklocal`/`uniquelocal` del proxy; se valida al arrancar |
| `CORS_ORIGENES` | vacío | servidor | Orígenes exactos separados por coma; vacío si la SPA sale de esta API |
| `SPA_DIR` | vacío | ambos | Carpeta con `index.html` para servir la SPA desde la API; si falta o no contiene `index.html`, la API arranca igual y sirve solo HTTP |
| `DATA_DIR` | `./data` (en Docker, `/data`) | ambos | Raíz de la base, uploads, logs, respaldos y secretos; no puede quedar vacía |
| `APP_BACKUPS_DIR` | `backups` (relativo a `DATA_DIR`; en Docker `/data/backups`) | ambos | Copias `.db` y las copias `antes-de-restaurar-*` / `antes-de-migrar-*` |
| `APP_UPLOADS_BACKUPS_DIR` | `uploads-backups` (relativo a `DATA_DIR`) | ambos | ZIP de uploads exportado; no puede quedar dentro de `DATA_DIR/tmp` |
| `APP_UPLOADS_DIR` | `uploads` (relativo a `DATA_DIR`) | ambos | Archivos subidos; no puede ser `DATA_DIR` ni solaparse con respaldos, logs, sesiones o la cola de nube |
| `SECRETO_FIRMA` | vacío (se genera) | ambos | Clave HMAC de CSRF y URLs firmadas; si se define, 32+ caracteres aleatorios |
| `SECRETO_FIRMA_FILE` | `secreto-firma` (relativo a `DATA_DIR`) | ambos | Dónde se guarda la clave generada; el archivo anterior `.secreto-firma` se lee una vez por compatibilidad |
| `AUTH_RECOVERY_SECRET` | vacío (se genera en la instalación) | ambos | Secreto de recuperación de root; si se define, 24+ caracteres |
| `PASSWORD_MIN` | `8` | ambos | Longitud mínima de contraseña (rango 8–72) |
| `LOG_NIVEL` | `info` | ambos | `fatal`, `error`, `warn`, `info`, `debug`, `trace` o `silent` |
| `LOG_RETENCION_DIAS` | `90` | ambos | Retención del log de accesos JSONL (1–3650 días) |
| `LIMITE_GLOBAL_POR_MINUTO` | `600` | ambos | Peticiones a `/api` por IP (mínimo 10) |
| `LIMITE_AUTH_POR_MINUTO` | `30` | ambos | Peticiones a `/api/auth` e `/api/instalacion` por IP (mínimo 5) |
| `NUBE_SYNC_HABILITADA` | `false` | ambos | Emisor de sincronización con la nube; solo `true` o `false` (otro valor detiene el arranque) |
| `NUBE_URL` | vacío | ambos | URL base de la nube (dominio y puerto); si falta se usa `DATA_DIR/nube-url` (archivo 0600) |
| `NUBE_COLA_FILE` | `nube/cola.db` (relativo a `DATA_DIR`) | ambos | Archivo SQLite de la cola de salida |
| `NUBE_CREDENCIAL_FILE` | `nube-credencial` (relativo a `DATA_DIR`) | ambos | Archivo 0600 con la credencial de instalación |
| `INSTALL_TOKEN` | — | solo pruebas | Token fijo de instalación; **rechazado en producción** |

Uso en producción: `INSTALL_TOKEN` prohibido, `SECRETO_FIRMA` con valor de ejemplo del repositorio prohibido, y `SECRETO_FIRMA`/`AUTH_RECOVERY_SECRET` vacíos para que el servidor genere y persista las claves.

## Cómo se valida al arrancar

- `TRUST_PROXY`: solo IP, rango CIDR (`172.18.0.0/16`) o las palabras `loopback`, `linklocal`, `uniquelocal`. `true`, `*` o un número de saltos detienen el arranque: confiar en cualquiera permite falsificar la IP con `X-Forwarded-For` y saltar el bloqueo de login por IP.
- `CORS_ORIGENES`: solo `protocolo://host[:puerto]` exacto; sin `*`, ruta ni barra final. Se admite lista separada por coma.
- Ninguna ruta persistente puede apuntar a `DATA_DIR/tmp`: esa carpeta es temporal (0700) y se vacía en cada arranque.
- Una variable inválida detiene el arranque con un mensaje en español que nombra la variable y la ayuda a aplicar, sin repetir su valor.

## Secretos en `/data`

| Archivo | Qué es | Origen |
| --- | --- | --- |
| `/data/secreto-firma` | Clave HMAC de CSRF y de las URL firmadas de `/archivos` | Se genera en el primer arranque (0600) si `SECRETO_FIRMA` está vacío |
| `/data/.env.auth` | Hash bcrypt del secreto de recuperación de root | Instalación |
| `/data/install-token` | Token de un solo uso para completar la instalación | Arranque con instalación pendiente; se borra al instalar |
| `/data/nube-credencial` | Credencial de instalación en la nube (`NUBE_CREDENCIAL_FILE`) | 0600, junto a la configuración de sincronización |

- Si `/data/secreto-firma` se daña, el arranque se detiene con un mensaje: borrarlo y reiniciar genera otro (las sesiones siguen; el token CSRF y las URL de fotos se renuevan al recargar).
- Las descargas de `/api/backup` no incluyen estos archivos; una copia del volumen `/data` sí, y se guarda como dato sensible.

## Hechos del compose productivo (`api/docker-compose.prod.yml`)

- Misma imagen base con `target: final`, `read_only: true`, `tmpfs: [/tmp]` y único volumen persistente `inventario-data` montado en `/data`.
- Publica `127.0.0.1:8080:8080`; `HOST=0.0.0.0` solo dentro del contenedor.
- `restart: "no"` y `logging` `json-file` con rotación `20m` × 5 archivos.
- `env_file: ./.env` es opcional (`required: false`): sin archivo corre el perfil A.
- Los temporales de subida viven en `/data/tmp` (disco, 0700), no en el `/tmp` tmpfs.

## Proxy inverso (perfil B)

- El proxy termina TLS y es el único expuesto; el contenedor sigue en `127.0.0.1:8080`.
- Debe reenviar `Host` y `X-Forwarded-Proto`: la API compara el `Origin` de cada escritura con `protocolo://host` y marca las cookies `Secure` solo si sabe que la petición llegó por HTTPS.
- HSTS se configura en el proxy. El ejemplo de nginx (TLS, `client_max_body_size 12m`, `proxy_buffering off` para SSE, `proxy_read_timeout 1h`) está en `docs/api-inventario/DESPLIEGUE.md`.
- Sin `TRUST_PROXY`, todos los usuarios comparten la IP del proxy y 30 claves fallidas bloquean el login de todos durante 15 minutos.
