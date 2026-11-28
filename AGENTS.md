# Instrucciones del proyecto

Inventario: SQLite + Spring Boot (backend) + React/Vite (frontend).

> **Tareas pendientes**: el roadmap de funcionalidades a implementar (prestaciones y tipos de contrato, archivo base de siembra, detalle de proyecto con costo, etc.) vive en [`ROADMAP.md`](ROADMAP.md). Revisar allí antes de empezar una sesión de desarrollo.

## Skills del proyecto

| Skill | Cuándo | Ruta |
| --- | --- | --- |
| `iterar-seguridad-usabilidad` | Iterar mejoras de seguridad y usabilidad válidas para despliegue en servidor y on-premise (1 cliente + 1 servidor) | `.claude/skills/iterar-seguridad-usabilidad/SKILL.md` |

## Prohibido: arranque o reinicio automático (regla del dueño)

Ningún contenedor, servicio ni programa del proyecto puede levantarse solo. **No se habilita por ningún motivo**, ni en desarrollo ni en producción:

- En todos los `docker-compose*.yml` va `restart: "no"`. Prohibido `always`, `unless-stopped` y `on-failure`.
- Prohibido usar `docker run --restart` con cualquier valor que no sea `no`.
- Prohibido registrar Docker Desktop o cualquier script del proyecto en el inicio de Windows: clave `Run` del registro, carpeta de Inicio o tareas programadas.

Los contenedores se levantan y se detienen siempre a mano.

## Levantar desde Docker (vía preferida)

La app corre en contenedores definidos en `docker-compose.yml`:

- `inventario` → backend Spring Boot, puerto **8080** (`java -jar app.jar`).
- `frontend` → Vite dev (Node 22), puerto **5173** con proxy hacia `VITE_BACKEND_HOST` (por defecto `http://localhost:8080`).

Para construir las imágenes con el código actual y levantarlas:

```powershell
docker compose up --build -d
```

- App web (Vite): http://localhost:5173
- API backend: http://localhost:8080 (ej. `GET /api/empleados`)
- El proxy del frontend permite llamar `/api/...` desde el navegador.

Tras cambios en backend o frontend, volver a reconstruir:

```powershell
docker compose up --build -d
```

Detener:

```powershell
docker compose down
```

### Modo desarrollo (hot reload desde Docker)

Para iterar en código sin reconstruir imágenes, usar el override `docker-compose.dev.yml`:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```

- **Frontend**: monta `./frontend` en el contenedor y corre Vite dev → HMR instantáneo en http://localhost:5173 al guardar.
- **Backend**: usa la imagen `gradle:jdk17` con `gradle bootRun --no-daemon` montando `./backend`. El comando anula el `org.gradle.java.home` local (ruta Windows) vía `-Dorg.gradle.java.home=/opt/java/openjdk`.
- Tras cambios de Java, reiniciar el contenedor del backend (recompila y arranca en ~45 s, sin rebuild de imagen):

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml restart inventario
```

- El caché de Gradle persiste en el volumen `gradle-home`; la BD en `inventario-data` (independiente de `backend/inventario.db`).

Para volver al modo "build empaquetado" (jar):

```powershell
docker compose down
docker compose up --build -d
```

## Despliegue productivo

El despliegue productivo compila React dentro de una etapa Node 22, copia el estático al JAR de Spring Boot y ejecuta un único contenedor en `8080`:

```powershell
.\scripts\build.ps1
.\scripts\deploy.ps1
```

Equivalente directo:

```powershell
docker compose -f docker-compose.prod.yml up --build -d
```

En Linux usar los scripts ejecutables:

```bash
chmod +x scripts/install.sh scripts/start.sh scripts/stop.sh
./scripts/install.sh
./scripts/start.sh
```

`install.sh` construye la imagen productiva y crea el contenedor; `start.sh` lo levanta sin reconstruir y abre el navegador cuando la API responde; `stop.sh` detiene el servicio sin borrar el volumen.

Verificación completa del despliegue:

```powershell
.\scripts\verify-deploy.ps1
```

En Linux:

```bash
chmod +x scripts/verify-deploy.sh
./scripts/verify-deploy.sh
```

La verificación construye React + Java, levanta Docker, comprueba `/` y `/api/instalacion/estado`, y ejecuta las pruebas API/React/SSE dentro de Node 22 en la red Docker (las pruebas crean la instalación inicial y se autentican con `admin`/`AdminTest2026` por defecto).

No ejecutar `docker compose down -v` si se deben conservar la base de datos, sesiones, logs y los archivos subidos.

### Persistencia en Docker

- La base de datos del contenedor vive en el volumen del compose y es **independiente** de `backend/inventario.db` local (el volumen se crea vacío).
- Los archivos subidos van a `/data/uploads` (montado como volumen).
- `application.yaml` usa `ddl-auto: update`: las tablas nuevas se crean automáticamente al arrancar.
- El puerto está atado a `127.0.0.1:8080`: **solo accesible desde el mismo equipo**.
- Datos en `/data`: `inventario.db`, `uploads/`, `sesiones/sesiones.db`, `logs/`, `.env.auth` (secreto raíz). La API nueva (`api/`) agrega `backups/` (`APP_BACKUPS_DIR`) y `uploads-backups/` (`APP_UPLOADS_BACKUPS_DIR`); el backend Java deja sus copias en `backups/` relativo a `/app`, fuera del volumen (solo importa la descarga).

## Verificación / build local

Backend (requiere JDK 17):

```powershell
cd backend
.\gradlew.bat compileJava
.\gradlew.bat bootJar
```

Frontend (requiere Node via fnm):

```powershell
cd frontend
fnm env --use-on-cd | Out-String | Invoke-Expression
npm run lint
npm run build   # copia el dist a backend/src/main/resources/static (ignorado por git)
```

Pruebas de la API (con el backend corriendo en 8080):

```powershell
fnm env --use-on-cd | Out-String | Invoke-Expression
node scripts\test-api.mjs
node scripts\test-react-api.mjs
node scripts\test-sse.mjs
```

> Ojo: para correr el backend local hay que liberar el puerto 8080 primero (p. ej. `docker compose down`).

## Arquitectura del backend

Hexagonal: `dominio` (POJO) → `puerto/entrada` (CasoDeUso) → `aplicacion` (@Service) → `puerto/salida` (interfaz Persistencia) → `persistencia/` (`entidad` @Entity, `consulta` JpaRepository, `adaptador` @Repository, `Mapeador`) → `controlador` → `CambiosNotificador.publicar(recurso)` (SSE).

Reglas:
- NO modificar endpoints existentes; funcionalidad nueva en endpoints nuevos.
- Paginación: `{contenido,pagina,tamano,total,totalPaginas}`, `tamano` máx 100.
- Los movimientos de stock de un producto viven en su propia persistencia (patrón `Material`).
- Compra = entrada a stock sin precio (movimientos `"Compra #<id>"`); Factura fija `ultimoCosto` solo al facturar y lo recalcula al editar/eliminar.
- Pagos de factura: `POST /api/facturas/{id}/pagos`, `DELETE /api/pagos-factura/{id}`; saldo = total − pagos; un pago no puede exceder el saldo. Factura expone `totalPagado`, `saldo`, `estadoPago` (PENDIENTE/PARCIAL/PAGADA).
- Órdenes de compra simples: `CRUD /api/ordenes-compra` con líneas (`tipo`, `productoId` o `descripcion` para ropa, `cantidad`, `costoUnitario`), total calculado; **no** mueven stock.
- Ajustes de inventario: las líneas nuevas pueden enviar `cantidadDisponible` como objetivo; el backend calcula el ingreso/egreso necesario sin alterar unidades asignadas, dañadas o perdidas de herramientas. El formato anterior (`tipoMovimiento` + `cantidad`) sigue siendo válido.
- Herramientas: `POST /api/herramientas/{id}/reparar` devuelve una unidad dañada a disponible; `POST /api/herramientas/{id}/desechar-danada` la pasa de dañada a perdida y no vuelve a estar disponible; `POST /api/herramientas/{id}/perdida` marca una unidad disponible como perdida.
- Asignaciones de materiales a proyectos: `CRUD /api/asignaciones-materiales` (cantidad Integer > 0; `material`/`proyecto` embebidos; filtros en `/paginado`: `materialId`, `q`). Cada asignación crea un EGRESO `"Asignación #<id>"` vinculado por `movimientoId`; **todo cambio de stock se delega en los métodos de movimiento de `Material` (único escritor)**, nunca se toca `Material.stock` directamente. Editar con el mismo material ajusta el delta del movimiento; cambiar de material revierte el EGRESO viejo y crea el nuevo; eliminar restaura el stock una sola vez (auto-reparación si el movimiento fue borrado a mano; SOAP: la pila de cambios de `/api/materiales/{id}/movimientos` ya publica `materiales` + `movimientos-materiales`, la asignación publica solo `asignaciones-materiales`). Borrar un material con movimientos queda bloqueado por `tieneMovimientos`. Página: `frontend/src/pages/AsignacionesMateriales.jsx` (tab Proyectos → "Asignaciones de materiales"; select de material con stock > 0 y proyectos no FINALIZADOS).
- Otros: `GET /api/dashboard?desde&hasta`, `GET /api/empleados/{id}/equipamiento`, `GET /api/backup` + `POST /api/backup/exportar-uploads` (descargas; ver "Backup y restauración"), `POST /api/importar/{recurso}` (CSV: proveedores, materiales, consumibles, epp), reportes PDF `GET /api/reportes/{inventario,facturas,valor-inventario,alertas-reposicion}.pdf` (OpenPDF), y `GET /api/buscar?q=...` (búsqueda global: proyectos, proveedores, materiales, consumibles, epp, herramientas, contratos y minutas → `[{recurso,id,etiqueta}]`).
- La mayoría de recursos tienen CRUD completo por id (`GET/POST /api/{recurso}`, `PUT/DELETE /api/{recurso}/{id}`) restringido por nivel (LECTOR solo lee; `USUARIO`/`ADMIN` editan). Los usuarios **no** tienen edición genérica ni borrado: se gestionan solo desde `/api/usuarios` (admin).
- El frontend del backup/restauración e importación vive en `frontend/src/pages/Mantenimiento.jsx`; la búsqueda global en `frontend/src/pages/Busqueda.jsx`.

### Backup y restauración (flujo vigente)

La pantalla **Administración → Mantenimiento** ya no sube archivos: solo descarga respaldos y muestra las instrucciones de restauración manual.

- **Crear backup DB**: `GET /api/backup` copia en caliente el SQLite a `APP_BACKUPS_DIR` (por defecto `backups/`; `/data/backups` en Docker) y lo descarga.
- **Crear backup imágenes**: `POST /api/backup/exportar-uploads` arma un ZIP con los archivos de `APP_UPLOADS_DIR` y lo descarga. En la API nueva (`api/`) el ZIP queda además guardado en `APP_UPLOADS_BACKUPS_DIR` (por defecto `uploads-backups/`; `/data/uploads-backups` en Docker) y no se borra al terminar la descarga; el backend Java lo arma en memoria.
- **Restaurar DB**: con el servicio detenido, copiar el `.db` descargado como `restaurar-pendiente.db` en la carpeta que contiene la base actual (`/data`). Al arrancar, antes de abrir la base, el staging se inspecciona con la validación C03 completa (firma, `integrity_check`, tablas, `esquema_version` contra las migraciones, objetos del esquema, triggers de auditoría, cadena y ROOT); un archivo inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db` (nunca se borra), se registra `backup.restauracion_rechazada` y la base actual queda intacta. Si la base actual está corrupta y el staging es válido, la corrupta se aparta como `<base>.corrupta-<marca>.db` y se aplica el staging. En la API nueva, si la base restaurada no migra y la anterior era legible, se vuelve a la anterior (`backup.restauracion_fallida`) y ésta queda copiada como `antes-de-restaurar-<marca>.db` en `APP_BACKUPS_DIR`; si la anterior estaba corrupta no se puede volver atrás (el arranque se detiene y se conservan la restaurada y la copia dañada). El backend Java no crea esa copia, así que conviene descargar un backup actual antes de restaurar.
- **Restaurar imágenes**: con el servicio detenido, extraer el ZIP sobre `APP_UPLOADS_DIR` (`/data/uploads`), reemplazando los archivos. No hay endpoint HTTP ni reemplazo en caliente.
- **Endpoints de subida**: en la API nueva `POST /api/backup/restaurar` y `POST /api/backup/restaurar-uploads` ya no existen. El controlador Java legado todavía los declara, pero el frontend no los usa.

## Autenticación, roles y trazabilidad

- **Instalación**: si no existe la referencia al usuario `root`, la app arranca en modo instalación (`GET /api/instalacion/estado` → `{pendiente:true}`). `POST /api/instalacion/completar` (multipart: `rootPassword`, opcional `db` .db y `uploads` .zip) crea `root` y `admin` (si no hay otro ADMIN), restaura DB/uploads si se envían y genera `AUTH_RECOVERY_SECRET` guardado en el archivo `AUTH_SECRET_FILE` (fuera de la BD). El asistente vive en `frontend/src/pages/Instalacion.jsx`.
- **Niveles de acceso (sin enums)**: tabla `niveles_acceso` (ROOT, ADMIN, USUARIO, LECTOR), sembrada al arranque; la fila `ROOT` guarda `usuario_raiz_id` como referencia al usuario root. `usuarios.nivel_acceso` guarda el código del nivel (String). El `root` se identifica por esa referencia, no por nombre. `root` **no inicia sesión** (login lo rechaza); su contraseña solo se define en la instalación.
- **Cuentas**: un único `admin` (gestiona usuarios, backup/restauración/importación, auditoría; no se toca a sí mismo ni a root), `USUARIO` (lectura + escritura operativa) y `LECTOR` (solo lectura; GET/HEAD y `logout`/`cambiar-contrasena`/`me`).
- **Cambio de contraseñas**: `POST /api/auth/cambiar-contrasena` (self-service, con clave actual, basado en el principal autenticado) para ADMIN/USUARIO/LECTOR. `POST /api/auth/cambiar-contrasena-usuario` (dedicado a terceros, público + exento CSRF) verifica el actor: **ADMIN** (Bearer, nivel ADMIN) cambia `USUARIO`/`LECTOR` (no a sí mismo, no a ROOT); **ROOT** (secreto raíz) solo cambia al `admin` (no a ROOT, no a USUARIO/LECTOR). Cambiar la clave de ROOT → `400 "No es posible cambiar la contraseña de root"`. Al cambiar se invalidan las sesiones del objetivo.
- **Tokens opacos**: `access_token` (32 caracteres, hasheado SHA-256 en `sesiones.db`, válido 10 min, renovable) y `refresh_token` (cookie HttpOnly `refresh_token`, máx 12 h, se revoca al cerrar sesión/vencer/bloquear/cambiar permisos). Si el token no existe o está revocado → 401. Renovación: `POST /api/auth/renovar`. CSRF habilitado (token XOR de Spring Security 6: el header `X-XSRF-TOKEN` debe ser el token **del body** de `GET /api/auth/csrf`, no el de la cookie); login, cambiar-contrasena-usuario, csrf e instalación están exentos de CSRF.
- **Bloqueos / soft-delete**: 10 intentos fallidos en 5 min (por usuario) bloquean el login 5 min. Cambiar nivel o bloquear a un usuario invalida todas sus sesiones (inmediato). `admin` no puede crear otro ADMIN ni modificar `root` ni a sí mismo. **No existe borrado físico de usuarios**: bloquear = soft-delete (`activo=false` + `fechaBloqueo`/`motivoBloqueo`); desbloquear los limpia.
- **Sesiones**: BD SQLite separada en `APP_SESIONES_DIR/sesiones.db` (`configuracion/SesionDataConfig` define la DataSource operativa `@Primary` y la de sesiones). Limpieza al primer arranque del día (marcador `ultimo-barrido.txt`): vuelca `FIN_SESION`/`BLOQUEO_SESION` al log y elimina filas; sin barrido durante el día.
- **Logs**: `RegistroAuditoriaArchivo` escribe JSONL por día/año: `APP_LOGS_DIR/log_dd_MM_yyyy.jsonl` (eventos importantes) y `log_get_...` (peticiones GET). Campos: `fecha,usuario,rol,ip,metodo,ruta,recurso,accion,resultado,duracionMs,detalle`. `FiltroRegistroPeticiones` registra cada petición `/api/**` con status y duración. Nunca se registran contraseñas ni secretos. Retención opcional (`LOG_RETENCION_DIAS`); por defecto no se borran. Consulta: `GET /api/auditoria` (solo ADMIN, lee los JSONL).
- **Frontend**: `frontend/src/auth/{token.js,auth-contexto.js,AuthContext.jsx}` gestiona sesión; `api.js` añade `Authorization: Bearer`, CSRF y renueva en 401; rutas con `react-router-dom` en `App.jsx` (5 secciones: Empleados, Inventario, Proyectos, Compras, Administración + Home en `/`); `components/Layout.jsx` (sidebar + barra superior), `components/SeccionTabs.jsx` y `secciones.js` (submenús por ruta); detalles por URL (`DetalleEmpleado`, `DetalleHerramienta`); `Login.jsx` (con "Recuperar contraseña" → `cambiar-contrasena-usuario` con `secretoRoot`), `Usuarios.jsx` y `Auditoria.jsx` (solo ADMIN), `MiCuenta.jsx` (cambio de clave propia). Las descargas usan `descargar()` (fetch autenticado), no `<a href>`. Fallback SPA en `configuracion/SpaForwardFiltro.java`. La prueba de reglas de seguridad vive en `scripts/test-auth.mjs`.
