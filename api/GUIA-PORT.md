# Guía para portar un módulo Java a `api/`

> **Registro histórico de implementación.** El contrato vigente es [`../CLAUDE.md`](../CLAUDE.md); los comandos actuales están en [`../README.md`](../README.md) y [`GUIA-PRUEBAS.md`](GUIA-PRUEBAS.md). La tabla de estado y las notas técnicas se conservan como contexto.

Lee antes `CLAUDE.md` (raíz) y `docs/diseno-port.md`. Esta guía resume **cómo** está armada la base
para que cada módulo nuevo se escriba igual. Módulo de referencia completo: `src/modulos/proveedores/`.

## Estado

| Grupo | Estado |
| --- | --- |
| Plataforma (http, seguridad, auditoría, db, archivos, SSE) | Hecho |
| auth, usuarios, instalacion, auditoria (consulta), proveedores, archivos, cambios | Hecho |
| proyectos, empleados (+equipamiento) | Hecho (sin ejecutar; contratos, minutas, entregas y asignaciones llegan por puertos de sus repositorios) |
| inventario (herramientas, materiales, consumibles, epp, movimientos-*, ajustes, alertas) | Hecho (sin ejecutar; módulo `inventario`; entregas-epp por puerto del repositorio de `entregas`; `casos.stock` expone registrar/actualizar/anular movimientos y `anularConEtiquetaEnTx` devuelve cuántos anuló; el costo promedio ponderado se recalcula desde el saldo inicial y los movimientos vigentes (C07)) |
| asignaciones (herramientas, materiales, consumibles), escaneos (simple, lote, express), devoluciones | Hecho (sin ejecutar; módulos `asignaciones` y `devoluciones`; sus repositorios alimentan los puertos de inventario y empleados; la compra de una devolución viene del repositorio de `compras`; `POST/GET /api/compras/{id}/devoluciones` los registra `devoluciones`) |
| compras, facturas, pagos-factura, ordenes-compra | Hecho (sin ejecutar; módulo `compras` = compras + facturas + pagos porque se vinculan en la misma transacción; módulo `ordenes-compra`; stock vía `casos.stock`, último costo vía `casos.costos.actualizarUltimoCostoEnTx` de inventario; sus repositorios alimentan los puertos de proveedores y devoluciones) |
| personal (contratos, prestaciones, tipos-contrato, matriz, parametros-legales, minutas, entregas-epp/ropa, simulador) | Hecho (sin ejecutar; módulos `catalogos-prestaciones` (catálogos + semillas en `0006_personal.sql`), `contratos` (contratos + snapshot + extras + calculadora + simulador), `minutas`, `entregas` (EPP + ropa). Contratos, extras, minutas y entregas se anulan (C4); la entrega de EPP mueve stock con un EGRESO etiquetado `Entrega EPP #id` vía `casos.stock`. Calculadora con `Decimal.escalarMitadArriba`/`dividirMitadArriba` (HALF_UP); casos JUnit portados en `test/personal.test.js`) |
| administracion (backup, importar, reportes PDF, buscar, dashboard) | Hecho (sin ejecutar; módulos `respaldo` (copia en caliente con la API backup de SQLite, ZIP de uploads con `EscritorZip` persistido en `APP_UPLOADS_BACKUPS_DIR`, restauración **manual sin endpoint HTTP**: el operador deja `restaurar-pendiente.db` con el servicio detenido y al arrancar, en `main.js` antes de abrir la BD, se inspecciona con la misma C03 del asistente de instalación (`inspeccionar`/`validarInspeccion`: firma, `integrity_check`, tablas, lista blanca de `sqlite_master`, triggers de `auditoria`, cadena de auditoría, ROOT y `esquema_version` contra las migraciones; sin esquema vivo cuando la BD actual está corrupta); un staging inválido se renombra a `restaurar-pendiente.rechazado-<marca>.db` (nunca se borra) y se registra `backup.restauracion_rechazada`; si es válido se aplica con evento `backup.restaurar` (último `seq`/`hash` de la cadena reemplazada, C04a) y, si la BD actual está corrupta, ésta se aparta como `<base>.corrupta-<marca>.db`; vuelta a la BD anterior si la restaurada no migra (`backup.restauracion_fallida`, solo si la anterior era legible; si estaba corrupta el arranque se detiene sin borrar nada) y revocación de sesiones; copia `antes-de-migrar-*` antes de migraciones pendientes (C30, `plataforma/db/arranque.js`)), `importacion` (CSV con `LectorCsv.leerConLineas`, filas vía los casos `crear` de proveedores/inventario en una transacción externa, evento `importar.<recurso>` con SHA-256), `reportes` (PDF con `GeneradorPdf` extendido: A4 horizontal, tabla con bordes), `busqueda` y `dashboard` (lecturas propias en sus repositorios; alertas por puerto de `inventario`)) |

Actualiza esta tabla al terminar un grupo.

## Archivos de un módulo `src/modulos/<modulo>/`

| Archivo | Puede importar | Contenido |
| --- | --- | --- |
| `dominio.js` | solo `../../nucleo/*` | `@typedef` de entidades, fábricas que validan reglas y lanzan `ErrorDominio` con el **mensaje exacto del Java** |
| `casos-de-uso.js` | `./dominio.js`, `../../nucleo/*` | `crearCasos<Modulo>(puertos)`; puertos como `@typedef`. Nada de Drizzle, Zod, Express ni `#plataforma` |
| `repositorio.js` | `drizzle-orm`, `#plataforma/db/*` | `aDominio(fila)`, `aFila(entidad)`, consultas; listados con `paginar()` de `#plataforma/db/listados.js` |
| `esquemas.js` | `zod`, `#plataforma/http/ruta.js` | Zod de entrada (`z.object`, que descarta campos desconocidos como Jackson; nunca `z.strictObject`; `id: z.unknown().optional()` en PUT/POST) y de salida; `aComando(dto)` |
| `rutas.js` | `./esquemas.js`, `#plataforma/http/ruta.js`, `#nucleo/*` | `registrarRutas<Modulo>(ruta, casos)` usando **solo** `ruta({...})` |

Un módulo **nunca** importa otro módulo. Si necesita datos o acciones de otro (p. ej. asignaciones
mueve stock de inventario), declara un puerto en su `casos-de-uso.js` y `main.js` lo conecta.

## Reglas que ya resuelve la plataforma

- `ruta({ metodo, path, acceso, entrada, salida, handler, estado?, permiteLector?, csrf?, multipart?, precondicion? })`
  - `precondicion(req)`: chequeo barato que corre tras la política y **antes** de leer el cuerpo; puede
    leer cabeceras, nunca el cuerpo. Si lanza, se responde sin procesar el multipart (p. ej. instalación
    ya completada o `X-Install-Token` incorrecto).
  - `acceso`: `'publico' | 'autenticado' | { roles: [...] }`. Java: casi todo es `'autenticado'`;
    ADMIN para `/api/usuarios`, `/api/importar`, `/api/auditoria`, y POST/PUT/DELETE de
    `tipos-contrato`, `prestaciones`, `parametros-legales`, `matriz-prestaciones`; ADMIN o ROOT para
    `/api/backup` y `/api/sistema/estado`.
  - LECTOR solo GET salvo `permiteLector: true` (Java: logout, cambiar-contrasena, me, `/api/simulador-costo/calcular`).
  - `salida`: Zod (filtra campos), `null` → 204, `'crudo'` → el handler escribe en `ctx.res` (PDF, CSV, archivos).
  - `estado: 201` en los POST que en Java devuelven `HttpStatus.CREATED`.
  - El orden de registro no importa: las rutas estáticas (`/paginado`) se montan antes que `/:id`.
- Errores: `invalido(msg)`→400, `noEncontrado`→404, `conflicto`→409, `prohibido`→403 (`src/nucleo/errores.js`).
  Java: `DatosInvalidosExcepcion`→400, `NoEncontradoExcepcion`→404, `ConflictoExcepcion`→409.
- Paginado: `consultaDesdeParams(query)` + `paginar(c, CONFIG, { contar, listar, base? })`.
  Traduce `CAMPOS`/`BUSCABLES`/`ORDENABLES` del `*PersistenciaJpa` Java a `ConfigListado`.
  Historiales/devoluciones: `movimientos: true` (orden `fecha desc, id desc` y validación de `fechaDesde/fechaHasta`).
  Campos anidados (`proveedor.nombre`) → `leftJoin` en el repositorio y la columna del join en la config.
- Transacción: puerto `transaccion(fn)` síncrono. `await` (bcrypt, archivos) va **antes**.
- Auditoría: dentro de la transacción, `auditor.registrar(ctx, { accion: 'recurso.accion', entidad: { tipo, id }, antes, despues, motivo })`.
  Acciones en minúsculas: `facturas.crear`, `facturas.editar`, `facturas.anular`, `movimientos-herramientas.crear`…
- SSE (C16): el caso de uso llama `notificador.publicar('<recurso>')` dentro de la transacción, con los
  mismos nombres de `CambiosNotificador.RECURSO_*` del Java. En `main.js` el `notificador` sale de
  `crearTransaccion({ sqlite, publicar: cambios.publicar })`: dentro de una transacción los avisos se
  agrupan por recurso; al commit externo se publica una sola vez por recurso; si hay rollback se
  descartan (cada fila de importación lleva su savepoint y anuncia solo si commitea). Cada stream queda
  ligado a su sesión: antes de cada evento y en cada latido (25 s) se comprueba `sesiones.vigentePorId`,
  y si la sesión se cerró, bloqueó o venció, el stream se termina (el `EventSource` reintenta y recibe 401).
- Archivos (C1): guardar `fotoUrl`/`firmaUrl` normalizadas con `firmador.normalizar(url)` y devolverlas
  con `firmador.firmar(url)` (puerto `FirmadorUrls` de `src/nucleo/puertos.js`; en `main.js` es `urls`).
- Anulación (C4): facturas, pagos, compras, devoluciones, órdenes de compra, ajustes, movimientos,
  asignaciones, entregas, contratos y minutas. `DELETE` → 204, marca `anulado_en/anulado_por/motivo_anulacion`,
  los listados y totales excluyen anulados, y si afecta stock genera **movimiento compensatorio**.
  Catálogos sin historia se siguen borrando físicamente (y se audita).
- Arranque y configuración: `HOST` vale `127.0.0.1` por defecto (los Docker fuerzan `HOST=0.0.0.0`
  dentro del contenedor y publican en `127.0.0.1:8080`). `SECRETO_FIRMA` vacío usa la clave persistida
  en `DATA_DIR/secreto-firma` (o en la ruta de `SECRETO_FIRMA_FILE`, relativa a `DATA_DIR`, nunca en
  `DATA_DIR/tmp`). Los temporales viven en `DATA_DIR/tmp` (0700, se vacía al arrancar). Los fallos de
  arranque y de `listen` se explican en una línea en español (`src/plataforma/diagnostico-arranque.js`).

## Base de datos

- Tablas Drizzle en `src/plataforma/db/esquema/<area>.js`, re-exportadas en `esquema/index.js`.
  Nombres de columna = los de Hibernate (snake_case de los campos de `Entidad*.java`; `@ManyToOne x` → `x_id`).
- Migraciones SQL a mano en `drizzle/principal/NNNN_nombre.sql` (siguiente número libre).
  - Tablas existentes de Hibernate: `CREATE TABLE IF NOT EXISTS` con **las columnas actuales exactas**.
  - Columnas nuevas (`anulado_en`, `anulado_por`, `motivo_anulacion`): `ALTER TABLE ... ADD COLUMN` en el mismo archivo, después del CREATE.
  - Índices para los filtros del paginado. La migración `0010_indices_nombre.sql` (C19) agrega los
    índices de expresión `lower(nombre)` (no únicos) que usan las comprobaciones de nombre único;
    sin ellos una importación CSV es O(n²).
  - Un archivo ya aplicado no se edita jamás (el migrador aborta si cambia su SHA-256).
- Dinero: hoy la BD guarda `Double`/`BigDecimal`. Mientras no exista la migración de datos 0003
  (centavos/milésimas), el repositorio lee el valor tal cual y la API lo serializa igual que el Java.
  Los cálculos de dinero se hacen con el puerto `Decimal` (`src/dependencias/contratos.js`), nunca con `+` de floats.
- Fechas: mismo formato que el Java en cada campo (`ahoraLocalIso()` para `ISO_LOCAL_DATE_TIME`, `hoyLocal()` para `LocalDate`).

## Cableado en `main.js`

1. `const repoX = crearRepositorioX(bases.bd, ...)`.
2. `const casosX = crearCasosX({ repo: repoX, transaccion, auditor, notificador, ... })`, donde
   `transaccion` y `notificador` salen de `crearTransaccion(...)` (C16); nunca se pasa `cambios` a un módulo.
3. `registrarRutasX(rutas.ruta, casosX)`.

## Al terminar un grupo

- Comparar cada endpoint con su controlador Java (ruta, método, código, campos, mensajes).
- Actualizar la tabla de estado de arriba.
- Ejecutar solo con la autorización del dueño y los comandos vigentes de [`../README.md`](../README.md) y [`GUIA-PRUEBAS.md`](GUIA-PRUEBAS.md); esta guía no habilita arranques automáticos.
