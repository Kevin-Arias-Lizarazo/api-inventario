# Despliegue manual en Linux

La API de Inventario se despliega con el compose productivo de este repositorio: `api/docker-compose.prod.yml`. El arranque y la detención son manuales; el contenedor declara `restart: "no"`. No hay compilación de cliente, JAR ni scripts de instalación que recrear.

## Requisitos

```bash
docker version
docker compose version
curl --version
```

`docker version` debe mostrar `Client` y `Server`. Si el usuario no puede acceder al daemon:

```bash
sudo usermod -aG docker "$USER"
```

Cerrar sesión y volver a entrar después. Mientras tanto, anteponer `sudo` a los comandos `docker compose`.

## Construir y levantar

Desde la raíz del repositorio:

```bash
docker compose -f api/docker-compose.prod.yml build
docker compose -f api/docker-compose.prod.yml up -d
docker compose -f api/docker-compose.prod.yml ps
```

El primer arranque crea el volumen `inventario-data`. La API queda publicada solo en `127.0.0.1:8080`; para LAN o internet se necesita un proxy inverso, descrito en [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md).

Comprobar readiness:

```bash
curl --fail http://127.0.0.1:8080/api/instalacion/estado
# {"pendiente":true} en una base nueva
```

La instalación inicial (token de un solo uso, root/admin y secretos) está en [`INSTALACION-SERVIDOR.md`](INSTALACION-SERVIDOR.md).

## Detener y reiniciar

```bash
docker compose -f api/docker-compose.prod.yml down       # conserva los datos
docker compose -f api/docker-compose.prod.yml stop       # también conserva los datos
docker compose -f api/docker-compose.prod.yml start
```

**No ejecutar** `docker compose -f api/docker-compose.prod.yml down -v`: elimina el volumen `inventario-data` con la base, los uploads, las sesiones, los logs y los respaldos.

## Diagnóstico

```bash
docker compose -f api/docker-compose.prod.yml logs -f api
docker compose -f api/docker-compose.prod.yml exec api cat /data/install-token
docker compose -f api/docker-compose.prod.yml exec api ls -la /data
```

Si `docker info` falla, el problema está en Docker y no en la API: reiniciar el motor y volver a comprobar antes de reconstruir o tocar volúmenes. Si la API no arranca, el primer mensaje del log indica la causa (configuración inválida, migraciones faltantes, permisos de `/data`, disco lleno o puerto ocupado).

## Desarrollo y pruebas

```bash
# Recarga de código; sin SPA ni build de cliente
docker compose -f api/docker-compose.dev.yml up --build

# Base temporal en tmpfs; suite node --test y contratos HTTP de API
docker compose -f api/docker-compose.test.yml up --build \
  --abort-on-container-exit --exit-code-from pruebas
```

Las suites que importan el cliente HTTP de otro repositorio quedaron fuera del compose de pruebas; el detalle está en [`README.md`](README.md). Los comandos locales de pnpm también están allí.
