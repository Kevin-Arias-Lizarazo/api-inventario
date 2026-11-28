# Checklist de iteración

Marcar cada punto como OK / Hallazgo / No aplica, por perfil (OP = on-premise, SV = servidor).

## Seguridad

### Exposición de red y configuración
- [ ] OP: el puerto publicado es `127.0.0.1` (o una IP LAN fija documentada), nunca `0.0.0.0` por defecto en el host.
- [ ] SV: TLS termina en el proxy; `TRUST_PROXY` lista solo la IP/red del proxy; `req.ip` refleja al cliente real.
- [ ] Cookies (`refresh_token`, `sse_token`, CSRF) llevan `Secure` cuando hay HTTPS y siguen funcionando en `http://127.0.0.1` on-premise.
- [ ] `CORS_ORIGENES` exactos; vacío cuando la SPA se sirve desde la misma API.
- [ ] La config inválida detiene el arranque con un mensaje accionable (sin volcar secretos).
- [ ] `SECRETO_FIRMA` y secreto raíz: generados si faltan, persistidos en `/data` con permisos restrictivos, nunca en la imagen ni en git.

### Autenticación y sesiones
- [ ] Rotación del refresh, revocación al cambiar nivel/bloquear/cambiar clave.
- [ ] Límite de intentos por usuario e IP funciona con y sin proxy.
- [ ] Token de instalación de un solo uso; el endpoint queda cerrado tras instalar.
- [ ] Recuperación con secreto raíz: límite de intentos y entrada en auditoría.

### Autorización y entrada
- [ ] Toda ruta declara `acceso`, `entrada`, `salida`; LECTOR no escribe.
- [ ] Filtros/orden con lista blanca; LIKE escapado.
- [ ] Subidas: magic bytes, tamaño, nombres generados, URLs firmadas que expiran.
- [ ] Importación CSV/ZIP del asistente de instalación: límites de tamaño, zip-slip, validación de esquema antes de reemplazar la BD. La restauración manual (`restaurar-pendiente.db`) valida la firma al arrancar y revierte si no migra.
- [ ] CSV exportado sin inyección de fórmulas (`=`, `+`, `-`, `@`).

### Datos y auditoría
- [ ] Auditoría encadenada verificable; existe forma de comprobar la cadena.
- [ ] Logs sin contraseñas, tokens ni secretos; retención aplicada.
- [ ] Respaldos: dónde quedan, quién puede descargarlos, si se cifran o se advierte que contienen datos sensibles.

### Cadena de suministro y contenedor
- [ ] Versiones exactas, imagen fijada por digest, usuario no root, rootfs de solo lectura.
- [ ] Reporte de vulnerabilidades en `reportes/vulnerabilidades-AAAA-MM-DD.md` vigente.
- [ ] Cabeceras: CSP sin `unsafe-inline` innecesario, `x-powered-by` off, `Referrer-Policy`, `Permissions-Policy`.

## Usabilidad

### Operador (quien instala y mantiene)
- [ ] OP: instalación en Windows con pasos verificables y sin terminal más allá de lo imprescindible.
- [ ] Primer arranque: el token de instalación se encuentra fácil (log y `/data/install-token`) y la guía dice dónde.
- [ ] Respaldo descargable desde Mantenimiento y restauración manual verificable (copiar `restaurar-pendiente.db` y extraer el ZIP con el servicio detenido); la guía explica cómo copiar el respaldo fuera del equipo.
- [ ] Actualizar versión sin perder datos: pasos documentados, migraciones automáticas al arrancar, aviso de respaldo previo.
- [ ] Diagnóstico: endpoint o página de estado (versión, espacio en disco, último respaldo) sin exponer secretos.
- [ ] SV: ejemplo de proxy inverso y `.env` de servidor documentados.

### Usuario final (frontend)
- [ ] Errores de la API mostrados en español y en contexto (junto al campo), no solo en consola.
- [ ] Sesión expirada: renovación silenciosa; si falla, vuelve al login conservando la ruta.
- [ ] Estados de carga, vacío y error en listados; confirmación antes de anular documentos.
- [ ] Formularios: validación en cliente igual a la del servidor, foco en el primer error, Enter envía.
- [ ] Accesibilidad básica: etiquetas en inputs, contraste, navegación por teclado, `aria-live` para avisos.
- [ ] Dinero en centavos formateado de forma consistente (C5).
- [ ] Funciona sin internet (sin fuentes/CDN externos) para on-premise.
