---
name: modulo-api-drizzle
description: "Trigger: nuevo módulo, Drizzle, migración, puerto, casos de uso, repositorio. Crea un módulo de la API de Inventario con capas hexagonales y cableado."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando la tarea sea crear un módulo de `api/src/modulos/<modulo>/`, portar funcionalidad a la arquitectura hexagonal, añadir una tabla o migración Drizzle, conectar puertos entre módulos o cablear algo en `api/src/main.js`. Si la tarea es solo un listado o un contrato `/paginado`, usar `contrato-api-y-paginacion`.

## Hard Rules

- `../../../../docs/api-inventario/reglas.md` manda sobre esta skill (secciones 3, 3.1, 4, 4.1, 4.2, 4.3, 4.4, 5 y 7).
- Modo SOLO ESCRIBIR CÓDIGO: no ejecutar `pnpm`, `node`, `docker`, pruebas, migraciones ni linters sin que el usuario escriba «puedes ejecutar».
- Los cinco archivos del módulo: `dominio.js`, `casos-de-uso.js`, `repositorio.js`, `esquemas.js`, `rutas.js` en `api/src/modulos/<modulo>/`.
- `dominio.js` y `src/nucleo/` no importan librerías, `node:*`, `#plataforma`, `#dependencias`, `#config` ni otros módulos.
- `casos-de-uso.js` no importa librerías ni `#plataforma`/`#config`: recibe todo por puertos inyectados.
- Ningún módulo importa a otro módulo; la composición vive en `api/src/main.js`.
- Los tipos inferidos (`z.infer`, `$inferSelect`) no salen de su adaptador: mapeadores explícitos `aComando`, `aSalida`, `aDominio`, `aFila`.
- Solo `src/dependencias/` importa `bcrypt`, `pino`, `decimal.js`, `pdfkit`, `csv-parse`, `yauzl`. Express, Drizzle y Zod no se envuelven.
- Sin enums: lo que el negocio cambia es tabla catálogo; lo fijo es unión de literales en un `@typedef`. Acciones de auditoría como texto `recurso.accion` en minúsculas.
- Dinero en centavos enteros, cantidades siempre en milésimas, con `Centavos`/`Milesimas` y el puerto `Decimal`.
- Migraciones versionadas en `api/drizzle/principal/NNNN_nombre.sql` con el siguiente número libre y finales de línea LF. **Nunca `drizzle-kit push`** (`pnpm migraciones:generar`, solo con permiso). **Jamás editar una migración ya aplicada**: el migrador aborta si cambia su SHA-256.
- Transacción síncrona (`transaccion(fn)`): el trabajo asíncrono (bcrypt, archivos) va ANTES. Auditoría y `notificador.publicar('<recurso>')` van dentro de la misma transacción; nunca se pasa `cambios` a un módulo.
- Toda ruta se registra con `ruta()` declarando `acceso`, `entrada` y `salida`; prohibido `app.*`/`router.*`.
- Sin dependencias nuevas sin preguntar; versiones exactas sin `^`/`~`; `restart: "no"` en todo compose y ningún arranque automático; `// @ts-check` en la primera línea de cada `.js`.

## Decision Gates

| Necesidad | Dónde va |
|---|---|
| Regla o validación pura del negocio | `dominio.js` (errores con `ErrorDominio`) |
| Orquestación, puertos, transacción | `casos-de-uso.js` |
| SQL/Drizzle y mapeo fila ↔ dominio | `repositorio.js` |
| Zod DTO ↔ dominio | `esquemas.js` |
| Registro de rutas | `rutas.js` |
| Librería de terceros nueva | `src/dependencias/` (contrato + una implementación por archivo) |
| Tabla o catálogo Drizzle | `src/plataforma/db/esquema/<area>.js` y re-export en `esquema/index.js` |
| Datos o acciones de otro módulo | Puerto declarado en `casos-de-uso.js` y conectado en `main.js` |
| Cambio de esquema | Migración nueva `NNNN_*.sql`; nunca editar la aplicada |
| Escritura de tablas replicadas a la nube | `captura.registrar(cambioUpsert/cambioBorrar)` de `#plataforma/db/transaccion.js` |

## Execution Steps

1. Leer `reglas.md`, el módulo de referencia completo `api/src/modulos/proveedores/` y `api/src/main.js`.
2. `dominio.js`: `@typedef` de la entidad y datos, fábricas y validaciones puras; errores con `invalido(...)` de `#nucleo/errores.js`.
3. `casos-de-uso.js`: `crearCasosX({ repo, transaccion, auditor, notificador, ...puertos })`; cada escritura abre `transaccion`, audita con `auditor.registrar(ctx, { accion, entidad, antes, despues, motivo })` y publica el recurso.
4. `esquemas.js`: entradas con `z.object` (nunca `z.strictObject`), `id: z.unknown().optional()` en POST/PUT, salidas explícitas y mapeadores.
5. `repositorio.js`: Drizzle sobre `#plataforma/db/esquema/index.js`; listado con `paginar(c, LISTADO, { contar, listar, base? })`; `captura` si el módulo alimenta la sincronización.
6. `rutas.js`: solo `ruta()`; `estado: 201` en POST que crean, `salida: null` para 204, `salida: 'crudo'` para PDF/CSV/archivos.
7. Si cambia el esquema: declarar la tabla en `esquema/<area>.js`, generar la migración con permiso y revisar LF e índices de los filtros del listado.
8. Cablear en `api/src/main.js`: `crearRepositorioX(...)` → `crearCasosX({ ..., transaccion, auditor, notificador })` → `registrarRutasX(rutas.ruta, casosX)`. `transaccion` y `notificador` salen de `crearTransaccion({ sqlite, publicar: cambios.publicar })`.
9. Verificar con permiso: `pnpm test`, `pnpm typecheck`, `pnpm lint` (el lint aplica `no-restricted-imports` y hace cumplir las capas).

## Output Contract

Responder en español, corto:
- Lista de archivos creados y cableado en `main.js`.
- Comprobación de reglas de capas (resultado de `pnpm lint` o «sin ejecutar»).
- Migración generada (nombre) y número siguiente usado.
- Qué se verificó y qué quedó pendiente.

## References

Rutas relativas a la raíz de `api-inventario`; `references/` es de esta skill.

- `references/checklist-modulo.md` — responsabilidades por archivo, reglas de capas y migraciones.
- `../../../../docs/api-inventario/reglas.md` — normas (3, 4 y 4.1–4.4, 5, 7).
- `api/src/modulos/proveedores/` — módulo de referencia completo.
- `api/src/main.js`, `api/eslint.config.js`, `api/src/plataforma/db/esquema/`, `api/drizzle/principal/`.
