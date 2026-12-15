// @ts-check
// Dependency interfaces. The rest of the app depends on these contracts, never on the libraries.

/**
 * @typedef {{
 *   hash: (texto: string) => Promise<string>,
 *   comparar: (texto: string, hash: string) => Promise<boolean>,
 *   necesitaRehash: (hash: string) => boolean,
 * }} Hasher
 */

/**
 * @typedef {{
 *   trace: (obj: object | string, msg?: string) => void,
 *   debug: (obj: object | string, msg?: string) => void,
 *   info: (obj: object | string, msg?: string) => void,
 *   warn: (obj: object | string, msg?: string) => void,
 *   error: (obj: object | string, msg?: string) => void,
 *   fatal: (obj: object | string, msg?: string) => void,
 *   hijo: (contexto: object) => Registro,
 *   nativo: unknown,
 * }} Registro
 */

/**
 * @typedef {{
 *   ahora: () => Date,
 *   ahoraIso: () => string,
 *   ahoraLocalIso: () => string,
 *   hoyLocal: () => string,
 * }} Reloj
 * ahoraIso: UTC instant "2026-10-31T15:02:11.384Z".
 * ahoraLocalIso: local date-time without zone (Java ISO_LOCAL_DATE_TIME in the container TZ).
 * hoyLocal: local date "YYYY-MM-DD".
 */

/**
 * @typedef {{
 *   token: (bytes?: number) => string,
 *   uuid: () => string,
 *   enteroHasta: (maxExclusivo: number) => number,
 * }} Aleatorio
 */

/**
 * @typedef {{
 *   sha256: (dato: string | Uint8Array) => string,
 *   hmac: (clave: string, dato: string) => string,
 *   igualesTiempoConstante: (a: string, b: string) => boolean,
 *   sha256Archivo: (ruta: string) => Promise<string>,
 * }} Resumen
 * sha256Archivo: streaming hex digest of a file (never loads it whole).
 */

/**
 * Exact decimal arithmetic (wrapper over decimal.js).
 * @typedef {{
 *   sumar: (a: string | number, b: string | number) => string,
 *   restar: (a: string | number, b: string | number) => string,
 *   multiplicar: (a: string | number, b: string | number) => string,
 *   dividir: (a: string | number, b: string | number, decimales: number) => string,
 *   redondear: (a: string | number, decimales: number) => string,
 *   comparar: (a: string | number, b: string | number) => number,
 *   aNumero: (a: string | number) => number,
 *   escalarMitadArriba: (a: string | number, decimales: number) => string,
 *   dividirMitadArriba: (a: string | number, b: string | number, decimales: number) => string,
 * }} Decimal
 * Rounding mode is always half-even unless a function says otherwise.
 * escalarMitadArriba: Java `a.setScale(decimales, RoundingMode.HALF_UP)`; plain text with exactly
 *   `decimales` digits ("85000.00"), never exponent notation.
 * dividirMitadArriba: Java `a.divide(b, decimales, RoundingMode.HALF_UP)`; same text format.
 */

/**
 * @typedef {{
 *   texto?: string,
 *   tamano?: number,
 *   negrita?: boolean,
 *   alinear?: 'left' | 'center' | 'right',
 * }} EstiloPdf
 */

/**
 * @typedef {{
 *   horizontal?: boolean,
 *   margen?: number,
 * }} OpcionesDocumentoPdf
 * horizontal: A4 landscape (Java PageSize.A4.rotate()). margen: points on every side (default 40).
 */

/**
 * @typedef {{
 *   tamano?: number,
 *   espacioDespues?: number,
 * }} EstiloTituloPdf
 * tamano: font size (default 16). espacioDespues: points after the title (default half a line).
 */

/**
 * @typedef {{
 *   bordes?: boolean,
 *   tamanoEncabezado?: number,
 *   tamanoCelda?: number,
 * }} EstiloTablaPdf
 * bordes: draw every cell border (Java PdfPTable default). Font sizes default to 8.
 */

/**
 * Minimal PDF builder used by the PDF reports.
 * @typedef {{
 *   crear: (opciones?: OpcionesDocumentoPdf) => DocumentoPdf,
 * }} GeneradorPdf
 */

/**
 * @typedef {{
 *   titulo: (texto: string, estilo?: EstiloTituloPdf) => void,
 *   texto: (texto: string, estilo?: EstiloPdf) => void,
 *   tabla: (encabezados: string[], filas: string[][], anchos?: number[], estilo?: EstiloTablaPdf) => void,
 *   espacio: (lineas?: number) => void,
 *   nuevaPagina: () => void,
 *   terminar: () => Promise<Buffer>,
 * }} DocumentoPdf
 */

/**
 * @typedef {{ linea: number, celdas: string[] }} FilaCsv
 * linea: 1-based source line where the record ends (header = 1).
 */

/**
 * @typedef {{
 *   leer: (contenido: string | Buffer, opciones?: { delimitador?: string, maxFilas?: number }) => Promise<string[][]>,
 *   leerConLineas: (contenido: string | Buffer, opciones?: { delimitador?: string, maxFilas?: number }) => Promise<FilaCsv[]>,
 * }} LectorCsv
 * leerConLineas: tolerant parse (relaxed quotes and column count) that keeps the source line number.
 */

/**
 * @typedef {{
 *   nombre: string,
 *   tamano: number,
 *   esDirectorio: boolean,
 * }} EntradaZip
 */

/**
 * Streaming ZIP reader with limits (entries, total uncompressed size, compression ratio).
 * extraer: optional `renombrar(nombreEnZip)` maps each file entry to its relative output path,
 * or null to skip it; the zip-slip check applies to the mapped path.
 * @typedef {{
 *   extraer: (archivoZip: string, destino: string, limites: { maxEntradas: number, maxBytes: number, maxRazon: number }, renombrar?: (nombre: string) => string | null) => Promise<EntradaZip[]>,
 *   listar: (archivoZip: string, limites: { maxEntradas: number, maxBytes: number, maxRazon: number }) => Promise<EntradaZip[]>,
 *   leerEntrada: (archivoZip: string, nombre: string, maxBytes: number) => Promise<Buffer | null>,
 * }} LectorZip
 */

/**
 * ZIP writer (deflate). Files are read one at a time, the archive is written to disk.
 * @typedef {{
 *   comprimir: (entradas: { nombre: string, ruta: string }[], destino: string) => Promise<void>,
 * }} EscritorZip
 */

/**
 * Answer of a nube-inventario route. Every HTTP status resolves, 2xx or not: for the emitter a 409
 * or a 503 is an answer, not a failure (protocolo §2.5).
 * @typedef {{
 *   estado: number,
 *   cuerpo: object,
 * }} RespuestaNube
 */

/**
 * Answer of POST /api/sincronizacion/lotes (protocolo §2.5). `cabeceras.retryAfter` is the raw
 * Retry-After header in integer seconds, present only when the nube sends it (429, protocolo §1.4).
 * @typedef {{
 *   estado: number,
 *   cuerpo: object,
 *   cabeceras: { retryAfter?: string },
 * }} RespuestaLoteNube
 */

/**
 * Transport to nube-inventario (protocolo §1-§2; docs/contratos/notificaciones.md §5-§6). It only
 * moves bytes: no retries, no status interpretation, no credential storage and no batch limits
 * (the emitter module owns the response table of protocolo §2.5, the batch limits of P15 and
 * Retry-After; the size of a batch is checked by whoever builds it).
 *
 * Rejections are transport failures only: an Error whose `codigo` is 'NUBE_URL' (no base URL),
 * 'NUBE_TIMEOUT' (no answer within NUBE_TIMEOUT_MS) or 'NUBE_RED' (network failure), whose message
 * is Spanish and never carries host, URL or credential (protocolo §1.2; reglas.md §5), and whose
 * `cause` is the sanitized `{ nombre, codigo? }` of the original error.
 *
 * The credential travels in `Authorization: Bearer`, never in the URL, query or logs (protocolo
 * §1.2). `cuerpo` is the parsed JSON object, or `{}` when the answer is empty or not JSON.
 *
 * @typedef {{
 *   enviarLote: (datos: { credencial: string, cuerpo: object }) => Promise<RespuestaLoteNube>,
 *   leerEstado: (datos: { credencial: string }) => Promise<RespuestaNube>,
 *   activarInstalacion: (datos: { token: string, etiqueta: string, identificador: string }) => Promise<RespuestaNube>,
 *   notificar: (datos: { credencial: string, evento: object }) => Promise<{ estado: number }>,
 * }} ClienteNube
 * enviarLote: POST /api/sincronizacion/lotes, envelope `{schemaVersion, eventos}` (protocolo §2.1, §2.2).
 * leerEstado: GET /api/sincronizacion/estado (protocolo §2.6).
 * activarInstalacion: POST /api/activacion/instalacion, public, no credential; 201 returns
 *   `{instalacionId, credencial}` once, 401/409/429 otherwise (protocolo §1.1).
 * notificar: POST /api/notificaciones with the installation credential; `evento` is the notice body
 *   (event types in notificaciones.md §3). Its response body is not fixed yet, so only the status is exposed.
 */

/**
 * @typedef {{
 *   hasher: Hasher,
 *   registro: Registro,
 *   reloj: Reloj,
 *   aleatorio: Aleatorio,
 *   resumen: Resumen,
 *   decimal: Decimal,
 *   pdf: GeneradorPdf,
 *   csv: LectorCsv,
 *   zip: LectorZip,
 *   escritorZip: EscritorZip,
 *   clienteNube: ClienteNube,
 * }} Dependencias
 */

export {};
