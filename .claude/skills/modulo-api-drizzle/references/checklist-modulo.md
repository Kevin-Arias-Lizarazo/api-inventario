# Checklist de módulo Drizzle

Fuentes: `docs/api-inventario/reglas.md` (3, 3.1, 4, 4.1, 4.2, 4.3, 4.4, 5, 7), `api-inventario/api/src/modulos/proveedores/`, `api-inventario/api/src/main.js`, `api-inventario/api/eslint.config.js`, `api-inventario/api/src/plataforma/db/migrador.js` y `transaccion.js`.

## Archivos del módulo

| Archivo | Responsabilidad | Prohibido |
| --- | --- | --- |
| `dominio.js` | `@typedef`, fábricas, validaciones puras, `ErrorDominio` | Librerías, `node:*`, `#plataforma`, `#dependencias`, `#config`, otros módulos |
| `casos-de-uso.js` | Orquesta; recibe `repo`, `transaccion`, `auditor`, `notificador` y puertos por parámetro; `ctx.auditoria` en escrituras | Librerías, `#plataforma`, `#config`, otros módulos |
| `repositorio.js` | Drizzle, `aDominio`/`aFila`, `paginar(c, LISTADO, …)`, `captura` | Librerías fuera de `#dependencias/*`; exponer `$inferSelect`/`z.infer` |
| `esquemas.js` | Zod de entrada/salida, `aComando`, `RecursoSalida`; `z.object` y nunca `z.strictObject` | `z.strictObject`; tipos inferidos fuera del archivo |
| `rutas.js` | Registro con `ruta()`: `acceso`, `entrada`, `salida` | `app.*`/`router.*`; lógica de negocio |

## Reglas de capas

- `api/eslint.config.js` aplica `no-restricted-imports` a `src/nucleo/**`, `src/modulos/*/dominio.js`, `casos-de-uso.js`, `repositorio.js`, `esquemas.js` y `rutas.js`. `pnpm lint` es la verificación.
- Express, Drizzle y Zod son el adaptador: viven en `plataforma/http` + `rutas.js`, `plataforma/db` + `repositorio.js`, `esquemas.js` + `config/`.
- Un módulo que necesita datos de otro declara un puerto en su `casos-de-uso.js`; `main.js` lo conecta.
- Errores de dominio: `ErrorDominio(codigo, mensaje, tipo)`; el adaptador HTTP traduce `invalido`→400, `no-autorizado`→401, `prohibido`→403, `no-encontrado`→404, `conflicto`→409.

## Migraciones

- Ruta: `api/drizzle/principal/NNNN_nombre.sql`, siguiente número libre (`0000`..`0010` ocupados en la rama actual).
- Generar con `pnpm migraciones:generar` (`drizzle-kit generate`) y solo con «puedes ejecutar». **Nunca `drizzle-kit push`.**
- Finales de línea LF obligatorios (`*.sql text eol=lf` en `.gitattributes`).
- El migrador guarda `version` y `sha256` en `esquema_version` y aborta si una migración aplicada cambió (`migrador.js`). Una migración publicada no se edita: se corrige con otra.
- La tabla va en `api/src/plataforma/db/esquema/<area>.js` y se re-exporta en `esquema/index.js`.
- Añadir índices para los filtros del paginado del listado (`contrato-api-y-paginacion`).

## Transacción, auditoría y SSE

- `transaccion(fn)` es síncrono (better-sqlite3): bcrypt, archivos y cualquier trabajo asíncrono van antes de abrir la transacción.
- Auditoría en la misma transacción: `auditor.registrar(ctx, { accion: 'recurso.accion', entidad: { tipo, id }, antes, despues, motivo })`.
- SSE (C16): `notificador.publicar('<recurso>')` dentro de la transacción; las notificaciones se publican una sola vez tras el commit.
- `main.js` crea `{ transaccion, notificador }` con `crearTransaccion({ sqlite, publicar: cambios.publicar })`; el módulo nunca recibe `cambios`.
- Anulación (C4): `DELETE` marca `anulado_en`/`anulado_por`/`motivo_anulacion` y responde 204; los listados excluyen anulados.

## Verificación

```bash
cd api
pnpm test
pnpm typecheck
pnpm lint
```

Solo con «puedes ejecutar». El detalle de suites y del compose está en la skill `entorno-pruebas-api`.
