# Resumen de iteraciones — seguridad, usabilidad e integración (2026-11-20)

Las ramas `iter/base` e `iter/integracion` nacen ambas de `98d4f12`: son hermanas, no una contiene a la otra.
`integracion-v2` es la rama que integra las dos (los 5 commits de `iter/base` portados sobre las 15 iteraciones
de `iter/seguridad` + `iter/usabilidad` + las 5 de integración). Detalle de cada iteración en
`reportes/iteracion-<eje>-<n>.md`.

| # | Eje | Título | Prioridad | Criterios | Commit |
| --- | --- | --- | --- | --- | --- |
| S1 | seguridad | Generar y persistir `SECRETO_FIRMA` en `/data` en vez de exigirlo a mano | P0 | 7/7 PASS (modo 0600 verificado solo en POSIX) | `1bc3504` |
| S2 | seguridad | Validar `TRUST_PROXY` y `CORS_ORIGENES`; aviso de proxy sin configurar | P1 | 6/6 PASS | `6c51e67` |
| S3 | seguridad | Cerrar el SSE al revocar o expirar la sesión | P1 | 5/5 PASS | `f5b8a62` |
| S4 | seguridad | Auditar el login bloqueado una vez por IP y ventana | P1 | 6/6 PASS | `9d87b75` |
| S5 | seguridad | Cerrar la instalación completada antes de leer el multipart | P1 sv / P2 op | 5/5 PASS | `fdee189` |
| U1 | usabilidad | Token de instalación fácil de encontrar e instalador de un comando | P1 | 9/9 PASS (CA2 por inspección, sin Docker) | `64d832a` |
| U2 | usabilidad | Errores de red y sesión expirada en español sin perder la sesión | P1 | 10/10 PASS | `d9f815a` |
| U3 | usabilidad | Respaldo y restauración operables desde Mantenimiento | P1 | 8/8 PASS | `7dac9c7` |
| U4 | usabilidad | Endpoint de diagnóstico y panel "Estado del sistema" | P1 | 8/8 PASS | `b08c921` |
| U5 | usabilidad | Migraciones de sesiones versionadas y errores de arranque accionables | P1 | 8/8 PASS | `47f6f69` |
| I1 | integración | Ayudas de configuración y script de instalación alineados con la clave generada | P1 | 7/7 PASS (script por parser, sin Docker) | `ea255a7` |
| I2 | integración | `X-Install-Token` verificado antes de leer la subida (API + pantalla) | P1 sv / P2 op | 7/7 PASS | `0dc63ef` |
| I3 | integración | `HOST` en loopback fuera de Docker; el SSE sigue bajo el límite global | P2 | 4/4 PASS (compose verificado textualmente) | `b0cef64` |
| I4 | integración | Actualizaciones en vivo que reconectan al iniciar o renovar la sesión | P1 | 8/8 PASS (sin navegador real) | `aa64979` |
| I5 | integración | Postura de seguridad en "Estado del sistema" y guías de despliegue unificadas | P1 sv / P2 | 5/5 PASS | `2fdb189` |

## Números al cierre de la reconciliación (`integracion-v2`)

| Comprobación | Resultado |
| --- | --- |
| API `node --test "test/*.test.js"` | 246/246 PASS (corrida real en la reconciliación) |
| API `tsc --noEmit -p jsconfig.json` | 0 errores (corrida real) |
| API `eslint .` | 0 problemas (corrida real) |
| Frontend `npm run lint` (oxlint) | verificar al cierre (no ejecutado en la reconciliación) |
| Frontend `npm run build` | verificar al cierre (no ejecutado en la reconciliación) |
| Frontend `npm test` | verificar al cierre (no ejecutado en la reconciliación) |

## Cierre técnico de la integración (TAREA 7, `integracion-v2` @ `61bcdd8`)

Pruebas cruzadas agregadas (4): `S4 × D15` (ráfaga concurrente de logins bloqueados → 1 evento), `C16 × S3`
(commit llega al stream una vez por recurso; rollback no publica), backup cross-branch con `0010`
(versión + 7 índices `lower(nombre)` consistentes), y upgrade de `sesiones.db` desde la base Java
(sin `esquema_version`). S2/I2/I3/U4 ya tenían cobertura: no se duplicó.

| Comprobación | Resultado (corrida real) |
| --- | --- |
| API `node --test "test/*.test.js"` | 250/250 PASS |
| API `tsc --noEmit -p jsconfig.json` | 0 errores |
| API `eslint .` | 0 problemas |
| Frontend `npm run lint` (oxlint) | 0 problemas |
| Frontend `npm run build` | OK (vite 8.2.4, 101 módulos) |
| Frontend `npm test` | 19/19 PASS |
| Docker `docker compose config --quiet` (dev/test/prod) | 3/3 OK (solo validación de sintaxis) |

**Docker vivo queda pendiente**: por la regla del dueño no se levantó ningún contenedor; la prueba
viva del despliegue (`up`, `build`, `run`, `statfs` bajo `--permission`) sigue sin ejecutarse.

## Pendientes que requieren decisión del dueño
1. **Exigir `X-Install-Token` a todo cliente** de `POST /api/instalacion/completar`: hoy la SPA lo manda y se valida antes del cuerpo, pero un cliente que solo envía el campo del formulario (contrato C3 original) aún puede subir hasta 20 MB anónimos mientras la instalación está pendiente. Exigirlo cambia el contrato.
2. **Restaurar respaldo con confirmación de la contraseña del admin** (diseño §Backup, S4): cambia contrato y frontend.
3. **`.env.auth` y `.secreto-firma` no viajan en el respaldo de BD**: migrar de equipo solo con `.db` + `.zip` pierde el secreto de recuperación de root (la clave de firma se regenera sin daño). Decidir si se documenta copiar el volumen `/data` o si se incluye en un respaldo cifrado.
4. **Docker nunca se ejecutó** en estas 15 iteraciones: falta validar `scripts/Instalar-Api.ps1` de punta a punta, los tres compose con `HOST=0.0.0.0` explícito, y `statfs` bajo `--permission` en el contenedor.
5. **Prueba manual en navegador** de la reconexión del SSE (login → cambios desde otra pestaña → logout/login) y del panel de postura.
6. `CONFIGURAR-CLIENTE.md` sigue con las opciones A/B del backend Java como principales y los iconos `Inventario - Iniciar/Detener` apuntan al compose de Java; al hacer el corte, la opción C debería pasar a ser la principal y faltan iconos para `api/docker-compose.prod.yml`.
7. `api/.env.example` no se pudo crear (los archivos `.env*` estaban denegados en la sesión de seguridad); la plantilla es `api/example.txt`.
