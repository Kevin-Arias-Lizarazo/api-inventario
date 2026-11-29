# Reportes históricos de la API

> Registro histórico adaptado al repositorio API-only; se omitieron validaciones del cliente web.

Estos archivos son registros históricos de decisiones y evidencia de seguridad, usabilidad e integración de la API; no son documentación vigente. La fuente actual de verdad es `CLAUDE.md`, `api/GUIA-PORT.md` y `api/DESPLIEGUE.md`. Los contratos C1–C6 se rigen por `CLAUDE.md`.

| Reporte | Fecha | Tema API |
| --- | --- | --- |
| `iteracion-seguridad-1.md` | 2026-11-20 | `SECRETO_FIRMA`: generación persistente en `/data`, rechazo de valores públicos y protección de URL firmadas y CSRF (P0) |
| `iteracion-seguridad-2.md` | 2026-11-20 | Validación de `TRUST_PROXY` y `CORS_ORIGENES`, aviso de proxy y límites por IP (P1) |
| `iteracion-seguridad-3.md` | 2026-11-20 | Cierre del SSE al revocar o expirar la sesión; `sse_token` (P1) |
| `iteracion-seguridad-4.md` | 2026-11-20 | Auditoría única del login bloqueado por IP y ventana (P1) |
| `iteracion-seguridad-5.md` | 2026-11-20 | Instalación completada responde antes de leer el multipart; gancho `antesDelCuerpo` (P1/P2) |
| `iteracion-usabilidad-1.md` | 2026-11-20 | Token C3 en `/data/install-token`, regeneración en arranque e instalador; guías (P1) |
| `iteracion-usabilidad-2.md` | 2026-11-20 | Errores HTTP en español, `requestId` y contrato de CSRF y renovación intacto (P1) |
| `iteracion-usabilidad-3.md` | 2026-11-20 | Respaldo y restauración: nombre con fecha, contrato HTTP sin cambios y guías de reinicio (P1) |
| `iteracion-usabilidad-4.md` | 2026-11-20 | `GET /api/sistema/estado`: avisos, disco, backups y acceso ADMIN/ROOT (P1) |
| `iteracion-usabilidad-5.md` | 2026-11-20 | Migraciones de sesiones versionadas y errores de arranque accionables (P1) |
| `iteracion-integracion-1.md` | 2026-11-20 | Ayudas de configuración y script alineados con la clave generada (P1) |
| `iteracion-integracion-2.md` | 2026-11-20 | `X-Install-Token` validado antes del cuerpo; C3 aditivo y CORS (P1/P2) |
| `iteracion-integracion-3.md` | 2026-11-20 | `HOST` en loopback fuera de Docker; SSE bajo el límite global (P2) |
| `iteracion-integracion-4.md` | 2026-11-20 | SSE: cierre por revocación, rotación sin cierre de stream y límite; C2 intacto (P1) |
| `iteracion-integracion-5.md` | 2026-11-20 | Postura de seguridad en `GET /api/sistema/estado` y guías de despliegue unificadas (P1/P2) |
| `resumen-iteraciones.md` | 2026-11-20 | Consolidado de 15 iteraciones: `API 250/250`, `tsc 0`, `eslint 0` y pendientes del dueño |
| `vulnerabilidades-2026-11-01.md` | 2026-11-01 | Auditoría de dependencias: sin vulnerabilidades en producción; dos avisos de desarrollo aceptados |
