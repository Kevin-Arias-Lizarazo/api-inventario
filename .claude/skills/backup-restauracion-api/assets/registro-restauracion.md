# Registro de respaldo o restauración — AAAA-MM-DD

## Escenario

- Escenario: copia preventiva | restaurar base | restaurar uploads | staging rechazado | reversión tras migración | base anterior corrupta
- Fase alcanzada: copia | staging | arranque | comprobación

## Acciones ejecutadas

- Servicio detenido antes del staging: sí | no (comando usado)
- Copia previa descargada: `GET /api/backup` sí | no · `POST /api/backup/exportar-uploads` sí | no
- Archivos dejados en `DATA_DIR` o extraídos en `APP_UPLOADS_DIR`: <lista>
- Comandos ejecutados con "puedes ejecutar": sí | no (falta el permiso)

## Evidencia C03

- Archivos creados o renombrados en `DATA_DIR` / `APP_BACKUPS_DIR`: <lista>
- Líneas del log de arranque: <texto>
- Evento de auditoría: `backup.restaurar` | `backup.restauracion_rechazada` | `backup.restauracion_fallida` | no verificado
- `GET /api/instalacion/estado`: <respuesta>
- Datos comprobados tras el arranque: <usuario y consulta>

## Pendientes y decisiones del dueño

- <copias conservadas, limpieza pendiente, siguiente paso>
