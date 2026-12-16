---
name: contrato-api-y-paginacion
description: "Trigger: nuevo listado, /paginado, filtros, orden, contrato de endpoint. Define el contrato de listados paginados de la API de Inventario y su prueba."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando la tarea sea añadir o revisar un listado o endpoint de la API de Inventario: variante `/paginado`, `q`, `orden`, `dir`, filtros por campo, esquemas Zod de entrada/salida, errores 400 y la prueba de contrato asociada. Si hay que crear el módulo completo, cargar también `modulo-api-drizzle`.

## Hard Rules

- `../../../../docs/api-inventario/reglas.md` manda sobre esta skill (secciones 0, 4.3, 4.4 y 6).
- Modo SOLO ESCRIBIR CÓDIGO: no ejecutar `pnpm`, `node`, `docker`, pruebas ni linters sin que el usuario escriba «puedes ejecutar». Comandos documentados no conceden permiso.
- No modificar el contrato HTTP existente salvo pedido expreso: la funcionalidad nueva va en endpoints nuevos. Un cambio de contrato compartido con el cliente se pregunta antes y se registra en los dos repositorios (`../../../../docs/contratos/`).
- Envelope obligatorio: `{contenido, pagina, tamano, total, totalPaginas}`. `pagina` por defecto 0 (negativa cae a 0); `tamano` por defecto 50, tope 100; `totalPaginas = ceil(total / tamano)`.
- Filtros, búsqueda y orden se resuelven en SQL con lista blanca, nunca en memoria. `q` usa LIKE con escape de `%` y `_`, insensible a mayúsculas (`contiene()` de `api/src/plataforma/db/listados.js`).
- Mensajes textuales exactos: filtro desconocido → 400 `Campo de filtro desconocido: <campo>`; orden no permitido → 400 `Campo de orden no permitido: <campo>`; `dir` inválida → 400 `Dirección de orden no válida: <dir>`; valor no numérico → `Valor no numérico en <clave>: <valor>`; booleano inválido → `Valor booleano inválido en <clave>: <valor>`; fecha inválida → `Formato de fecha inválido en <clave>: <valor>` o `La fecha desde no puede ser posterior a la fecha hasta`.
- Toda ruta se registra con `ruta()` (`api/src/plataforma/http/ruta.js`) declarando `acceso`, `entrada` y `salida`; prohibido `app.*`/`router.*` fuera de ese archivo.
- Dinero en centavos enteros y cantidades en milésimas; identificadores en español, comentarios en inglés; `// @ts-check` en la primera línea de cada `.js`.

## Decision Gates

| Situación | Decisión |
|---|---|
| Recurso nuevo | `GET /api/<recurso>/paginado` con `entrada: { query: ConsultaQuery }` y `salida: PaginaSalida(RecursoSalida)`. |
| Recurso sin variante `/paginado` | Justificarlo por escrito: `/api/usuarios` responde un arreglo (catálogo acotado) y `/api/auditoria` pagina en su propia ruta con la misma forma (default 30, tope 100). |
| Endpoint heredado sin paginar | No tocarlo; crear el endpoint nuevo. |
| Parámetro de filtro u orden fuera de la lista blanca | 400 con el mensaje exacto; nunca ignorarlo en silencio. |
| Historial con rango de fechas | `movimientos: true` en `LISTADO`: orden por defecto `fecha desc, id desc` y validación de `fechaDesde`/`fechaHasta`. |
| Campo anidado (`proveedor.nombre`) | `leftJoin` en el repositorio y `predicado` en `LISTADO.campos`. |
| Listado anulable (C4) | `base` en `paginar` excluye anulados; el total también los excluye. |
| Cambio de contrato que cruza a otro repositorio | Frenar, preguntar una sola vez y registrar en los dos repositorios. |

## Execution Steps

1. Leer `reglas.md` y el `repositorio.js` del módulo (config `LISTADO` existente o ausente).
2. Fijar el contrato: método, ruta, `acceso`, `entrada` (`params`/`query`/`body`), `salida` Zod, códigos de error y forma del elemento.
3. En `esquemas.js`: `RecursoSalida` y `RecursoPagina = PaginaSalida(RecursoSalida)`.
4. En `rutas.js`: registrar con `ruta()`; `GET` no audita; el handler recibe la consulta ya validada y llama `casos.paginar(consultaDesdeParams(query))`.
5. En `repositorio.js`: `paginar(c, LISTADO, { contar, listar, base? })` de `#plataforma/db/listados.js`; declarar `campos`, `buscables`, `ordenables`, `ordenPorDefecto`, `id` y `movimientos`/`fechaMovimiento` si aplica.
6. Si el filtro lo exige, añadir índice en una migración nueva (ver `modulo-api-drizzle`).
7. Prueba de contrato: registrar la ruta en `INVENTARIO` de `api/test/paginado-cobertura/paginado-cobertura.test.js` cuando sea un `GET .../paginado` del API; si la prueba es propia, usar el mundo en memoria de `api/test/paginado-cobertura/apoyo.js` y afirmar: 200, claves del envelope, `pagina` 0, `tamano` 50, tope 100, `pagina` negativa, página fuera de rango con `contenido` vacío y `total` estable, y 400 con mensaje exacto para filtro y orden desconocidos.
8. Actualizar la documentación afectada y reportar (ver Output Contract).

## Output Contract

Responder en español, corto:
- Lista de verificación del endpoint: ruta, `acceso`, esquemas, `LISTADO`, prueba de contrato.
- Errores 400 con su mensaje textual.
- Archivos creados/cambiados, qué se verificó y qué quedó sin verificar (si no hubo «puedes ejecutar», decirlo).

## References

Rutas relativas a la raíz de `api-inventario`; `references/` es de esta skill.

- `references/checklist-listado.md` — envelope, mensajes, forma de `ConfigListado` y puntos de prueba.
- `../../../../docs/api-inventario/reglas.md` — normas (4.3 rutas, 4.4 listados, 6 paginación y contratos).
- `api/src/plataforma/db/listados.js`, `api/src/plataforma/http/ruta.js`, `api/src/nucleo/paginacion.js` — implementación de referencia.
- `api/test/paginado-cobertura/apoyo.js` y `api/test/paginado-cobertura/paginado-cobertura.test.js` — mundo en memoria y prueba de contrato vigente.
