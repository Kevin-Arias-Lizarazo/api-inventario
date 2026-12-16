# HANDOFF de la API de Inventario

Mapa corto para retomar trabajo en `api-inventario`. Las rutas de código son relativas a `api-inventario/api/`; las de documentación, al paraguas. Fuentes: [`../README.md`](../README.md), [`../AGENTS.md`](../AGENTS.md) y [`../../docs/api-inventario/reglas.md`](../../docs/api-inventario/reglas.md), que es el documento normativo y manda sobre este resumen. El índice documental está en [`../../docs/api-inventario/README.md`](../../docs/api-inventario/README.md).

La composición de todo el servidor vive en [`src/main.js`](src/main.js): es el único lugar donde se cablean módulos entre sí. Antes de ejecutar cualquier comando, [`reglas.md`](../../docs/api-inventario/reglas.md) §0 exige el permiso «puedes ejecutar».

## Mapa de `src/`

- `src/config/`: variables de entorno validadas con Zod; una variable inválida detiene el arranque.
- `src/nucleo/`: errores de dominio, tipos marcados (`Centavos`, `Milesimas`), dinero, paginación y diff; sin dependencias.
- `src/dependencias/`: contratos propios y adaptadores (bcrypt, pino, Decimal, PDF, CSV, ZIP, reloj, cripto) y el contrato `ClienteNube` con su transporte `cliente-nube-fetch.js`.
- `src/plataforma/http/`: Express, `ruta()`, errores, cabeceras, CORS y SPA opcional (`spa.js`).
- `src/plataforma/seguridad/`: sesiones, CSRF, políticas, intentos de login y límites.
- `src/plataforma/auditoria/`: `bitacora.js` (cadena de auditoría) y `log-accesos.js` (JSONL diario).
- `src/plataforma/db/`: conexión, esquema Drizzle, migrador, listados (`consultaDesdeParams`/`paginar`), integridad, respaldo (C03) y `transaccion.js`.
- `src/plataforma/archivos/`: subidas con magic bytes y URLs firmadas.
- `src/plataforma/cambios/`: SSE (C16).
- `src/plataforma/diagnostico-arranque.js`: explica en una línea por qué no arrancó el servidor.

## Módulos (`src/modulos/<modulo>/`)

Cada módulo trae `dominio.js`, `casos-de-uso.js`, `repositorio.js`, `esquemas.js` y `rutas.js`; ninguno importa a otro (`reglas.md` §4.2). `proveedores` es el módulo de referencia.

- `asignaciones`: asignaciones de herramientas, materiales y consumibles a empleados o proyectos, y escaneos (`/api/escaneos*`).
- `auditoria`: `GET /api/auditoria` (ADMIN), fechas y verificación de la cadena.
- `auth`: login, renovación, CSRF, logout, `me` y cambios de contraseña.
- `busqueda`: búsqueda global `GET /api/buscar?q=...`.
- `catalogos-prestaciones`: tipos de contrato, prestaciones, matriz, parámetros legales y simulador de costo.
- `compras`: compras como factura del proveedor (C6), pagos, saldos y anulaciones.
- `contratos`: contratos, snapshot de prestaciones, prestaciones extra y recálculo.
- `dashboard`: `GET /api/dashboard?desde&hasta`.
- `detalle-proyecto`: `GET /api/proyectos/:id/detalle` con totales (`totalizar`).
- `devoluciones`: devoluciones y sus líneas.
- `empleados`: empleados y `GET /api/empleados/:id/equipamiento`.
- `entregas`: entregas de EPP y de ropa.
- `gastos-proyecto`: gastos extra por proyecto y categorías de gasto.
- `historial`: historial de asignaciones (`/api/historial-asignaciones`).
- `importacion`: importación CSV por recurso (`POST /api/importar/:recurso`).
- `instalacion`: `GET /api/instalacion/estado` y `POST /api/instalacion/completar` con token de un solo uso (C3).
- `inventario`: herramientas, materiales, consumibles, EPP, movimientos, ajustes, alertas y costos; único escritor del stock.
- `minutas`: minutas, lotes y `GET /api/minutas/resumen-inasistencias`.
- `ordenes-compra`: órdenes de compra con líneas; no mueven stock.
- `proveedores`: proveedores; módulo de referencia completo.
- `proyectos`: proyectos.
- `reportes`: los cuatro reportes PDF (`GET /api/reportes/<nombre>`), con salida cruda.
- `respaldo`: `GET /api/backup` y `POST /api/backup/exportar-uploads`; no hay restauración por HTTP.
- `sincronizacion-nube`: emisor hacia la nube (ver abajo).
- `sistema`: estado del sistema (`/api/sistema/estado`).
- `usuarios`: alta y gestión de usuarios; se bloquean (`activo=false`), nunca se borran.

## Repositorios que escriben (14)

Reciben `{ captura }` en su constructor (por defecto `SIN_CAPTURA`) y reportan cada escritura al buffer de `plataforma/db/transaccion.js`, que la vuelca al commit externo:

`asignaciones`, `catalogos-prestaciones`, `compras`, `contratos`, `devoluciones`, `empleados`, `entregas`, `gastos-proyecto`, `inventario`, `minutas`, `ordenes-compra`, `proveedores`, `proyectos`, `usuarios`.

`auth`, `instalacion` e `importacion` escriben a través de esos repositorios. Quedan fuera de la captura `auditoria` (es un log), `usuarios.ultimo_acceso` (N13) y las restauraciones (N4); `password_hash` se elimina de la fila antes de guardar.

## Dónde vive cada pieza clave

- **Escritor de auditoría:** `src/plataforma/auditoria/bitacora.js` (`crearBitacora`), invocado dentro de la transacción del cambio; la tabla `auditoria` vive en `inventario.db`, con triggers de solo inserción.
- **Núcleo de cadena compartido:** `src/modulos/sincronizacion-nube/nucleo/` — `cadena.js` (`sha256(canonico + hashPrevio)`), `jcs.js` (RFC 8785 estricto), `canonico-legado.js` (copia literal del `jsonCanonico` de la auditoría; no se edita) y `errores.js`. `bitacora.js` ya usa este núcleo en modo `'auditoria-legado'` (commit `9a19a61`).

## Sincronización con la nube (rama `feat/sincronizacion-nube-v1`, PR #2 abierto)

Especificación en [`../../docs/api-inventario/sincronizacion-nube.md`](../../docs/api-inventario/sincronizacion-nube.md) y bitácora en [`../../odd/tasks/api-sincronizacion-nube.md`](../../odd/tasks/api-sincronizacion-nube.md).

- `cola.js`: SQLite propio (`NUBE_COLA_FILE`, migraciones en `drizzle/nube-cola/`) con `seq` contiguo, cadena y `cambios[]`; `estado.js`: estado del emisor en `drizzle/nube-estado/`.
- `puerto-captura.js`: adaptador del puerto `captura` hacia la cola; `lote.js`: sobre `{schemaVersion, eventos}` de hasta 500 eventos o 5 MB, sin filas ROOT; `encadenador.js`: encadena con el núcleo.
- `emisor.js` y `proceso.js`: envío por `ClienteNube` con la tabla de respuestas y temporizador de 5 s en proceso, solo con `NUBE_SYNC_HABILITADA=true` (por defecto `false`).
- `notificacion.js`: aviso N5 de divergencia; `custodia.js`: credencial e identificador de máquina en archivos 0600 fuera de `inventario.db`.
- `rutas.js`: `POST /api/activacion/instalacion` (ADMIN), `GET /api/sincronizacion/pendientes` (ADMIN y SUPERVISOR) y acciones solo de ADMIN; `casos-configuracion.js` y `archivo-configuracion.js`: `GET|PUT /api/sincronizacion/configuracion` con `DATA_DIR/nube-url`; `carga-inicial.js`: carga desde `seq` 1 tras activar.

Pruebas del módulo: `test/cola-sync/`, `test/emisor-sync/`, `test/cliente-nube/`, `test/captura-repositorios/`, `test/sincronizacion-rutas/` y `test/transaccion-captura/`. Comandos y orden de suites en [`../../docs/api-inventario/GUIA-PRUEBAS.md`](../../docs/api-inventario/GUIA-PRUEBAS.md).
