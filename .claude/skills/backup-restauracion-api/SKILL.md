---
name: backup-restauracion-api
description: "Trigger: backup, respaldo, respaldar, restaurar, restauración, C03, uploads, recuperación de datos. Ejecuta y valida el procedimiento manual de copia y restauración de la API de Inventario."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando el usuario pida respaldar, restaurar o recuperar datos de la API de Inventario: copia de la base o de los uploads, preparar `restaurar-pendiente.db`, interpretar un staging rechazado (C03), una reversión tras migración fallida o un arranque detenido por base anterior corrupta.

## Hard Rules

- `../../../../docs/api-inventario/reglas.md` (6.2 y 7) manda; si el pedido lo contradice, preguntar una vez.
- No existe endpoint HTTP de restauración ni reemplazo en caliente: `POST /api/backup/restaurar` y `/api/backup/restaurar-uploads` no existen. Toda restauración es manual y con el servicio **detenido**.
- Las copias salen solo de las dos descargas auditadas (`GET /api/backup`, `POST /api/backup/exportar-uploads`), que exigen ADMIN o ROOT.
- Un staging inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db` y **nunca se borra**; la base actual queda intacta. Prohibido borrar, mover o renombrar a mano archivos de `DATA_DIR` o `APP_BACKUPS_DIR` (incluidas las copias `antes-de-*` y `*.corrupta-*`).
- Prohibido `docker compose down -v`: destruye `inventario-data` (base, uploads, sesiones, logs y respaldos). Usar `stop` o `down`; el arranque siempre es manual (`restart: "no"`).
- El respaldo `.db` no incluye `/data/secreto-firma`, `/data/.env.auth` ni `/data/install-token`; una copia del volumen `/data` sí, y se guarda como dato sensible.
- No ejecutar `docker`, `curl` ni pruebas sin "puedes ejecutar"; sin permiso, entregar el procedimiento al operador. Un cambio de postura del respaldo se itera con `iterar-seguridad-usabilidad`.

## Decision Gates

| Escenario | Procedimiento |
| --- | --- |
| Copia preventiva o antes de actualizar | Descargar base y ZIP; quedan copias en `APP_BACKUPS_DIR` y `APP_UPLOADS_BACKUPS_DIR`; guardar ambas fuera del equipo |
| Restaurar solo la base | Detener → `.db` como `restaurar-pendiente.db` en `DATA_DIR` → iniciar |
| Restaurar solo imágenes | Detener → extraer el ZIP sobre `APP_UPLOADS_DIR` (`/data/uploads`) → iniciar |
| Staging rechazado (C03) | Base intacta; revisar `rechazado-<marca>` y el log, confirmar `backup.restauracion_rechazada`, pedir otra copia |
| Restaurada válida que no migra | Reversión automática desde `antes-de-restaurar-<marca>.db`, evento `backup.restauracion_fallida`; arranca igual |
| Base anterior corrupta | Se aparta `<base>.corrupta-<marca>.db`, la restaurada se aplica y el arranque **se detiene**: decisión del dueño |
| Error de E/S al aplicar | El staging se conserva; corregir permisos o disco e iniciar a mano |

## Execution Steps

1. Ubicar el escenario y leer `references/c03-staging-y-reversion.md` antes de tocar archivos.
2. Si el servicio responde, descargar una copia actual de base y uploads y guardarla fuera del equipo.
3. Detener a mano: `docker compose -f api/docker-compose.prod.yml stop` (o `down`, que conserva los datos).
4. Dejar el staging o extraer el ZIP; no editar ni renombrar nada dentro de `DATA_DIR`.
5. Iniciar a mano y leer el log: qué validación C03 pasó o falló y qué archivo se renombró.
6. Comprobar `GET /api/instalacion/estado` → `{"pendiente":false}`, inicio de sesión y `GET /api/auditoria` (ADMIN) por el evento `backup.restaurar`, `backup.restauracion_rechazada` o `backup.restauracion_fallida`. Conservar el respaldo descargado hasta confirmar los datos.

## Output Contract

Responder en español, corto, con la forma de `assets/registro-restauracion.md` (en la respuesta, sin crear archivos de reporte): escenario y fase alcanzada (copia, staging, arranque, comprobación); evidencia C03 observada (archivos creados o renombrados en `DATA_DIR` / `APP_BACKUPS_DIR`, líneas del log, evento de auditoría); qué quedó sin verificar y qué decisión requiere el dueño.

## References

- `references/c03-staging-y-reversion.md` — validación C03, nombres de archivo y reversión.
- `assets/registro-restauracion.md` — plantilla del registro de la restauración.
- `../../../../docs/api-inventario/DESPLIEGUE.md` — sección "Backup y restauración".
- `../../../../docs/api-inventario/reglas.md` — sección 6.2 (C03) y sección 7.
- `../../../api/src/plataforma/db/respaldo.js` — staging, inspección y reversión.
