# Iteración 2026-11-20 — usabilidad (3/5): respaldo y restauración operables

## Investigación
- Estado: instalación (it. 1) y errores/sesión (it. 2) resueltos. Se reaudita "Operador → Respaldo y restauración en un clic desde Mantenimiento; la guía explica cómo copiar el respaldo fuera del equipo" → **Hallazgo**.
- Evidencia (antes del cambio, `frontend/src/pages/Mantenimiento.jsx`):
  - Líneas 313 y 317: `onClick={() => descargar(...)}` sin `catch` → si el backup falla (disco lleno, sesión, servidor caído) el error queda como promesa rechazada en consola; el operador cree que descargó.
  - Sin estado de progreso: el backup en caliente o el ZIP de uploads tardan y el botón puede pulsarse varias veces.
  - Línea 283 y 289: "Reinicia el backend después" / "Reinicia el contenedor del backend" sin decir cómo; la API responde "La restauración se aplicará al reiniciar el servicio" (`api/src/modulos/respaldo/esquemas.js:7`) y la restauración real ocurre al arrancar (`api/src/plataforma/db/respaldo.js:181`).
  - Línea 330: éxito y error con el mismo estilo, sin `role`; línea 352-357: `<ul>` dentro de `<p>` (HTML inválido).
  - Líneas 336 y 345: `label` sin `htmlFor` en Recurso y CSV; línea 323: `input type=file` con `display:none` → no se alcanza con teclado.
  - `api/src/modulos/respaldo/dominio.js:20`: la descarga de BD siempre se llama `inventario-backup.db`; descargas sucesivas se pisan o quedan como `(1)`, `(2)` sin fecha.
  - `CONFIGURAR-CLIENTE.md:157-158`, `DEPLOY-WINDOWS.md:69-78`: no explican copiar el backup fuera del equipo ni cómo reiniciar tras restaurar.

## Hallazgo
- Prioridad: P1 (fricción que provoca errores del operador al respaldar/recuperar)
- Perfiles: ambos (on-premise: iconos/Docker Desktop; servidor: `docker compose restart`)
- Riesgo o fricción: backups que fallan en silencio y restauraciones que "no hacen nada" porque falta reiniciar.

## Requisitos (criterios de aceptación)
1. **CA1** Dado un fallo al descargar backup o uploads, entonces se muestra el mensaje en español con `role="alert"` (no solo en consola).
2. **CA2** Dada una descarga o restauración en curso, entonces todos los botones de la sección quedan deshabilitados y el botón activo dice qué está pasando ("Generando backup…").
3. **CA3** Dado un backup de BD descargado, entonces el archivo se llama `inventario-backup-AAAA-MM-DD_HHMM.db` (hora local) y el mensaje recuerda copiarlo fuera del equipo. El contrato HTTP no cambia (el nombre lo pone el cliente).
4. **CA4** Dada una restauración de BD validada, entonces se muestran los pasos de reinicio para ambos perfiles (iconos o Docker Desktop *Restart*; `docker compose … restart api` en servidor) y se aclara que la base actual queda como copia.
5. **CA5** Dada la confirmación de restaurar, entonces el diálogo nombra el archivo, usa estilo de peligro y un botón "Restaurar".
6. **CA6** Los controles del formulario tienen etiquetas asociadas y los selectores de archivo se alcanzan con Tab (foco visible).
7. **CA7** Las guías (`CONFIGURAR-CLIENTE.md`, `DEPLOY-WINDOWS.md`) explican copiar el backup fuera del equipo, que contiene datos sensibles, y cómo reiniciar tras restaurar.
8. **CA8** Sin regresiones (API 124/124, tsc, eslint, oxlint, build, `npm test` frontend).

## Plan
- Reescribir `frontend/src/pages/Mantenimiento.jsx` (mismas rutas y llamadas).
- `frontend/src/index.css`: `.oculto-accesible`, foco en `label.btn`, `.btn-deshabilitado` (al final del archivo).
- Docs: filas nuevas en `CONFIGURAR-CLIENTE.md` §4 y párrafo en `DEPLOY-WINDOWS.md`.
- Corrección de forma: las iteraciones 1-2 guardaron 5 archivos del frontend con fin de línea CRLF (el repo usa LF); se normalizan a LF aquí para que el diff contra la base sea mínimo y la fusión con la rama de seguridad sea limpia.

## Cambio
- Archivos: `frontend/src/pages/Mantenimiento.jsx`, `frontend/src/index.css`, `CONFIGURAR-CLIENTE.md`, `DEPLOY-WINDOWS.md`; solo fin de línea: `frontend/src/{api.js,App.jsx,auth/AuthContext.jsx,pages/Login.jsx,pages/Instalacion.jsx}`.
- Variables de entorno nuevas/cambiadas: ninguna.
- Contrato HTTP afectado: no. `api/`: sin cambios.

## Verificación
- Pruebas agregadas: ninguna nueva (pantalla sin lógica aislable; verificada por inspección + build). `descargar` y su manejo de errores ya están cubiertos por `frontend/test/api.test.js`.
- Ejecutado: sí. oxlint 0 avisos, build OK, `npm test` 8/8, API 124/124.
- Revisado en: on-premise y servidor.

## Evaluación
| Criterio | Resultado | Evidencia |
|---|---|---|
| CA1 | PASS | `ejecutar()` captura y muestra `msg.tipo === 'error'` con `role="alert"` |
| CA2 | PASS | estado `ocupado`, `disabled={hayAccion}`, textos por acción |
| CA3 | PASS | `nombreArchivo: inventario-backup-${marcaLocal()}.db`; `api.js` respeta `nombreArchivo` |
| CA4 | PASS | componente `PasosReinicio` |
| CA5 | PASS | `confirmar(…, { titulo, aceptar: 'Restaurar', peligro: true })` (soportado por `Dialogos.jsx:30-32`) |
| CA6 | PASS | `htmlFor`/`id`, `.oculto-accesible` en vez de `display:none`, `label.btn:focus-within` |
| CA7 | PASS | diffs de ambas guías |
| CA8 | PASS | ver Verificación |

## Pendientes
- Diagnóstico para el operador: versión, espacio en disco, último backup (checklist "Diagnóstico").
