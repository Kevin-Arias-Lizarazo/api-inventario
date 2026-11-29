# Diseño del port: API de Inventario a Node.js 26 LTS

> **Registro histórico de diseño.** Este documento describe la propuesta original y toma como baseline la implementación Java ya retirada. No es la fuente operativa del contrato: manda [`CLAUDE.md`](../CLAUDE.md), junto con [`api/GUIA-PORT.md`](../api/GUIA-PORT.md), y la referencia de comportamiento es el código en `api/src/`. Se conservan íntegramente las decisiones C1–C6, de seguridad y de auditoría porque siguen vigentes; las secciones que describen tareas pendientes del port son contexto histórico.

Oct 31, 2026 · @kevin

## Resumen ejecutivo

Se propone reescribir el backend de Inventario como una API en **Node.js 26 LTS + JavaScript (JSDoc) + Express 5 + Drizzle sobre SQLite**. La API mantiene el mismo contrato HTTP, así que el frontend React casi no cambia. El cambio de lenguaje sirve de ocasión para rediseñar la seguridad y la auditoría, que es donde están los problemas reales.

**Qué se migra** (repo `inventrory`, commit `aadb707`):

- Backend Spring Boot 4.1 / Java 17 / SQLite con arquitectura hexagonal: 45 controladores, **216 endpoints**, 37 tablas, \~26.700 líneas Java.
- Suite de regresión HTTP ya existente en `scripts/` (test-api 294 aserciones, test-listados 100, test-auth, test-sse, test-react-api). Se convierte en la prueba de contrato del port.
- El frontend (React 19 + Vite) y los scripts de despliegue Docker se ajustan, no se reescriben.

**Lo que hay que entender desde el inicio:** Spring Boot 4.1 no está obsoleto. Un port 1:1 a Node copiaría los mismos defectos. El valor del proyecto está en las 18 correcciones de la sección siguiente, y cada una tiene una prueba de aceptación.

**Decisiones clave propuestas**

| Tema | Decisión |
| --- | --- |
| Runtime | Node.js 26.13.0 LTS (versión exacta), soporte hasta abril 2029 |
| Lenguaje | JavaScript ESM con JSDoc, tipos verificados en CI con `tsc --checkJs` |
| Framework | Express 5 con validación Zod de entrada y salida en cada ruta |
| Datos | SQLite (mismo archivo, migrado) con Drizzle ORM + better-sqlite3 y migraciones versionadas |
| Auditoría | Bitácora append-only encadenada por hash, escrita en la misma transacción que el cambio |
| Borrados | Los documentos de negocio se anulan; no se borran físicamente |
| Despliegue | Corte por sitio con rollback a la imagen Java; sin dos backends escribiendo la misma BD |
| Esfuerzo | Aproximado: 10–14 semanas con 1 dev senior, 6–8 semanas con 2 |

## Hallazgos del sistema actual

La revisión del código encontró 10 problemas de seguridad y 8 de auditabilidad. El más grave: **la aplicación no registra quién cambió qué dato**. Solo deja una línea por petición HTTP con ruta y código de estado. Cada hallazgo se cierra en el diseño (secciones de seguridad y auditoría) y tiene una prueba en los criterios de aceptación.

### Seguridad

| ID | Hallazgo | Evidencia | Riesgo |
| --- | --- | --- | --- |
| S1 | Archivos subidos públicos y sin validar tipo. Se conserva la extensión original, así que un `.html` o `.svg` se sirve desde el mismo origen (XSS almacenado). Fotos y firmas de empleados se ven sin sesión. | `ArchivoControlador`, `/archivos/**` en `PUBLICAS` de `SeguridadConfig`, `WebConfig` | Alto |
| S2 | La instalación es pública y sin CSRF. Quien llegue primero define root y admin. Restaurar una BD sin referencia ROOT reabre el modo instalación. | `InstalacionControlador`, `InstalacionAplicacion.pendiente()` | Alto |
| S3 | El canal SSE de cambios es público: cualquiera sin sesión ve la actividad. | `/api/cambios/**` en `PUBLICAS` | Bajo–medio |
| S4 | El bloqueo de login vive solo en memoria y va por usuario. Se pierde al reiniciar, permite bloquear la cuenta admin desde fuera y no limita por IP. Un usuario inexistente responde más rápido (no ejecuta bcrypt), lo que permite enumerar usuarios. | `ControlLogin`, `AuthAplicacion.login` | Medio |
| S5 | La IP de auditoría se puede falsificar con `X-Forwarded-For`. El login usa otra fuente de IP (`getRemoteAddr`). | `FiltroRegistroPeticiones.clienteIp` | Medio |
| S6 | No hay validación declarativa (0 usos de `@Valid`). Los controladores enlazan el objeto de dominio completo desde el body (asignación masiva). | Todos los controladores, p. ej. `HerramientaControlador.crear` | Medio |
| S7 | La restauración carga ZIP y BD completos en memoria y no limita el tamaño descomprimido (zip bomb). No hay cabeceras de seguridad explícitas ni límite global de peticiones. | `BackupAplicacion`, `InstalacionAplicacion.extraerZip` | Medio |
| S8 | El secreto raíz se guarda en texto plano en `.env.auth`, dentro del mismo volumen que la BD. Una copia del volumen incluye el secreto. | `SecretoRecuperacion` | Bajo–medio |
| S9 | `cambiar-contrasena-usuario` es público y está exento de CSRF. Su límite de intentos con secreto raíz es una sola clave en memoria. | `SeguridadConfig`, `AuthAplicacion.cambiarContrasenaTercero` | Medio |
| S10 | La política de contraseñas solo exige 8 caracteres. | `AuthAplicacion`, `InstalacionAplicacion` | Bajo |

### Auditabilidad

| ID | Hallazgo | Evidencia | Riesgo |
| --- | --- | --- | --- |
| A1 | No se registran cambios de datos de negocio. Las acciones `CREAR`, `EDITAR`, `ELIMINAR`, `BACKUP`, `RESTAURAR`, `IMPORTAR` y `EXPORTAR` existen en el enum pero nunca se usan. No hay entidad, id ni valores antes/después. | `dominio/Accion`; solo `UsuarioAplicacion` y `AuthAplicacion` llaman a `log()` | Crítico |
| A2 | Borrado físico de registros de negocio (facturas, pagos, movimientos, asignaciones, contratos, minutas). Borrar una factura elimina también sus pagos, sin rastro. | `FacturaAplicacion.eliminar`; 40+ endpoints `DELETE` | Crítico |
| A3 | Los logs JSONL son editables y no tienen control de integridad. Si la escritura falla, el error se descarta y la operación sigue sin auditoría. | `RegistroAuditoriaArchivo.registrar` (`System.err`) | Alto |
| A4 | Restaurar la BD reemplaza toda la base, incluidos los usuarios, y no deja ningún evento. | `BackupAplicacion.restaurar` | Alto |
| A5 | El dinero se guarda como `Double` (facturas, líneas, último costo, pagos). Los totales pueden no ser reproducibles al centavo. | `EntidadFactura`, `EntidadLineaFactura`, `FacturaAplicacion.enriquecerPagos` | Medio |
| A6 | El esquema no tiene migraciones versionadas (`ddl-auto: update`). Hay correcciones manuales como `scripts/limpiar_duplicados.sql`. | `application.yaml` | Medio |
| A7 | Las fechas son `String` con formatos mezclados: instante UTC y hora local sin zona. | `AuthAplicacion.FORMATO`, entidades | Bajo–medio |
| A8 | La consulta de auditoría lee todos los archivos en cada petición. No hay exportación verificable. | `RegistroAuditoriaArchivo.leerPagina` | Bajo |

Lo que ya está bien y se conserva: tokens opacos con hash SHA-256, refresh en cookie HttpOnly SameSite=Strict, comparación en tiempo constante del secreto, protección zip-slip, validación de firma SQLite y restauración diferida al arranque, filtros de listado con lista blanca de campos y escape de `LIKE`.

## Alcance y principios

El contrato HTTP actual se mantiene byte a byte salvo en 4 puntos de seguridad, cada uno con un cambio mínimo en el frontend.

**Se mantiene igual**

- Rutas, métodos, nombres de campos JSON y códigos de estado de los 216 endpoints.
- Errores como `{"mensaje": "..."}` con los mismos textos en español, porque el frontend los muestra tal cual.
- Paginación `{contenido, pagina, tamano, total, totalPaginas}` con `tamano` máximo 100, y filtros `q`, `orden`, `dir` y por campo.
- Flujo de sesión: `access_token` Bearer de 10 min, cookie `refresh_token` de 12 h con path `/api/auth`, CSRF con `GET /api/auth/csrf` y cabecera `X-XSRF-TOKEN`.
- Niveles ROOT, ADMIN, USUARIO y LECTOR, con las reglas documentadas en `AGENTS.md`.
- Excepciones de formato ya acordadas: multipart para archivos, octet-stream para descargas, `text/event-stream` para SSE.

**Cambios deliberados (rompen compatibilidad por seguridad)**

| # | Cambio | Impacto en el frontend |
| --- | --- | --- |
| C1 | `/archivos/*` exige sesión. La API devuelve `fotoUrl` y `firmaUrl` como URL firmada de corta duración (`/archivos/<id>?exp=&sig=`), generada al serializar. | Ninguno: los `<img src>` siguen funcionando. |
| C2 | El SSE exige sesión mediante una cookie HttpOnly `sse_token` con path `/api/cambios`, emitida en login y renovación. | `eventos.jsx` debe reabrir el `EventSource` al iniciar sesión (hoy se monta antes del login, en `main.jsx`). \~10 líneas. |
| C3 | La instalación exige un token de un solo uso que el servidor escribe en `/data/install-token` y en el log de arranque. | Un campo más en `Instalacion.jsx`. |
| C4 | `DELETE` de documentos de negocio anula en vez de borrar. Responde igual (204), pero el registro deja de aparecer en listados y queda en la auditoría. | Ninguno. Opcional: filtro "ver anulados". |

**Fuera de alcance:** cambios funcionales del ROADMAP (Fases B–D), rediseño del frontend y cambio de motor de base de datos (ver decisiones pendientes).

## Stack propuesto

El stack lo eligió el dueño el 31-oct-2026: **Express 5, SQLite, Drizzle y JavaScript con JSDoc** sobre Node.js 26 LTS. Node 26 entró en LTS el 28-oct-2026, con soporte hasta el 30-abr-2029 ([nodejs.org](https://nodejs.org/blog/announcements/evolving-the-nodejs-release-schedule), [devx](https://www.devx.com/coding/nodejs-26-lts-new-features-release-date/)). La siguiente actualización natural es Node 27 LTS en octubre de 2027. Cada dependencia se fija a una versión exacta en el lockfile y la imagen base se fija por digest.

Express y JavaScript traen menos protecciones de serie que la propuesta inicial (Fastify + TypeScript). Lo compensan dos reglas que se verifican en CI: **toda ruta se registra con un ayudante que exige esquema Zod de entrada y salida**, y **todo archivo lleva `// @ts-check`** y pasa `tsc --noEmit --checkJs --strict`.

| Capa | Elección | Por qué / cómo se usa | Notas |
| --- | --- | --- | --- |
| Runtime | Node.js 26 LTS, versión exacta **26.13.0** | Incluye la versión de seguridad del 21-oct-2026 (10 CVE en 22/24/26) ([linuxcompatible](https://www.linuxcompatible.org/story/nodejs-26130-lithium-reaches-lts-support-through-april-2029/)) | Node 24 termina antes (abril 2028) |
| Lenguaje | JavaScript ESM + JSDoc | Sin paso de compilación. `// @ts-check` en cada archivo y `tsc --checkJs` en CI. Cada capa define sus tipos en JSDoc; los inferidos de Drizzle y Zod no salen de sus adaptadores (ver Tipos y límites entre capas). Ejemplo de uso dentro de un adaptador (`@typedef {import('zod').infer<…>}`) | Elegido frente a TypeScript |
| HTTP | Express 5.3.0 (fijada; ver Normas de desarrollo) | Express 5 pasa a su manejador de errores los fallos de handlers `async`. Publica parches de seguridad (feb y mar 2026) ([expressjs.com](https://expressjs.com/feed), [isitpatched](https://isitpatched.com/express/5.2.1)) | Fin de vida de 5.x "no antes de abril 2027" ([expressjs.com](https://expressjs.com/2025/03/31/v5-1-latest-release)): vigilar Express 6 |
| Validación | Zod | Esquemas `.strict()` para body, query y params (corrige S6). Esquema de salida en cada ruta: la respuesta se arma con `parse`, así que un campo no declarado no sale | Los esquemas base se pueden derivar de las tablas Drizzle con `drizzle-zod` |
| Middleware | `helmet`, `express-rate-limit`, `cookie-parser`, `multer` con límites, `express.static` | Cabeceras, límites, cookies, subidas y servir la SPA. CORS con lista blanca (ver Dependencias explícitas) | — |
| CSRF | Middleware propio (\~40 líneas) | Doble envío con cookie firmada. `csurf` está abandonado | Mismo contrato que hoy (`X-XSRF-TOKEN`) |
| Base de datos | SQLite (mismo archivo) en modo WAL, `foreign_keys=ON` | Mismo modelo de despliegue de un solo equipo, sin servidor adicional | Elegido frente a PostgreSQL |
| Driver | `better-sqlite3` | Maduro, síncrono, transacciones simples; Drizzle lo soporta (`drizzle-orm/better-sqlite3`) | `node:sqlite` sigue en "release candidate" y tuvo un CVE en agosto 2026 ([stack.watch](https://stack.watch/vuln/CVE-2026-58041/)) |
| Acceso a datos | Drizzle ORM, línea estable **0.45.x** (≥ 0.45.2), y `drizzle-kit` en la misma versión | Esquema declarado en código, consultas cercanas a SQL, migraciones versionadas (corrige A6) e introspección de la BD actual con `drizzle-kit pull`. 0.45.3 salió el 21-sep-2026 ([tech-insider](https://tech-insider.org/drizzle-orm-tutorial-typescript-postgres-2026/)) | No usar < 0.45.2 por un CVE de escape de identificadores ([releasealert](https://releasealert.dev/npmjs/_/drizzle-orm/cves)). La 1.0 sigue en release candidate y rompe la API de casing ([makerkit](https://makerkit.dev/blog/tutorials/drizzle-vs-prisma)): migrar cuando sea estable, como tarea aparte |
| Contraseñas | `bcrypt` para verificar los hashes `$2a$` actuales, costo 12 para hashes nuevos (ver Dependencias explícitas) | Migración transparente en el siguiente login correcto | — |
| Dinero y cantidades | Enteros escalados en BD y `decimal.js` para cálculos | Totales exactos (corrige A5) | — |
| Fechas | `Temporal` (activo por defecto en Node 26) y UTC ISO-8601 en BD | Un solo formato (corrige A7) | — |
| Logs operativos | `pino` + `pino-http` | Estructurados y separados de la auditoría | — |
| PDF / CSV / ZIP | `pdfkit` / `csv-parse` / `yauzl` en streaming con límites | Equivalentes a OpenPDF y al parser actual, con límites explícitos (corrige S7) | — |
| Pruebas | `node:test` + las suites `scripts/test-*.mjs` | Las suites actuales ya son de caja negra y aceptan la URL base como argumento | — |
| Cadena de suministro | pnpm 12 con cuarentena de 7 días, `trustPolicy`, `allowBuilds` y `pnpm ci`; SBOM con `pnpm sbom`; Renovate | Dependencias auditables | — |

### Dependencias explícitas

Esta es la lista viva de dependencias aprobadas por el dueño. Cada una entra con sus reglas de uso antes de instalarse, y las reglas se verifican con una prueba o con lint.

| Paquete | Para qué | Reglas de uso | Estado |
| --- | --- | --- | --- |
| `zod` (v4, versión exacta) | Validar entrada, salida y configuración | Entradas con `.strict()`. Todo string y array con `.max()`; números con `.int()`, `.finite()` y rango. `z.coerce` solo en query y params. El primer error se traduce a `{"mensaje": "campo: motivo"}` en español, el formato actual. Salidas con `parse`, que descarta claves no declaradas. Variables de entorno validadas al arrancar. Si se usa `drizzle-zod`, confirmar que soporta la versión de Zod fijada | Aprobada 31-oct-2026 |
| `cors` | Que el navegador acepte llamadas del frontend cuando está en otro origen (otro dominio, puerto o protocolo) | Montado siempre, antes de las rutas, para que las preflight `OPTIONS` respondan bien. Orígenes en `CORS_ORIGENES`, por entorno: **desarrollo** `http://localhost:5173` y `http://127.0.0.1:5173` (Vite sin proxy); **producción** el origen exacto del frontend si se despliega aparte, o nada mientras la SPA se sirva desde el mismo servidor. Se compara el origen exacto (esquema + host + puerto); nunca `origin: '*'` ni reflejar el `Origin` recibido. `credentials: true` para que viajen las cookies `refresh_token` y `sse_token`. Métodos `GET, POST, PUT, PATCH, DELETE, OPTIONS`; cabeceras permitidas `Authorization`, `Content-Type`, `X-XSRF-TOKEN`; `maxAge` 600 s. CORS no reemplaza auth ni CSRF: una escritura con `Origin` fuera de la lista se rechaza con 403 | Aprobada 31-oct-2026 |
| `bcrypt` (nativo) | Hash de contraseñas y del secreto raíz | Verifica los hashes `$2a$10$` que generó Spring (`BCryptPasswordEncoder`, costo 10). Costo 12 para hashes nuevos; tras un login correcto, si el hash tiene costo menor, se rehashea. Solo `hash` y `compare` asíncronos, nunca `*Sync`, que bloquean el event loop. bcrypt ignora lo que pasa de 72 bytes, así que Zod rechaza contraseñas de más de 72 bytes UTF-8 en vez de truncarlas en silencio. Usuario inexistente: `compare` contra un hash ficticio de costo 12. Plan B si el addon nativo falla en Alpine o Windows: `bcryptjs`, misma API | Aprobada 31-oct-2026 |

Si el frontend se despliega en otro origen hay dos ajustes más, porque hoy las cookies son `SameSite=Strict` y tienen path fijo. Si es otro subdominio del mismo sitio (`app.empresa.com` y `api.empresa.com`), basta con `SameSite=Lax` o `Strict` y CORS. Si es otro sitio, las cookies pasan a `SameSite=None; Secure`, que exige HTTPS, y el CSRF se vuelve obligatorio en todas las escrituras.

Con bcrypt como única librería de hash se elimina el rehash a Argon2id del diseño anterior y un addon nativo menos.

## Normas de desarrollo

Tres normas obligatorias desde el primer commit: **todo corre en Docker**, **todas las versiones son exactas** y **antes de cada corrida de pruebas se verifica si las versiones usadas tienen vulnerabilidades conocidas, y se informa**. Esta sección se copia tal cual al `AGENTS.md` del repositorio nuevo, para que la sigan también los agentes de IA.

### Norma 1: desarrollo y pruebas en Docker

- Una sola imagen base para desarrollo, pruebas y producción: `node:26.13.0-alpine`, fijada por digest (`@sha256:…`, anotado al crear el repo). Lo que se prueba es lo que se despliega.
- `docker-compose.dev.yml`: servicio `api` con el código montado y `node --watch src/main.js`, y servicio `web` con Vite. `node_modules` vive en un volumen nombrado, no se comparte con el host.
- `docker-compose.test.yml`: servicio `pruebas` efímero. Usa BD temporal en `tmpfs`, levanta la API, corre `node --test` y las suites `scripts/test-*.mjs` contra `http://api:8080` y devuelve el código de salida.
- `pnpm ci`, `pnpm add` y las migraciones solo se ejecutan dentro del contenedor (`docker compose run --rm api pnpm ci`). Nadie instala Node ni pnpm en el equipo anfitrión.
- Los addons nativos (`better-sqlite3`, `bcrypt`) se compilan siempre para Alpine dentro del contenedor. Esto elimina el riesgo de compilación en Windows.

### Norma 2: versiones exactas

- `package.json` sin `^` ni `~`, con `"engines": { "node": "26.13.0" }` y `"packageManager": "pnpm@12.16.1"`.
- `pnpm-lock.yaml` versionado; las instalaciones usan `pnpm ci` (limpia e instala con `--frozen-lockfile`), nunca `pnpm install` en CI.
- Imagen base por tag exacto y digest.
- Cambiar una versión es un PR propio que incluye el reporte de vulnerabilidades del día y las suites en verde.

### Gestor de paquetes: pnpm 12

Se usa **pnpm 12.16.1** en lugar de npm, porque sus protecciones de cadena de suministro vienen activas o se configuran en un solo archivo. Con npm habría que armarlas a mano. Lo que aporta:

- **Scripts de instalación bloqueados:** ningún paquete ejecuta código al instalarse salvo los aprobados en `allowBuilds`. Uno nuevo con scripts hace fallar la instalación hasta que alguien decida.
- **Cuarentena de versiones nuevas:** no se instala nada publicado hace menos de 7 días. La mayoría de paquetes secuestrados se detectan y retiran en ese plazo.
- **Política de confianza:** la instalación falla si una versión tiene menos garantías de publicación (procedencia) que las anteriores del mismo paquete.
- **`node_modules` estricto:** el código solo puede importar lo que declara en `package.json`, sin dependencias fantasma.
- `pnpm audit` y `pnpm sbom` (CycloneDX) incluidos.

Archivo `pnpm-workspace.yaml` (desde pnpm 11, `.npmrc` solo guarda registro y credenciales):

```yaml
minimumReleaseAge: 10080        # cuarentena: solo versiones publicadas hace 7 días o más
minimumReleaseAgeStrict: true   # sin excepciones automáticas
trustPolicy: no-downgrade       # falla si baja el nivel de confianza de la publicación
blockExoticSubdeps: true        # subdependencias solo del registro, no de git ni tarballs
strictDepBuilds: true           # un script de instalación no decidido hace fallar la instalación
engineStrict: true              # exige Node 26.13.0
saveExact: true                 # sin ^ ni ~
allowBuilds:
  better-sqlite3: true
  bcrypt: true
  esbuild: false                # sus binarios llegan por optionalDependencies
```

- Una excepción a la cuarentena (por ejemplo, un parche de seguridad urgente) va en `minimumReleaseAgeExclude` con versión exacta y justificación en el reporte de vulnerabilidades.
- Node 26 ya no trae Corepack, así que la imagen instala pnpm explícitamente: `RUN npm install -g pnpm@12.16.1`. Es el único uso de npm, y la imagen final lo elimina para reducir superficie. pnpm publica binario para Alpine (`@pnpm/exe.linux-x64-musl`).
- pnpm 12 es la reescritura en Rust (estable desde el 26-ago-2026) y mantiene comandos, configuración y lockfile de pnpm 11. Si diera problemas, el plan B es pnpm 11.28.9 sin cambiar configuración.
- Configuración probada el 31-oct-2026: `engineStrict` rechazó un Node distinto de 26.13.0, la cuarentena bloqueó 3 versiones demasiado nuevas y `strictDepBuilds` frenó los scripts de `esbuild` hasta decidir.

### Lista de dependencias fijadas

Versiones tomadas del registro el 31-oct-2026 aplicando la cuarentena: para cada paquete, la más nueva publicada hace al menos 7 días. Tres paquetes quedan una versión atrás de la última por esa regla.

| Paquete | Versión | Tipo | Nota |
| --- | --- | --- | --- |
| Node.js | 26.13.0 | runtime | LTS desde 28-oct-2026; incluye los parches del 21-oct-2026 |
| pnpm | 12.16.1 | gestor | Plan B: 11.28.9 |
| `express` | 5.3.0 | producción | — |
| `zod` | 4.6.7 | producción | — |
| `cors` | 2.8.6 | producción | — |
| `bcrypt` | 6.0.0 | producción | Script de instalación aprobado. Plan B: `bcryptjs` 3.0.3 |
| `helmet` | 8.3.0 | producción | — |
| `express-rate-limit` | 8.7.1 | producción | 8.7.2 salió el 29-oct-2026: en cuarentena hasta el 5-nov |
| `cookie-parser` | 1.4.7 | producción | — |
| `multer` | 2.5.0 | producción | — |
| `drizzle-orm` | 0.45.4 | producción | Línea estable; la 1.0 sigue en RC |
| `drizzle-zod` | 0.8.3 | producción | Soporta Zod `^3.25 \|\| ^4` |
| `better-sqlite3` | 13.0.3 | producción | Script de instalación aprobado; SQLite 3.53.4 |
| `decimal.js` | 10.6.0 | producción | — |
| `pino` | 10.4.0 | producción | — |
| `pino-http` | 11.0.0 | producción | — |
| `pdfkit` | 0.20.2 | producción | — |
| `csv-parse` | 7.0.3 | producción | — |
| `yauzl` | 3.4.0 | producción | — |
| `drizzle-kit` | 0.31.11 | desarrollo | Ver hallazgo V1 |
| `typescript` | 6.0.3 | desarrollo | Solo para `tsc --checkJs`. La 7.0.2 es la última, pero cambió el soporte de JSDoc. El JSDoc se escribe en estilo compatible con 7 (`@typedef`, tipos de función estilo TS, sin sintaxis Closure) para migrar después |
| `@types/node` | 26.6.5 | desarrollo | 26.6.6 salió el 28-oct-2026: en cuarentena |
| `@types/express` | 5.0.6 | desarrollo | — |
| `eslint` | 10.13.0 | desarrollo | 10.14.0 salió el 30-oct-2026: en cuarentena. Ver hallazgo V2 |

### Norma 3: verificación de vulnerabilidades antes de las pruebas

**Cuándo:** antes de cada corrida de pruebas (local o CI) y antes de cada despliegue. Si ya hay un reporte de menos de 24 h para el mismo `pnpm-lock.yaml` y la misma imagen, se reutiliza.

**Pasos** (para personas y agentes de IA):

1. **Verificación automática.** Ejecutar `scripts/verificar-vulnerabilidades.sh` en el contenedor `verificador`, que sí tiene internet. El script corre:
   - `pnpm ci`, que antes de descargar nada valida el lockfile contra la cuarentena y la política de confianza.
   - `pnpm audit --prod --json` y `pnpm audit --json` (desarrollo). pnpm reporta los avisos con identificador GHSA, no CVE.
   - `osv-scanner` sobre `pnpm-lock.yaml`, como segunda base de datos que además cruza GHSA con CVE.
   - Una consulta a `https://nodejs.org/dist/index.json`: falla si existe una 26.x más nueva marcada como `security: true`.
   - Un escaneo de la imagen construida (`trivy image`), para los paquetes de Alpine.
2. **Búsqueda en la web.** Por cada fila de la lista de dependencias fijadas, incluidos Node y pnpm, buscar `<paquete> <versión> vulnerability CVE` y revisar las fuentes oficiales: el blog de vulnerabilidades de nodejs.org, las Security Releases de expressjs.com y los GitHub Security Advisories de cada repositorio. Esto atrapa avisos publicados que todavía no están en las bases de `pnpm audit`.
3. **Informar siempre.** Escribir `reportes/vulnerabilidades-AAAA-MM-DD.md` con una tabla: paquete, versión, aviso (CVE o GHSA con enlace), severidad, si llega a producción, versión corregida y acción propuesta. El resumen se muestra al inicio de la salida de las pruebas. Si no hay hallazgos, el reporte lo dice y lista qué se consultó.
4. **Decidir.** Severidad crítica o alta en una dependencia de producción, en Node o en pnpm: las pruebas no continúan hasta que el dueño decida si se actualiza o se acepta con justificación escrita en el reporte. Severidad media o baja, o solo en desarrollo: se informa y las pruebas continúan.
5. **Nunca aplicar arreglos automáticos.** Ningún script ejecuta `pnpm audit --fix`. Una persona puede usar `pnpm audit --fix=update --interactive`, y el cambio entra por PR con su reporte.

La verificación necesita internet, así que corre en desarrollo y CI, nunca en el equipo del cliente. El reporte del build que se despliega viaja dentro de la imagen (`/app/reporte-vulnerabilidades.md`).

### Primera verificación (31-oct-2026)

Repetida con pnpm 12.16.1 y la configuración de arriba. Producción: `pnpm audit --prod` devuelve **sin vulnerabilidades conocidas**, y Node 26.13.0 no tiene una versión de seguridad posterior. Desarrollo: **2 avisos de severidad media** (los mismos 8 que contaba npm, agrupados por paquete), en herramientas que no llegan a la imagen de producción.

| ID | Aviso | Llega por | Severidad | Acción propuesta |
| --- | --- | --- | --- | --- |
| V1 | `esbuild` ≤ 0.24.2: cualquier sitio web puede leer respuestas de su servidor de desarrollo ([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)) | `drizzle-kit` 0.31.11 → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` (ambos obsoletos) → `esbuild` 0.18.20 | Media | Aceptar: `drizzle-kit` solo ejecuta `generate` y `migrate`, no levanta servidor esbuild, corre sin puertos expuestos y `allowBuilds` impide los scripts de `esbuild`. Revisar en cada versión de `drizzle-kit` |
| V2 | `minimatch` < 11.0.1: denegación de servicio por expansión de patrones ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)) | `eslint` 10.13.0 | Media | Probar `overrides` en `pnpm-workspace.yaml` para forzar `minimatch` 11.0.1 o posterior (versión exacta). Si `eslint` no funciona con eso, aceptar, porque solo procesa código propio |

## Arquitectura

Se conserva la separación hexagonal (dominio, casos de uso, adaptadores), pero el código se organiza por módulo de negocio y no por capa técnica. La seguridad transversal vive en un solo lugar: una política declarada en cada ruta, que hoy está repartida entre `SeguridadConfig` y tres filtros.

```
api/
├── src/
│   ├── main.js               # config, restauración pendiente, migraciones, servidor
│   ├── config/               # variables de entorno validadas con Zod al arrancar
│   ├── plataforma/
│   │   ├── http/             # app Express, ayudante ruta(), errores {mensaje}, cabeceras, SPA
│   │   ├── seguridad/        # sesiones, CSRF, políticas por ruta, límites
│   │   ├── auditoria/        # bitácora encadenada, log de accesos, verificación
│   │   ├── db/               # Drizzle, esquema de tablas, transacciones
│   │   ├── archivos/         # subidas, URLs firmadas
│   │   └── cambios/          # SSE
│   └── modulos/
│       ├── auth/ usuarios/ instalacion/
│       ├── inventario/       # herramientas, materiales, consumibles, EPP, movimientos, ajustes, alertas
│       ├── asignaciones/     # asignaciones, devoluciones, escaneo (lote, express)
│       ├── compras/          # proveedores, compras, facturas, pagos, órdenes de compra
│       ├── personal/         # empleados, contratos, prestaciones, catálogos, minutas, entregas, simulador
│       ├── proyectos/
│       └── administracion/   # backup, importación, reportes PDF, búsqueda, dashboard, auditoría
├── drizzle/                  # migraciones SQL generadas y revisadas
├── jsconfig.json             # checkJs + strict para tsc en CI
└── test/
```

Cada módulo tiene cinco archivos base: `dominio.js` (tipos, fábricas y reglas puras, sin imports externos), `casos-de-uso.js` (orquesta y define sus puertos como `@typedef`), `repositorio.js` (consultas Drizzle y mapeo fila ↔ dominio), `esquemas.js` (Zod y mapeo DTO ↔ dominio) y `rutas.js` (política y handler). Las tablas Drizzle viven juntas en `plataforma/db/esquema.js`, porque `drizzle-kit` necesita verlas todas para generar migraciones. Así se evitan las \~80 interfaces de ceremonia del código Java.

### Tipos y límites entre capas (sin enums)

Cada capa es dueña de sus tipos, y los datos solo cambian de forma en los bordes. **El dominio no conoce Express, Drizzle ni Zod.** Así, un dato inconsistente no puede cruzar una capa sin pasar por un validador o un mapeador, y cambiar una columna o un campo de la API solo toca el adaptador y su mapeador.

| Capa | Su tipo | Dónde se define | Conversión en el borde |
| --- | --- | --- | --- |
| HTTP (adaptador de entrada) | DTO de entrada y salida | `esquemas.js` (Zod) | `aComando(dto)` hacia el caso de uso; `aSalida(entidad)` hacia el cliente |
| Aplicación | Comandos, resultados y puertos | `casos-de-uso.js` (`@typedef`) | — |
| Dominio | Entidades y valores | `dominio.js` (`@typedef` + fábricas) | — |
| Persistencia (adaptador de salida) | Filas Drizzle | `plataforma/db/esquema.js` | `aDominio(fila)` y `aFila(entidad)` en `repositorio.js` |

**Reglas**

1. **Regla de dependencia.** `dominio.js` solo importa el núcleo compartido (src/nucleo: ErrorDominio y tipos base, sin dependencias). Los casos de uso importan dominio y puertos. Solo los adaptadores importan Express, Drizzle o Zod. Se verifica con `no-restricted-imports` de ESLint por carpeta, sin plugins nuevos.
2. **Tipos inferidos encerrados.** `z.infer` y `$inferSelect` solo se usan dentro de su adaptador. Si una columna cambia, `tsc --checkJs` marca el error en el mapeador, no en 30 archivos.
3. **Validar una vez y construir con fábricas.** El borde valida la forma (Zod) y la fábrica del dominio valida las reglas de negocio (`crearFactura(datos)`). La fábrica devuelve un objeto congelado o lanza un `ErrorDominio` con `codigo` de texto, que el adaptador HTTP traduce a 400, 404 o 409.
4. **Valores con marca, no números sueltos.** Dinero y cantidades usan tipos marcados en JSDoc, así `tsc` impide sumar pesos con centavos o cantidades con dinero sin pasar por su función.
5. **Sin enums.** No se usa `@enum` ni objetos-enum exportados; lint lo prohíbe. En su lugar:
   - **Lo que el negocio puede cambiar** (niveles de acceso, tipos de contrato, prestaciones, categorías) es una **tabla catálogo** y se valida contra la BD, como ya hace el sistema actual.
   - **Lo que es fijo por definición** (tipo de movimiento `INGRESO`/`EGRESO`, estado de pago derivado) es una unión de literales en un `@typedef` del módulo dueño. Los demás módulos solo la importan como tipo (`import('...').Tipo`), sin dependencia en tiempo de ejecución.
   - **Acciones de auditoría:** texto con formato `recurso.accion` (`facturas.anular`), validado por patrón. Cada módulo declara las suyas, sin un enum central como el `Accion` de Java.

```js
// modulos/compras/dominio.js — solo importa el núcleo compartido
import { ErrorDominio } from '../../nucleo/errores.js';
/** @typedef {number & { readonly __marca: 'Centavos' }} Centavos */
/** @typedef {'PENDIENTE' | 'PARCIAL' | 'PAGADA'} EstadoPago */

/** @param {number} n @returns {Centavos} */
export const centavos = (n) => {
  if (!Number.isSafeInteger(n) || n < 0) throw new ErrorDominio('MONTO_INVALIDO');
  return /** @type {Centavos} */ (n);
};

/** @param {Centavos} total @param {Centavos} pagado @returns {EstadoPago} */
export const estadoPago = (total, pagado) =>
  pagado === 0 ? 'PENDIENTE' : pagado < total ? 'PARCIAL' : 'PAGADA';
```

### Equivalencias con el código actual

| Java actual | Node |
| --- | --- |
| `SeguridadConfig` + `FiltroLectorSoloLectura` | Política `acceso` declarada en cada ruta y evaluada por un middleware |
| `TokenAuthFiltro` | Middleware de autenticación, antes de todas las rutas `/api` |
| `FiltroRegistroPeticiones` | Middleware que escucha `res.on('finish')` y escribe el log de accesos |
| `@Transactional` | `db.transaction()` de Drizzle, que envuelve el caso de uso y su evento de auditoría; una llamada anidada es un savepoint |
| `Entidad*`, `Mapeador`, `*ConsultaJpa` | Tablas Drizzle + repositorio por módulo; tipos inferidos (`$inferSelect`) |
| `Especificaciones` | Constructor de filtros Drizzle con lista blanca, portado con la misma lógica |
| `ManejoGlobalExcepciones` | Manejador de errores de Express (4 argumentos), que devuelve `{mensaje}` y nunca expone trazas |
| `CambiosNotificador.publicar` | `notificador` transaccional (C16) creado en `main.js`: agrupa por recurso dentro de la transacción, publica una vez tras el commit externo y descarta en rollback |
| `RestauracionPendiente` | Paso de arranque en `main.js`, antes de abrir la BD |
| `BarridoSesionesDiario` | Tarea al arranque y luego diaria |

### Autorización declarativa y denegada por defecto

Express no obliga a declarar nada por ruta, así que las rutas no se registran con `router.get()` directamente. Se registran con un ayudante:

```js
ruta({
  metodo: 'PUT', path: '/api/facturas/:id',
  acceso: { roles: ['ADMIN', 'USUARIO'] },
  entrada: { params: IdParams, body: FacturaEntrada },
  salida: FacturaSalida,
  handler: actualizarFactura,
});
```

`ruta()` monta en orden: política de acceso, CSRF si el método escribe, validación Zod y el handler. Después filtra la respuesta con el esquema de salida. **Si falta `acceso`, `entrada` o `salida`, el servidor no arranca**, y una regla de lint prohíbe `router.get/post/put/delete` fuera de `ruta()`. La excepción de escritura para LECTOR (logout, cambiar-contraseña, simulador) se declara en su propia ruta. Una prueba genera la matriz de 216 rutas × 4 identidades (anónimo, LECTOR, USUARIO, ADMIN) y la compara con la tabla esperada, tomada de las reglas actuales.

### Recorrido de una petición

&#91;embedded content: recorrido de una petición · 9 pasos, 2 salidas de error\]

Los pasos 2 a 6 cortan la petición antes de tocar datos. Si el evento de auditoría no se puede guardar, el cambio se revierte completo.

## Diseño de seguridad

Cada control de esta sección cierra un hallazgo concreto (entre paréntesis). Los controles que ya funcionan se portan igual.

### Autenticación y sesiones

- Tokens opacos de 256 bits (base64url). En `sesiones.db` se guarda solo su SHA-256, como hoy.
- **Rotación del refresh token** en cada `POST /api/auth/renovar`. Si se reutiliza un refresh ya rotado, se revoca toda la sesión y se registra el evento. Hoy se reutiliza el mismo refresh durante 12 h.
- Cambiar nivel, bloquear o cambiar contraseña revoca las sesiones del usuario de inmediato, como hoy. Restaurar un backup revoca **todas** las sesiones.
- Se mantiene la regla de que root no inicia sesión.

### Login y fuerza bruta (S4, S9)

- Los intentos fallidos se guardan en una tabla SQLite, así que sobreviven reinicios. Se cuentan por usuario **y** por IP.
- Por usuario se aplica un retardo progresivo (1 s, 2 s, 4 s… hasta 30 s), no un bloqueo duro. Así nadie puede dejar fuera al admin desde afuera. Por IP sí hay bloqueo temporal.
- Si el usuario no existe, se compara contra un hash bcrypt ficticio para igualar el tiempo de respuesta. El mensaje sigue siendo "Credenciales inválidas".
- `cambiar-contrasena-usuario` con secreto raíz tiene su propio límite persistente por IP: 5 intentos por hora.

### Contraseñas y secreto raíz (S8, S10)

- Los hashes bcrypt actuales se verifican y, tras un login correcto, se rehashean con bcrypt de costo 12 (hoy son de costo 10).
- Las contraseñas nuevas exigen 12 caracteres como mínimo y se comparan contra una lista de contraseñas comunes. Las actuales siguen válidas hasta que se cambien. (Decisión pendiente D4.)
- `.env.auth` guarda solo el hash bcrypt del secreto de recuperación. El secreto en claro se muestra una sola vez, en la instalación. Al primer arranque, la migración convierte el archivo actual.

### Instalación (S2)

- Mientras la instalación está pendiente, el servidor genera un token de un solo uso y lo escribe en `/data/install-token` y en el log de arranque. `POST /api/instalacion/completar` lo exige y lo invalida al usarse.
- La inspección C03 exige la referencia ROOT y rechaza la BD si falta, para que una restauración por el asistente de instalación no pueda reabrir el modo instalación. La restauración manual (`restaurar-pendiente.db`) repite la misma inspección C03 al arrancar, antes del intercambio, así que una BD sin referencia ROOT se rechaza y tampoco reabre el modo instalación.

### Archivos subidos (S1)

- Lista blanca por contenido real (magic bytes): JPEG, PNG y WebP. PDF solo si se confirma que se necesita. La extensión se asigna según el tipo detectado, nunca según el nombre original.
- Se sirven con `Content-Type` fijo, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox` y `Cache-Control: private`.
- Se acceden por URL firmada con HMAC y caducidad de 10 minutos (cambio C1). El nombre UUID deja de ser el único control.

### Backup, restauración e importación (S7, A4)

- Las subidas se procesan en streaming a un archivo temporal, no en memoria. Hay límites de número de entradas, tamaño descomprimido total y razón de compresión.
- La restauración de la BD es manual y no tiene endpoint HTTP: el operador copia el archivo como `restaurar-pendiente.db` en la carpeta de la base con el servicio detenido. Al arrancar, antes del intercambio, el staging se inspecciona con la misma C03 de la restauración por el asistente de instalación, abierto en solo lectura y con `trusted_schema=OFF` (no corre ninguna función ni tabla virtual que traiga el archivo): firma SQLite, `PRAGMA integrity_check`, tablas requeridas, versión de esquema, objetos del esquema, triggers de `auditoria`, cadena de auditoría y referencia ROOT. Si la BD viva no se puede abrir, la inspección corre solo contra las migraciones (sin el esquema vivo): una validación menos estricta, pensada para recuperar una BD corrupta. En detalle:
  - Cada fila de `esquema_version` debe ser una migración de esta versión de la aplicación con el mismo SHA-256, sin importar los fines de línea (la misma regla del migrador). Si el backup trae versiones que la app no tiene o un SHA distinto, se rechaza: "El backup proviene de una versión más nueva o distinta de la aplicación".
  - Lista blanca de `sqlite_master`: cada tabla, índice, trigger o vista del backup debe existir en el esquema vivo con el mismo tipo y la misma tabla; los triggers y las vistas, además, con el mismo SQL, y una tabla no puede ser virtual si la viva no lo es. Se admiten `sqlite_sequence`, `sqlite_autoindex_*` y las tablas heredadas `facturas`, `lineas_facturas` y `pagos_factura`. Un backup de una versión anterior puede tener menos objetos: se migra al arrancar.
  - Los triggers `auditoria_sin_update` y `auditoria_sin_delete` deben estar, con su SQL canónico (sin contar espacios ni fines de línea).
  - La cadena de hashes de la `auditoria` del backup se recalcula por lotes de `seq`, con la misma verificación de `GET /api/auditoria/verificar`.
  - La BD del Java (sin `esquema_version` ni `auditoria`) sigue rechazada; entra solo por migración al arrancar sobre el mismo volumen.
  - Los mensajes de rechazo son cortos, en español, dicen qué hacer y no nombran objetos del archivo.
- Al arrancar, antes del cambio, se guarda la BD actual en `antes-de-restaurar-<marca>.db` (0600) y se lee, en solo lectura, el último `seq` y `hash` de su bitácora. El evento `backup.restaurar` escrito en la BD restaurada los lleva en `ultimoSeqAnterior` y `ultimoHashAnterior`, y también salen en el log de arranque (C04a).
- Si el staging no pasa la inspección C03, no se aplica ni se borra: se renombra a `restaurar-pendiente.rechazado-<marca>.db` junto a la base para que el operador lo vea, se arranca con la BD actual y se registra `backup.restauracion_rechazada` en la BD que queda. Si la BD viva está corrupta pero el staging es válido, la corrupta se aparta como `<base>.corrupta-<marca>.db` y se aplica el staging: la recuperación no queda bloqueada por la BD dañada. Si la BD viva está corrupta y el staging es inválido, no se borra nada (quedan la BD y el `.rechazado`) y el arranque falla por la BD corrupta, como hoy.
- Si la BD restaurada no se puede preparar (falla su copia previa o una migración), se vuelve a poner `antes-de-restaurar-<marca>.db`, el log lo explica en español, se registra `backup.restauracion_fallida` en la BD que queda y el servicio arranca con la BD anterior. Si la base anterior estaba dañada (apartada como `<base>.corrupta-<marca>.db`), no se puede volver atrás: el arranque se detiene con un error en español, se conservan la base restaurada y la copia dañada, y el operador debe intervenir a mano. Una restauración nunca deja el servicio sin poder arrancar salvo que no exista ninguna base utilizable. No hay reinicio automático (`restart: "no"`) ni reinicio desde la web.
- Antes de aplicar migraciones pendientes (por ejemplo, tras actualizar la imagen; la 0009 a centavos no tiene vuelta atrás) se crea `antes-de-migrar-<versión destino>.db` en la carpeta de backups con la API de backup de SQLite, permisos 0600 y `PRAGMA integrity_check` (C30). Si la copia falla, el servicio no arranca y no se migra nada. No se copia si no hay migraciones pendientes ni sobre el archivo vacío del primer arranque, y nunca se sobrescribe una copia anterior (la segunda lleva `-<marca>`).
- Después de migrar, el arranque revisa los triggers de solo inserción de `auditoria`: si faltan se crean y si su SQL difiere se recrean, en una transacción junto con el evento `sistema.triggers_auditoria`.
- Importar exige confirmar la contraseña del admin en la misma petición. Restaurar no tiene petición HTTP: es manual, con el servicio detenido, y el arranque registra el evento con el SHA-256 del archivo.

### Entrada, salida y errores (S6)

- Cada ruta declara esquemas Zod `.strict()` de body, query y params. Un campo desconocido devuelve 400. Los campos que el servidor controla (`id`, `codigo`, stock, totales, fechas de auditoría) no están en el esquema de entrada.
- Cada ruta declara también el esquema de salida, y `ruta()` arma la respuesta con él. Un campo que no esté en el esquema, como `passwordHash`, no se puede filtrar aunque el repositorio lo devuelva.
- `express.json({ limit: '1mb' })` y `multer` con 10 MB por archivo y número máximo de partes. Un error 500 devuelve un mensaje genérico con `requestId` y nunca la traza.
- Las consultas pasan siempre por Drizzle con parámetros. El SQL crudo (`sql\`…\`` ) solo se permite con valores interpolados como parámetro, nunca con  `sql.raw\` sobre datos del usuario; una regla de lint lo vigila.

### Red, cabeceras y CSRF (S3, S5)

- `app.set('trust proxy', false)` por defecto: la IP es la del socket. Solo se confía en `X-Forwarded-For` si se configura una lista explícita de proxies. La misma IP (`req.ip`) se usa en login, log de accesos y auditoría.
- `helmet` con CSP para la SPA (`default-src 'self'`, `img-src 'self' data: blob:`, `frame-ancestors 'none'`), `Referrer-Policy: same-origin`, HSTS cuando haya TLS y `x-powered-by` desactivado.
- `cors` montado antes de las rutas, con orígenes exactos por entorno en `CORS_ORIGENES` y credenciales habilitadas solo para ellos. Las escrituras con `Origin` fuera de la lista se rechazan con 403. Reglas completas en Dependencias explícitas.
- CSRF con middleware propio de doble envío firmado: `GET /api/auth/csrf` devuelve el token en el body y lo fija en una cookie firmada con HMAC. El cliente lo envía en `X-XSRF-TOKEN`, como hoy. Las mismas rutas quedan exentas.
- SSE solo con sesión (cambio C2). Se publica solo el nombre del recurso, como hoy.
- `express-rate-limit` con un almacén propio en SQLite (la interfaz de store es enchufable), para que los contadores sobrevivan reinicios: un límite global por IP y uno más estricto para `/api/auth/*` e `/api/instalacion/*`.

### Ejecución y contenedor

- La imagen corre como usuario no root, con el sistema de archivos raíz en solo lectura. Solo `/data` y `/tmp` se pueden escribir.
- El modelo de permisos de Node (`--permission`) restringe la escritura a `/data` y `/tmp` y la lectura a la app y a `/data`. `--allow-addons` es necesario por `better-sqlite3`.
- Los temporales de la API (subidas en curso y el ZIP de archivos) van a `/data/tmp`, en disco, no al `tmpfs` de `/tmp` (que ocupa RAM). La carpeta tiene permisos 0700 y se vacía en cada arranque.
- El registro de la aplicación (stdout) usa el driver `json-file` de Docker con rotación (`max-size: 20m`, `max-file: 5`), así que sigue visible con `docker compose logs` y en Docker Desktop. No guarda cabeceras secretas ni los parámetros `exp`/`sig` de las URL firmadas, ni los archivos estáticos de la SPA.
- La configuración se valida al arrancar; si falta un secreto o una ruta, el servidor no inicia.
- `HOST` vale `127.0.0.1` por defecto (un `node src/main.js` suelto no queda expuesto a la LAN); las imágenes y los tres compose de `api/` fijan `HOST=0.0.0.0` dentro del contenedor.
- La clave de firma vive en `DATA_DIR/secreto-firma` (o en la ruta de `SECRETO_FIRMA_FILE`, relativa a `DATA_DIR`; nunca en `DATA_DIR/tmp`).
- El puerto sigue atado a `127.0.0.1:8080`.

## Diseño de auditoría

Todo cambio de datos deja un evento con quién, cuándo, desde dónde, qué entidad y los valores antes y después. El evento se escribe **en la misma transacción** que el cambio: si la auditoría falla, el cambio no se guarda. Los eventos forman una cadena de hashes que delata cualquier edición posterior. Esto cierra A1 a A4 y A8.

### Dos registros separados

| Registro | Qué guarda | Dónde | Retención |
| --- | --- | --- | --- |
| Log de accesos | Cada petición `/api/**`: usuario, rol, IP, método, ruta, estado, duración, `requestId` | JSONL diario, igual que `log_` / `log_get_` hoy | Configurable (`LOG_RETENCION_DIAS`) |
| Bitácora de auditoría | Cambios de negocio y eventos de seguridad, encadenados por hash | Tabla `auditoria` en la BD principal, solo inserción | Permanente; nunca se borra |

### Evento de auditoría

```json
{
  "seq": 18452,
  "id": "01JC9Z6Q0V7X3M2K8R4T5N1PBE",
  "fecha": "2026-11-14T15:02:11.384Z",
  "actor": { "usuarioId": 3, "username": "jperez", "nivel": "USUARIO", "sesionId": 912 },
  "origen": { "ip": "172.18.0.1", "requestId": "r-7f3a", "ruta": "PUT /api/facturas/88" },
  "accion": "EDITAR",
  "entidad": { "tipo": "facturas", "id": "88" },
  "cambios": [ { "op": "replace", "path": "/lineas/0/costoUnitario", "antes": 120000, "despues": 125000 } ],
  "motivo": null,
  "resultado": "OK",
  "hashPrevio": "9c1e…",
  "hash": "4b7a…"
}
```

- `hash` = SHA-256 de la serialización canónica del evento (claves ordenadas, sin `hash`) concatenada con `hashPrevio`.
- Los campos sensibles se reemplazan por `"[REDACTADO]"` antes de escribir: `passwordHash`, tokens, secretos y contraseñas.
- Acciones: las del enum actual (`LOGIN_OK`, `LOGIN_FALLIDO`, `CREAR`, `EDITAR`, `ELIMINAR`, `RESTAURAR`…) más `ANULAR`, `REUTILIZACION_TOKEN`, `MIGRACION` y `VERIFICACION`.
- También se auditan las lecturas sensibles: descarga de backup, exportación de uploads y consulta de auditoría.

### Solo inserción, impuesto por la base de datos

```sql
CREATE TRIGGER auditoria_sin_update BEFORE UPDATE ON auditoria
BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END;
CREATE TRIGGER auditoria_sin_delete BEFORE DELETE ON auditoria
BEGIN SELECT RAISE(ABORT, 'auditoria es solo insercion'); END;
```

Los triggers frenan errores y modificaciones a través de la app. Quien tenga acceso al archivo puede quitarlos, por eso existe la cadena de hashes y el anclaje externo:

- **Verificación:** `GET /api/auditoria/verificar` (solo ADMIN) y un script de línea de comandos recalculan la cadena y señalan el primer evento roto.
- **Anclaje diario:** al cerrar el día se escribe `seq` + `hash` del último evento en `/data/logs/anclas.jsonl` y en un destino fuera del equipo (decisión pendiente D5). Para alterar la historia sin ser detectado habría que alterar también esa copia.

### Cómo se escribe sin repetir código en 37 tablas

Un ayudante `conAuditoria(ctx, tx, entidad, id, fn)` lee el estado anterior, ejecuta el cambio, lee el estado nuevo, calcula el diff (JSON Patch) e inserta el evento. Todo ocurre dentro de la misma transacción. Los casos de uso no llaman a la auditoría a mano. Una prueba recorre todos los endpoints de escritura de `test-api.mjs` y exige al menos un evento por petición exitosa.

### Anulación en vez de borrado (A2, cambio C4)

- Facturas, pagos, compras, devoluciones, órdenes de compra, ajustes, movimientos, asignaciones, entregas, contratos y minutas reciben `anulado_en`, `anulado_por` y `motivo_anulacion`.
- `DELETE` sigue respondiendo 204, pero marca el registro como anulado. Los listados y los totales excluyen anulados por defecto.
- Cuando la anulación afecta stock, se genera un **movimiento compensatorio** y el original no se borra. Se respeta la regla actual de que el movimiento es el único escritor del stock.
- Los catálogos sin historia (proveedor sin documentos, por ejemplo) se pueden seguir borrando físicamente, y el borrado también queda en la bitácora.

### Restauraciones y continuidad

Restaurar un backup trae la bitácora de ese backup. Como la restauración es manual (no hay subida HTTP), el archivo solo se comprueba con la firma SQLite antes del intercambio y con la versión de esquema al abrir. Al arrancar se inserta en ella el evento `backup.restaurar` con el SHA-256 del archivo, la copia de la BD reemplazada y el último `seq` y `hash` de la cadena anterior, leídos de esa BD en solo lectura justo antes del cambio (C04a). El evento lo escribe el contexto de sistema (`sistema`), no un usuario: no hay petición que lo identifique. Así queda registrado dónde se bifurcó la historia. Cuando exista el anclaje externo (C04b), ese último `hash` se podrá comparar con él.

### Consulta

- `GET /api/auditoria` y `GET /api/auditoria/fechas` mantienen sus parámetros y campos, para que `Auditoria.jsx` siga funcionando. Ahora leen de la tabla indexada, no de los archivos.
- Rutas nuevas: `GET /api/auditoria/cambios?entidad=&id=` (historia de un registro), `GET /api/auditoria/verificar` y `GET /api/auditoria/exportar` (JSONL con manifiesto de hashes).

## Modelo de datos y migración de datos

Las 37 tablas actuales se conservan con los mismos nombres. Un script de migración de un solo paso convierte la BD existente y produce un informe verificable. El informe queda como primer evento (`MIGRACION`) de la bitácora.

### Esquema

- **Migración 0001 (línea base):** `drizzle-kit pull` sobre una copia de producción genera las tablas Drizzle del esquema que Hibernate dejó realmente. No se reconstruye a partir de las entidades Java, porque `ddl-auto: update` pudo dejar columnas huérfanas. Esa salida se revisa a mano y se marca como aplicada en las BD existentes.
- **Migración 0002 (seguridad y auditoría):** tablas `auditoria`, `intentos_login` y `esquema_version`; columnas `anulado_*` en las tablas de documentos; índices para los filtros de `/paginado`; triggers de solo inserción (SQL escrito a mano dentro de la migración, porque `drizzle-kit` no genera triggers).
- **Migración 0003 (tipos):** dinero y cantidades a enteros escalados; fechas a UTC ISO-8601. Es un script de datos, no solo DDL.
- **Migración 0010 (C19):** índices de expresión `lower(nombre)` (no únicos) para las comprobaciones de nombre único que el paginado y la importación CSV hacían con recorrido completo; la unicidad sigue siendo regla de caso de uso.
- Desde aquí, cada cambio de esquema se genera con `drizzle-kit generate`, se revisa el SQL en el PR y se aplica al arrancar con el migrador de Drizzle. **Nunca `drizzle-kit push` en producción**, que es el equivalente a `ddl-auto: update`.
- Si al arrancar hay migraciones pendientes, antes de aplicarlas se guarda `antes-de-migrar-<versión destino>.db` (0600, verificada con `integrity_check`); sin esa copia no se migra (C30, detalle en "Backup, restauración e importación").

### Conversión de tipos

| Dato | Hoy | Nuevo | Regla |
| --- | --- | --- | --- |
| Dinero en facturas, líneas, órdenes, pagos, último costo | `Double` (9 entidades) | `INTEGER` en centavos | Redondeo half-even; el informe lista cada fila cuyo valor cambie más de 0,005 |
| Montos y porcentajes de contratos y prestaciones | `BigDecimal` | `INTEGER` escalado (dinero ×100, porcentaje ×10 000) | Validar antes si la escala por defecto de Hibernate truncó valores, por ejemplo porcentajes ARL con 3 decimales |
| Stock y cantidades de consumibles | `BigDecimal` | `INTEGER` en milésimas | Sin pérdida esperada; se verifica por suma de control |
| Fechas y horas | `String` en dos formatos | Instante UTC `…Z`; fechas sin hora como `YYYY-MM-DD` | La hora local sin zona se interpreta como `America/Bogota` (TZ del contenedor) |

La API sigue serializando números JSON con decimales, igual que hoy. El escalado es interno.

Costo promedio (C07): un replay por producto parte del saldo inicial (stock − Σ movimientos vigentes), valuado al costo base (o al último costo heredado, que se congela como base), y aplica los ingresos con precio de compra; se rehace cuando cambia un movimiento manual, salvo que sea —y siga siendo— el último EGRESO del orden `(fecha, id)`; el cambio queda auditado. Las fotos de costo de las asignaciones no se tocan.

### Qué se migra y qué no

- **Usuarios:** se migran con sus hashes bcrypt; se rehashean al iniciar sesión.
- **Sesiones:** no se migran. Todos vuelven a iniciar sesión después del corte.
- **Uploads:** se copian y cada archivo se reclasifica por magic bytes. Los que no pasen la lista blanca van a cuarentena y salen en el informe; no se borran.
- **Logs JSONL antiguos:** se archivan sin cambios con un manifiesto SHA-256 por archivo. Siguen consultables como origen `legado`.
- **Secreto raíz:** se reemplaza por su hash bcrypt.

### Informe de migración

Por tabla: filas antes y después, suma de control de columnas numéricas, filas con redondeo y filas rechazadas. Por archivo: SHA-256 de la BD de origen y del resultado. Si alguna tabla no cuadra, la migración aborta y deja la BD original intacta.

## Plan de migración

Son cinco fases, de 10 a 14 semanas con un desarrollador senior. Cada fase tiene una puerta de salida medible, y la regla es la misma en todas: **la suite de contrato pasa contra Node antes de avanzar**.

&#91;embedded content: fases del port · 5 fases, 4 puertas\]

Con dos desarrolladores, las fases 1 a 3 se solapan en parte y el total baja a 6–8 semanas. La fase 4 se repite en cada sitio instalado.

### Orden de port de módulos (fase 2)

El orden va de menos a más dependencias y riesgo:

1. Catálogos simples: proveedores, proyectos, empleados.
2. Inventario: herramientas, materiales, consumibles, EPP, sus movimientos y ajustes.
3. Asignaciones, devoluciones y escaneo (lote FIFO y express).
4. Compras, facturas, pagos y órdenes de compra.
5. Personal: contratos, catálogos de prestaciones, calculadora y simulador, minutas, entregas de EPP y ropa.
   - La calculadora se porta con los casos de `CalculadoraPrestacionesTest` y `SimuladorCostoAplicacionTest` como resultados de referencia. La diferencia permitida es cero pesos.
6. Administración: backup, importación, reportes PDF, búsqueda global, dashboard.

Cada grupo se cierra cuando pasan sus aserciones de `test-api.mjs` y `test-listados.mjs`, sus pruebas unitarias portadas de JUnit y la verificación de que cada escritura deja su evento de auditoría.

### Convivencia

En producción **no** corren los dos backends contra la misma BD. Serían dos escritores, y Hibernate con `ddl-auto: update` puede alterar el esquema migrado. En desarrollo sí se puede: un proxy reparte rutas por prefijo entre Java y Node sobre una BD de prueba, para validar módulo por módulo con el frontend real.

### Corte por sitio

1. Anunciar la ventana. Detener el contenedor Java con `scripts/stop.ps1`, que conserva el volumen.
2. Copiar `/data` completo y calcular su SHA-256.
3. Ejecutar la migración y revisar el informe. Si no cuadra, se aborta.
4. Levantar la imagen Node y correr `verify-deploy` adaptado, en modo no destructivo.
5. Entregar el nuevo token de instalación solo si el sitio es nuevo.

**Rollback:** se conserva la imagen Java y la copia de `/data` durante 30 días. Volver atrás pierde lo registrado después del corte, así que la decisión se toma en las primeras horas.

### Artefactos de despliegue que cambian

- `backend/Dockerfile.prod` pasa a ser `api/Dockerfile`: etapa de build `node:26.13.0-alpine` que compila React y la API, y etapa final con la misma imagen, fijada por digest y con usuario no root.
- `docker-compose*.yml`: mismo volumen `/data`, mismo puerto, `read_only: true` y `tmpfs: /tmp`.
- Los scripts `.ps1`, `.sh` y `.bat` siguen igual; solo cambia el nombre de la imagen.

## Decisiones pendientes y riesgos

Quedan cuatro decisiones abiertas. Base de datos, framework y lenguaje ya se decidieron (D1, D6, D7). Cada decisión abierta trae una recomendación, así que se puede avanzar con ella si no hay objeción.

| ID | Decisión | Estado | Recomendación o resultado |
| --- | --- | --- | --- |
| D2 | ¿Anulación en vez de borrado para todos los documentos de la lista? | Abierta | Sí. Sin esto, la bitácora registra el borrado, pero el registro de negocio desaparece. |
| D3 | ¿Se aceptan los 4 cambios deliberados del contrato (C1–C4)? | Abierta | Sí. Son \~20 líneas de frontend en total. |
| D4 | ¿Mínimo de 12 caracteres para contraseñas nuevas? | Abierta | Sí, sin forzar el cambio de las actuales. Las pruebas usan `AdminTest2026` (13 caracteres). |
| D5 | ¿A dónde va el anclaje diario de la auditoría? | Abierta | Correo diario al admin con `seq` + hash. Otras opciones: nube o USB. |
| D1 | ¿SQLite o PostgreSQL? | Decidida 31-oct-2026 | SQLite. Si más adelante hay varios sitios, Drizzle también soporta Postgres, aunque las tablas se declaran por dialecto y habría que portarlas. |
| D6 | ¿Qué framework HTTP? | Decidida 31-oct-2026 | Express 5, con el ayudante `ruta()` para exigir esquemas y política. |
| D7 | ¿Qué lenguaje y acceso a datos? | Decidida 31-oct-2026 | JavaScript + JSDoc con `tsc --checkJs` en CI; Drizzle 0.45.x. |

### Riesgos

| Riesgo | Efecto | Mitigación |
| --- | --- | --- |
| Diferencias de redondeo entre `BigDecimal` y `decimal.js` en prestaciones | Valores de contrato distintos a los actuales | Casos JUnit como referencia, diferencia permitida cero; ejecutar ambos motores sobre los contratos reales antes del corte |
| Una ruta Express registrada sin validación ni política | Vuelve S6 o se abre un endpoint | El ayudante `ruta()` y el arranque fallan si falta algo; lint prohíbe `router.*` directo; la matriz de autorización cubre las 216 rutas |
| JavaScript sin compilación deja pasar errores de tipo | Fallos en ejecución | `// @ts-check` obligatorio y `tsc --noEmit --checkJs --strict` como paso bloqueante de CI |
| Drizzle 1.0 sale estable con cambios incompatibles | Actualización forzada a mitad del proyecto | Quedarse en 0.45.x hasta el corte; migrar a 1.0 después, como tarea aparte con las mismas suites |
| Fin de vida de Express 5.x (no antes de abril 2027) | Sin parches si sale Express 6 | Revisar el calendario de Express cada trimestre; el ayudante `ruta()` aísla la mayor parte del código |
| Datos ya truncados o inconsistentes por `Double` o `ddl-auto` | La migración descubre diferencias | Ensayo de migración sobre copia real en la fase 0; el informe decide |
| `better-sqlite3` es un addon nativo | Fallo de compilación en Alpine/musl o en Windows de desarrollo | Compilar en la etapa de build de la imagen; desarrollo, pruebas y producción usan la misma imagen Alpine (norma 1), así que nunca se compila en Windows |
| Diferencias sutiles de serialización JSON con Jackson (nulos, fechas, enteros grandes) | El frontend recibe otra forma | Respuestas de referencia capturadas del backend Java y comparadas campo a campo |
| Semántica CSRF XOR de Spring Security | El frontend falla al enviar escrituras | El frontend ya envía el token del body; validar con `test-auth.mjs` desde la fase 1 |
| Ritmo de parches de seguridad de Node, Express y sus middlewares | Exposición si no se actualiza | Renovate semanal y ventana de actualización mensual documentada |

## Criterios de aceptación

El port se acepta cuando se cumplen las 12 condiciones siguientes. Todas se pueden comprobar en CI o en la verificación de despliegue.

- [ ] `test-auth.mjs`, `test-api.mjs` (294 aserciones), `test-listados.mjs`, `test-sse.mjs` y `test-react-api.mjs` pasan contra Node, solo con los ajustes de C1–C4.
- [ ] Las pruebas unitarias portadas de los 15 archivos JUnit pasan, incluidas calculadora y simulador con diferencia cero.
- [ ] La matriz de autorización (216 rutas × 4 identidades) coincide con la tabla esperada, y el servidor no arranca si una ruta no declara política o esquemas.
- [ ] `tsc --noEmit --checkJs --strict` termina sin errores y no hay archivos sin `// @ts-check`.
- [ ] Cada petición de escritura exitosa de `test-api.mjs` produce al menos un evento de auditoría con entidad, id y diff.
- [ ] Prueba de manipulación: `UPDATE` y `DELETE` sobre `auditoria` fallan por trigger. Una edición directa del archivo, con los triggers eliminados, es detectada por `/api/auditoria/verificar`.
- [ ] Cada hallazgo S1–S10 y A1–A8 tiene al menos una prueba que falla contra el backend Java y pasa contra Node.
- [ ] Un ensayo de migración sobre una copia real de producción cuadra en todas las tablas, con informe archivado.
- [ ] `pnpm audit --prod` sin vulnerabilidades altas ni críticas, SBOM generado con `pnpm sbom`, y `pnpm ci` pasando las políticas de cuarentena y confianza.
- [ ] La imagen corre como usuario no root, con FS de solo lectura y `--permission` activo, y pasa `verify-deploy`.
- [ ] Un escaneo básico con OWASP ZAP sobre el contenedor no reporta hallazgos altos.

* [ ] Cada corrida de pruebas y cada despliegue tienen su `reportes/vulnerabilidades-AAAA-MM-DD.md` (norma 3), sin hallazgos críticos o altos abiertos en producción.

## Anexo: inventario de endpoints

Los 216 endpoints actuales, agrupados por el módulo Node que los absorbe. Conteo extraído de las anotaciones `@*Mapping` de los 45 controladores.

| Módulo Node | Recursos (`/api/...`) | Endpoints |
| --- | --- | --- |
| personal | empleados (+ equipamiento), contratos, prestaciones, tipos-contrato, matriz-prestaciones, parametros-legales, minutas, entregas-epp, entregas-ropa, simulador-costo | 64 |
| inventario | herramientas, materiales, consumibles, epp, movimientos-\* (4), ajustes, alertas | 62 |
| compras | compras (+ devoluciones de compra), facturas (+ pagos), pagos-factura, ordenes-compra, proveedores | 29 |
| asignaciones | asignaciones-herramientas, -materiales, -consumibles, devoluciones, escaneos (simple, lote, express) | 25 |
| plataforma y auth | auth, usuarios, instalacion, archivos, cambios (SSE) | 16 |
| administracion | backup, importar, reportes (4 PDF), buscar, dashboard, auditoria | 13 |
| proyectos | proyectos | 7 |
| **Total** |  | **216** |

Endpoint aditivo del port (no existe en Java, no cambia el contrato): `GET /api/sistema/estado` (ADMIN o ROOT),
diagnóstico para el operador —versión, espacio en disco, tamaño de la BD, backups guardados, restauración
pendiente o fallida, postura de seguridad (`seguridad`: perfil, origen de la clave de firma, cantidad de
orígenes CORS, proxy sin `TRUST_PROXY`) y avisos—, sin rutas de archivos, IP ni secretos. Módulo `src/modulos/sistema/`.

Fuente: repositorio `inventrory`, rama `main`, commit `aadb707`. Fechas y versiones de Node, Express y Drizzle consultadas el 31-oct-2026 en las fuentes enlazadas en la sección de stack.
