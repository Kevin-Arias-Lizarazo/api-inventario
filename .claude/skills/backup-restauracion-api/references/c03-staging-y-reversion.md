# Staging, validación C03 y reversión

Base de las rutas: la raíz del repositorio `api-inventario` para `api/...`, y la raíz del paraguas para `docs/api-inventario/...`.
Fuentes: [`api/src/plataforma/db/respaldo.js`](../../../../api/src/plataforma/db/respaldo.js), [`api/src/modulos/respaldo/casos-de-uso.js`](../../../../api/src/modulos/respaldo/casos-de-uso.js), [`api/src/modulos/respaldo/rutas.js`](../../../../api/src/modulos/respaldo/rutas.js), [`api/src/main.js`](../../../../api/src/main.js), [`docs/api-inventario/reglas.md`](../../../../../docs/api-inventario/reglas.md) (6.2), [`docs/api-inventario/DESPLIEGUE.md`](../../../../../docs/api-inventario/DESPLIEGUE.md).

## Descargas (únicas rutas de respaldo)

| Ruta | Rol | Efecto |
| --- | --- | --- |
| `GET /api/backup` | ADMIN o ROOT | Copia en caliente del SQLite (API de backup online, segura con WAL) a `APP_BACKUPS_DIR` (`/data/backups`) y la descarga. La copia queda en disco. Audita `backup.descargar`. |
| `POST /api/backup/exportar-uploads` | ADMIN o ROOT | ZIP con los archivos regulares del nivel superior de `APP_UPLOADS_DIR` (omite subcarpetas), guardado en `APP_UPLOADS_BACKUPS_DIR` (`/data/uploads-backups`, permisos 0600) y descargado. El ZIP no se borra al terminar. Audita `backup.exportar-uploads`. |

No hay rutas para subir respaldos ni reemplazo en caliente. Root no inicia sesión: el actor operativo de los respaldos es ADMIN.

## Restauración manual de la base

1. Con el servicio detenido, copiar el `.db` descargado como `restaurar-pendiente.db` en `DATA_DIR`, junto a `inventario.db` (nombre fijo de staging).
2. Al arrancar, **antes** de abrir la base, la API inspecciona el staging con la validación C03 completa:

| Verificación | Qué mira |
| --- | --- |
| Firma SQLite | primeros 16 bytes `SQLite format 3\0` |
| `integrity_check` | `PRAGMA integrity_check(1)` debe devolver `ok` |
| Tablas requeridas | objetos del esquema frente al esquema vivo (o solo migraciones si la base viva no se puede abrir) |
| `esquema_version` | versiones desconocidas o con digest alterado frente a las migraciones de la app |
| Objetos ajenos | objetos que el esquema vivo no tiene |
| Triggers de auditoría | los tres triggers canónicos de solo inserción presentes |
| Cadena de auditoría | cadena de hashes verificada (`verificarCadena`) |
| ROOT | el `usuario_raiz_id` de la fila `ROOT` de `niveles_acceso` existe en `usuarios` |

La inspección abre el archivo en solo lectura con `trusted_schema = OFF`, así que nada de lo que traiga el archivo se ejecuta. En modo recuperación (base viva ilegible) se omite la comparación con el esquema vivo: es una validación menos estricta que sigue rechazando archivos ilegibles, dañados, de otra versión o manipulados.

3. Resultados posibles:

| Resultado | Archivos y eventos |
| --- | --- |
| Staging inválido | Se renombra a `restaurar-pendiente.rechazado-<marca>.db` (con sufijo `-<n>` si el nombre está tomado), nunca se borra; la base actual queda intacta; al abrir la base se audita `backup.restauracion_rechazada` en la base actual |
| Staging válido | La base viva se lleva a journal de rollback (`wal_checkpoint(TRUNCATE)`), se lee el final de su cadena de auditoría (C04a), se copia a `antes-de-restaurar-<marca>.db` (0600) en `APP_BACKUPS_DIR`, se borran `inventario.db-wal` y `-shm` y el staging ocupa su lugar. Audita `backup.restaurar` en la base restaurada con `sha256`, `copiaAnterior` y último `seq`/`hash` de la cadena reemplazada |
| Válido pero no migra | Si la anterior era legible, se vuelve a `antes-de-restaurar-<marca>.db`, se audita `backup.restauracion_fallida` (`resultado: FALLIDO`) en la base anterior y el servicio arranca igual |
| Base anterior corrupta | Se aparta como `inventario.corrupta-<marca>.db` (junto a la base) y se aplica la restaurada; el arranque **se detiene** y se conservan la restaurada y la copia dañada: decisión del dueño |
| Error de E/S | El staging se conserva para el siguiente arranque |

La `<marca>` es la fecha-hora local del arranque con formato `AAAAMMDDhhmmss` (14 dígitos, solo dígitos).

4. Tras una restauración que se queda aplicada se revocan todas las sesiones.

## Restauración manual de uploads

- Detener el servicio y extraer el ZIP sobre `APP_UPLOADS_DIR` (`/data/uploads`) reemplazando archivos. No hay reemplazo en caliente.
- El ZIP contiene solo archivos regulares del nivel superior de la carpeta de uploads: si hay subcarpetas, no viajan en el ZIP y hay que copiarlas aparte.
- `APP_UPLOADS_DIR` no puede ser `DATA_DIR` ni solaparse con respaldos, logs, sesiones o la cola de nube (lo valida el arranque): así el ZIP nunca incluye ni sobrescribe esas carpetas.

## Copias que la app crea sola

| Archivo | Cuándo | Dónde |
| --- | --- | --- |
| `antes-de-restaurar-<marca>.db` | Antes de aplicar un staging válido | `APP_BACKUPS_DIR` (`/data/backups`), 0600 |
| `antes-de-migrar-<versión>.db` (o `antes-de-migrar-<versión>-<marca>.db` si el nombre está tomado) | Antes de aplicar migraciones pendientes (C30); verificada con `integrity_check` | `APP_BACKUPS_DIR`, 0600 |
| `inventario.corrupta-<marca>.db` | Cuando la base viva no se pudo abrir y se aplicó la restaurada | Junto a `inventario.db` |

Ninguna de estas copias se borra automáticamente; su limpieza es decisión del dueño.

## Qué NO incluye el respaldo

- `GET /api/backup` no incluye `/data/secreto-firma`, `/data/.env.auth`, `/data/install-token` ni la credencial de nube. Una copia del volumen `/data` sí los incluye: se guarda como dato sensible.
- Los logs de accesos JSONL (`/data/logs`) y `sesiones/sesiones.db` quedan fuera de la descarga de la base.

## Verificación posterior

- `GET /api/instalacion/estado` → `{"pendiente":false}`.
- Inicio de sesión con un usuario conocido y consulta de datos restaurados.
- `GET /api/auditoria` (ADMIN): evento `backup.restaurar` en la base restaurada, o `backup.restauracion_rechazada` / `backup.restauracion_fallida` en la base que quedó.
- Log de arranque: `pending restore applied`, `pending restore rejected: <motivo>` o `pending restore could not be applied; kept for next start`.
