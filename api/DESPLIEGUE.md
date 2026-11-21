# Despliegue de la API Node (`api/`)

Dos perfiles con la misma imagen. La diferencia vive solo en variables de entorno validadas en
`src/config/index.js`; sin `api/.env` se aplica el perfil más seguro (on-premise).
`docker-compose.prod.yml` lee `api/.env` si existe (no se versiona).

| Perfil | Red | Qué configurar |
| --- | --- | --- |
| A. On-premise (1 cliente + 1 servidor) | `127.0.0.1:8080`, http en loopback, sin internet | Nada |
| B. Servidor | Proxy inverso con TLS delante | Ver "Variables del perfil servidor" |

```sh
cd api
docker compose -f docker-compose.prod.yml up -d --build
```

## Variables

| Variable | Default | Perfil | Para qué |
| --- | --- | --- | --- |
| `SECRETO_FIRMA` | vacío (se genera) | ambos | Clave HMAC de CSRF y URL firmadas. Déjela vacía |
| `SECRETO_FIRMA_FILE` | `.secreto-firma` (relativo a `DATA_DIR`) | ambos | Dónde se guarda la clave generada |
| `TRUST_PROXY` | vacío | servidor | IP o red del proxy, nunca `true` |
| `CORS_ORIGENES` | vacío | servidor | Orígenes exactos; vacío si la SPA sale de esta API |

Ejemplo de `api/.env` para el perfil servidor:

```dotenv
TRUST_PROXY=10.0.0.5
CORS_ORIGENES=
```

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
