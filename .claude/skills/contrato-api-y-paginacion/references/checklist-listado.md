# Checklist de listado y contrato paginado

Fuentes: `api-inventario/api/src/plataforma/db/listados.js`, `api-inventario/api/src/nucleo/paginacion.js`, `api-inventario/api/src/plataforma/http/ruta.js`, `api-inventario/api/test/paginado-cobertura/paginado-cobertura.test.js`, y `docs/api-inventario/reglas.md` (4.3, 4.4, 6).

## Envelope

- Claves exactas: `contenido`, `pagina`, `tamano`, `total`, `totalPaginas`. Nada más.
- `pagina`: entero ≥ 0; valor ausente, no numérico o negativo cae a 0 (`paginaSegura`).
- `tamano`: entero 1..100; ausente o no numérico usa 50 (auditoría: 30); mayor a 100 se limita a 100 (`tamanoSeguro`).
- `totalPaginas = Math.ceil(total / tamano)`.
- `contenido.length ≤ tamano`; página fuera de rango devuelve `contenido: []` con el mismo `total`.
- Esquema de salida: `PaginaSalida(RecursoSalida)` exportado desde `api/src/plataforma/http/ruta.js`.

## Consulta

- Reservadas: `pagina`, `tamano`, `q`, `orden`, `dir` (`RESERVADAS` en `nucleo/paginacion.js`). Todo lo demás entra en `filtros`.
- `consultaDesdeParams(query)` normaliza la query; `ConsultaQuery` es `z.record(z.string().max(64), z.string().max(500))`.

## Forma de `ConfigListado`

| Clave | Uso |
| --- | --- |
| `campos` | Lista blanca de filtros: `{ columna, tipo }` o `{ predicado, tipo? }`. |
| `buscables` | Columnas donde busca `q` (debe tener al menos una si el recurso acepta `q`). |
| `ordenables` | Lista blanca de `orden`; el default es `ordenPorDefecto ?? 'id'`. |
| `ordenPorDefecto` | Campo de orden cuando no se envía `orden`. |
| `id` | Columna de desempate del orden. |
| `movimientos`, `fechaMovimiento` | Historiales: default `fecha desc, id desc` y validación de rango. |

Tipos de filtro: `TEXTO_EXACTO`, `TEXTO_CONTIENE`, `ID`, `NUMERO`, `FECHA`, `BOOLEANO`, `NULO`.

## Mensajes exactos

| Validación | Mensaje (va en `{"mensaje": "..."}`, HTTP 400) |
| --- | --- |
| Clave fuera de `campos` | `Campo de filtro desconocido: <clave>` |
| `orden` fuera de `ordenables` | `Campo de orden no permitido: <campo>` |
| `dir` distinto de asc/desc | `Dirección de orden no válida: <dir>` |
| `ID`/`NUMERO` no entero | `Valor no numérico en <clave>: <valor>` |
| `BOOLEANO`/`NULO` no booleano | `Valor booleano inválido en <clave>: <valor>` |
| `q` sin `buscables` | `La búsqueda libre no está configurada para este recurso` |
| Fecha no `AAAA-MM-DD` real | `Formato de fecha inválido en <clave>: <valor>` |
| `fechaDesde` > `fechaHasta` | `La fecha desde no puede ser posterior a la fecha hasta` |

## Prueba de contrato

- `GET .../paginado` del API: añadir la ruta a la lista `INVENTARIO` de `api/test/paginado-cobertura/paginado-cobertura.test.js` con `ruta`, `origen` (`modulo/rutas.js:línea`) y `caso`. La prueba compara el inventario contra las rutas que la app registra de verdad.
- Aserciones mínimas: 200; claves del envelope; `pagina` 0; `tamano` 50; `?tamano=2`; `?tamano=9999` → 100; `?pagina=-5` → 0; `?pagina=999&tamano=2` → `contenido` vacío y `total` estable.
- Añadir un caso propio para: filtro desconocido → 400 `Campo de filtro desconocido: <campo>`; orden no permitido → 400 `Campo de orden no permitido: <campo>`; filtro válido con `q` y con acentos; documento anulado excluido del total si el listado lo excluye.
- El mundo de prueba (`api/test/paginado-cobertura/apoyo.js`) migra una base SQLite `:memory:` con `drizzle/principal`, siembra filas y registra los módulos sobre la app real. Preferirlo a un compose.
