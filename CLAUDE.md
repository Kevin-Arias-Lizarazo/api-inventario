# CLAUDE.md — Port de la API de Inventario a Node.js

Este archivo manda. Si algo de `AGENTS.md`, `HANDOFF.md` o `README.md` lo contradice, gana este archivo.
La implementación en `api/src/` es la referencia de comportamiento y `api/GUIA-PORT.md` explica cómo
está armada. `docs/diseno-port.md` conserva el razonamiento histórico del port; léelo antes de la
primera tarea de cada sesión junto con esta guía.

## 0. Modo de trabajo (obligatorio)

1. **Modo actual: SOLO ESCRIBIR CÓDIGO.** No ejecutes `pnpm`, `npm`, `node`, `docker`, pruebas,
   migraciones, linters ni `git commit/push` hasta que el usuario escriba literalmente
   **"puedes ejecutar"**. Leer archivos (`cat`, `grep`, `ls`) sí está permitido.
2. Responde al usuario en **español**, corto y directo. Sin relatar cada paso.
3. Si una instrucción del usuario contradice este archivo, pregunta antes de hacerlo (una sola pregunta).
4. Si no estás seguro de un dato del contrato actual, **léelo del código en `api/src/`**; no lo inventes.
5. Al terminar una tarea: lista de archivos creados/cambiados, qué quedó pendiente y qué decisiones tomaste.
6. **No modifiques el contrato HTTP existente** salvo que el usuario lo pida expresamente: la
   funcionalidad nueva va en endpoints nuevos.
7. Convención del dueño: nombres de recursos, entidades y módulos en **español**;
   comentarios de código en **inglés**.

## 1. Qué se construye

La API en `api/` expone **el mismo contrato HTTP** heredado: mismas rutas, métodos, nombres de campos
JSON, códigos de estado y mensajes de error `{"mensaje": "..."}` en español. Los clientes HTTP no
deben notar cambios, salvo estos puntos deliberados:

| # | Cambio |
|---|---|
| C1 | `/archivos/*` exige URL firmada (HMAC, 10 min). La API devuelve `fotoUrl`/`firmaUrl` ya firmadas al serializar. |
| C2 | SSE `/api/cambios/suscripcion` exige sesión vía cookie HttpOnly `sse_token` (path `/api/cambios`), emitida en login/renovar. |
| C3 | `POST /api/instalacion/completar` exige un token de un solo uso escrito en `/data/install-token` y en el log de arranque. |
| C4 | `DELETE` de documentos de negocio **anula** (marca `anulado_en/anulado_por/motivo_anulacion`), responde 204 igual. |
| C5 | Todo el dinero en la API (entrada y salida) va en centavos enteros; el frontend formatea. |
| C6 | /api/facturas se unifica en /api/compras: la compra es la factura del proveedor (precios, total, pagos y saldo por documento); dinero guardado en centavos. |

Cualquier otra diferencia contra el contrato HTTP documentado es un error.

## 2. Stack fijo (versiones exactas, sin `^` ni `~`)

| Paquete | Versión | Tipo |
|---|---|---|
| Node.js | 26.13.0 | runtime (imagen `node:26.13.0-alpine` fijada por digest) |
| pnpm | 12.16.1 | gestor (plan B: 11.28.9) |
| express | 5.3.0 | prod |
| zod | 4.6.7 | prod |
| cors | 2.8.6 | prod |
| bcrypt | 6.0.0 | prod (plan B: bcryptjs 3.0.3) |
| helmet | 8.3.0 | prod |
| express-rate-limit | 8.7.1 | prod |
| cookie-parser | 1.4.7 | prod |
| multer | 2.5.0 | prod |
| drizzle-orm | 0.45.4 | prod (NO usar 1.0 RC) |
| drizzle-zod | 0.8.3 | prod |
| better-sqlite3 | 13.0.3 | prod |
| decimal.js | 10.6.0 | prod |
| pino | 10.4.0 | prod |
| pino-http | 11.0.0 | prod |
| pdfkit | 0.20.2 | prod |
| csv-parse | 7.0.3 | prod |
| yauzl | 3.4.0 | prod |
| drizzle-kit | 0.31.11 | dev |
| typescript | 6.0.3 | dev (solo `tsc --checkJs`; NO 7.x todavía) |
| @types/node | 26.6.5 | dev |
| @types/express | 5.0.6 | dev |
| eslint | 10.13.0 | dev |

No agregues dependencias nuevas sin preguntar. Si hace falta una, propón versión exacta y por qué.

## 3. Normas

- **Todo corre en Docker** (dev, pruebas y producción con la misma imagen base). Nadie instala Node en el host.
- **pnpm**, nunca npm (npm solo para `npm install -g pnpm@12.16.1` dentro del Dockerfile).
  `package.json` con `"engines": {"node": "26.13.0"}` y `"packageManager": "pnpm@12.16.1"`.
- `pnpm-workspace.yaml` obligatorio:
  ```yaml
  minimumReleaseAge: 10080
  minimumReleaseAgeStrict: true
  trustPolicy: no-downgrade
  blockExoticSubdeps: true
  strictDepBuilds: true
  engineStrict: true
  saveExact: true
  allowBuilds:
    better-sqlite3: true
    bcrypt: true
    esbuild: false
  ```
- **JavaScript ESM + JSDoc**, `// @ts-check` en la primera línea de **todo** archivo `.js`.
  JSDoc en estilo compatible con TypeScript 7: `@typedef`, tipos de función `(a: string) => void`,
  **prohibidos** `@enum`, `@class` y la sintaxis Closure `function(string): void`.
- Antes de cualquier corrida de pruebas (cuando se permita ejecutar): verificación de vulnerabilidades
  (norma 3 de `docs/diseno-port.md`), reporte en `reportes/vulnerabilidades-AAAA-MM-DD.md`.
  Nunca `pnpm audit --fix` automático. Nunca `drizzle-kit push`.

## 4. Arquitectura (hexagonal + interfaces de dependencias)

```
api/
├── src/
│   ├── main.js                # raíz de composición: crea dependencias, BD, app y arranca
│   ├── config/                # variables de entorno validadas con Zod
│   ├── nucleo/                # ErrorDominio, tipos base (Centavos...), diff; SIN dependencias
│   ├── dependencias/          # INTERFACES DE DEPENDENCIAS (ver 4.1)
│   ├── plataforma/
│   │   ├── http/              # Express, ayudante ruta(), errores, cabeceras, CORS, SPA
│   │   ├── seguridad/         # sesiones, CSRF, políticas, intentos de login, límites
│   │   ├── auditoria/         # bitácora encadenada por hash + log de accesos JSONL
│   │   ├── db/                # Drizzle: conexión, esquema, migrador, listados
│   │   ├── archivos/          # subidas (magic bytes) y URLs firmadas
│   │   └── cambios/           # SSE
│   └── modulos/<modulo>/
│       ├── dominio.js         # tipos, fábricas, reglas puras (solo importa src/nucleo)
│       ├── casos-de-uso.js    # orquesta; recibe puertos por inyección
│       ├── repositorio.js     # Drizzle + mapeo fila <-> dominio
│       ├── esquemas.js        # Zod + mapeo DTO <-> dominio
│       └── rutas.js           # registra rutas con ruta()
├── drizzle/principal/*.sql    # migraciones numeradas de inventario.db
├── drizzle/sesiones/*.sql     # migraciones de sesiones.db
└── test/
```

### 4.1 `src/dependencias/` — interfaces de dependencias

Cada librería de terceros que usa la lógica de la app se envuelve aquí detrás de un contrato propio,
para poder cambiarla sin que el resto se entere.

- `contratos.js`: solo `@typedef` de las interfaces (`Hasher`, `Registro`, `Reloj`, `Aleatorio`,
  `Resumen`, y después `GeneradorPdf`, `LectorCsv`, `LectorZip`, `Decimal`).
- Una implementación por archivo: `hasher-bcrypt.js`, `registro-pino.js`, `reloj-sistema.js`,
  `cripto-node.js`, etc.
- `index.js`: `crearDependencias(config)` decide qué implementación se usa (único lugar a cambiar).
- **Solo `src/dependencias/` puede importar** `bcrypt`, `pino`, `decimal.js`, `pdfkit`, `csv-parse`, `yauzl`.
- Express, Drizzle y Zod NO se envuelven: son el adaptador mismo y quedan encerrados en
  `plataforma/http` + `rutas.js`, `plataforma/db` + `repositorio.js`, y `esquemas.js` + `config/`.

### 4.2 Reglas de capas (se verifican con `no-restricted-imports` en `eslint.config.js`)

1. `dominio.js` y `src/nucleo/` no importan librerías, `node:*`, `#plataforma`, `#dependencias` ni otros módulos.
2. `casos-de-uso.js` no importa librerías ni `#plataforma`; recibe todo por parámetros (puertos `@typedef`).
3. Los tipos inferidos (`z.infer`, `$inferSelect`) no salen de su adaptador. Mapeadores explícitos:
   `aComando(dto)`, `aSalida(entidad)`, `aDominio(fila)`, `aFila(entidad)`.
4. Ningún módulo importa a otro módulo; la composición se hace en `main.js`.
5. **Sin enums**: lo que el negocio cambia es tabla catálogo (como `niveles_acceso`); lo fijo es unión de
   literales en un `@typedef` del módulo dueño. Acciones de auditoría como texto `recurso.accion`.
6. Dinero en centavos y cantidades en milésimas, con tipos marcados (`Centavos`) y fábricas.
7. Errores de dominio: `ErrorDominio(codigo, mensaje, tipo)`; el adaptador HTTP lo traduce
   (`invalido`→400, `no-autorizado`→401, `prohibido`→403, `no-encontrado`→404, `conflicto`→409).

### 4.3 Rutas: siempre con `ruta()`

```js
ruta({
  metodo: 'PUT', path: '/api/proveedores/:id',
  acceso: { roles: ['ADMIN', 'SUPERVISOR', 'USUARIO'] }, // o 'publico' | 'autenticado'
  entrada: { params: IdParams, body: ProveedorEntrada },  // esquemas Zod: z.object descarta claves desconocidas (contrato heredado)
  salida: ProveedorSalida,                                // schema Zod, o null si responde 204
  handler: async (datos, ctx) => ...,
});
```

- El servidor **no arranca** si falta `acceso`, `entrada` o `salida`.
- Prohibido `app.get/post/...` o `router.get/post/...` fuera de `plataforma/http/ruta.js`.
- `ruta()` aplica en orden: política → regla LECTOR (solo GET/HEAD/OPTIONS salvo `permiteLector: true`)
  → CSRF en escrituras (salvo `csrf: false`) → validación Zod → handler → filtrado con esquema de salida.

## 5. Seguridad y auditoría (no negociable)

- Tokens opacos de 256 bits; en BD solo su SHA-256. Access 10 min (Bearer), refresh 12 h (cookie
  `refresh_token`, HttpOnly, SameSite=Strict, path `/api/auth`) **rotado en cada renovación**;
  reutilizar un refresh rotado revoca la sesión.
- Sesiones en `sesiones.db` aparte. Cambiar nivel, bloquear o cambiar contraseña revoca las sesiones del usuario.
- bcrypt costo 12 para hashes nuevos; verificar los hashes heredados `$2a$10$` y rehashear tras login correcto.
  Solo `hash`/`compare` asíncronos. Rechazar contraseñas > 72 bytes UTF-8. Usuario inexistente: comparar
  contra hash ficticio. Mínimo de longitud configurable (default 8 = comportamiento actual).
- Intentos de login persistentes en SQLite, por usuario (retardo progresivo hasta 30 s) y por IP (bloqueo temporal).
- CSRF doble envío firmado: `GET /api/auth/csrf` devuelve `{token}` y cookie firmada; header `X-XSRF-TOKEN`.
  Exentas: login, cambiar-contrasena-usuario, csrf, instalacion.
- CORS con `CORS_ORIGENES` exactos por entorno (dev: `http://localhost:5173`, `http://127.0.0.1:5173`),
  `credentials: true`, nunca `'*'`; escrituras con `Origin` ajeno → 403.
- `trust proxy` desactivado salvo lista explícita. Helmet con CSP. `x-powered-by` off.
- Body JSON máx 1 MB, multipart 10 MB. Errores 500 sin traza, con `requestId`.
- **Auditoría**: tabla `auditoria` en el MISMO archivo `inventario.db`, escrita **en la misma transacción**
  que el cambio (si falla, rollback). Solo inserción (triggers `RAISE(ABORT)` en UPDATE/DELETE).
  Cadena de hashes: `hash = sha256(json_canonico(evento sin hash) + hashPrevio)`.
  Campos: `seq, id, fecha, actor{usuarioId,username,nivel,sesionId}, origen{ip,requestId,ruta},
  accion, entidad{tipo,id}, cambios[{op,path,antes,despues}], motivo, resultado, hashPrevio, hash`.
  Redactar `passwordHash`, tokens y secretos.
- **Log de accesos** (depuración): conservar el formato actual — JSONL diario `log_dd_MM_yyyy.jsonl`
  y `log_get_dd_MM_yyyy.jsonl` con campos `fecha,usuario,rol,ip,metodo,ruta,recurso,accion,resultado,
  duracionMs,detalle`, más `requestId`. Nunca contraseñas ni secretos.
- better-sqlite3 es síncrono: el trabajo asíncrono (bcrypt) va ANTES de `db.transaction(tx => ...)`,
  y la función de la transacción es síncrona.

## 6. Datos del contrato actual que hay que respetar

- Tablas con columnas snake_case, definidas en `api/drizzle/`. `usuarios(id, username, password_hash, nombre, nivel_acceso,
  activo, fecha_creacion, ultimo_acceso, fecha_bloqueo, motivo_bloqueo)`;
  `niveles_acceso(id, codigo, nombre, usuario_raiz_id)`; `proveedores(id, nombre, telefono, correo, direccion)`.
- Niveles: ROOT, ADMIN, SUPERVISOR, USUARIO, LECTOR. Root se identifica por `niveles_acceso.usuario_raiz_id`
  de la fila ROOT, no por nombre. Root no inicia sesión. Admin solo crea/gestiona SUPERVISOR, USUARIO, LECTOR.
- Paginación: `{contenido, pagina, tamano, total, totalPaginas}`; `pagina` default 0; `tamano` default 50,
  máx 100 (auditoría default 30). Query: `pagina, tamano, q, orden, dir` + filtros por campo con lista blanca;
  filtro desconocido → 400 `"Campo de filtro desconocido: <campo>"`; orden no permitido →
  `"Campo de orden no permitido: <campo>"`; LIKE con escape de `%` y `_`, insensible a mayúsculas.
- Respuesta de usuario: `{id, username, nombre, nivel, activo, fechaCreacion, ultimoAcceso, fechaBloqueo, motivoBloqueo}`.
- Login: `{accessToken, usuario}`. Instalación: `{usuario, secretoRecuperacion, adminPasswordTemporal}`.
- Mensajes: copiar textualmente los vigentes (p. ej. "Credenciales inválidas",
  "Demasiados intentos fallidos. Espere unos minutos", "No es posible cambiar la contraseña de root").
- El frontend envía en PUT el objeto completo (puede incluir `id`): los esquemas de entrada deben aceptar
  `id` opcional e ignorarlo.

## 7. Prohibido

npm (salvo el bootstrap de pnpm) · enums · `^`/`~` en versiones · dependencias nuevas sin preguntar ·
`router.*`/`app.*` directo · `origin: '*'` · `bcrypt.*Sync` · `drizzle-kit push` · `pnpm audit --fix`
automático · borrar físicamente documentos de negocio · escribir en `auditoria` fuera de la transacción
del cambio · modificar el contrato HTTP existente sin pedirlo · ejecutar cualquier cosa sin "puedes ejecutar".
