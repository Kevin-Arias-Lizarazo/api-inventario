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
 * Row change inside a sync event of schemaVersion 1 (protocolo-sincronizacion §2.2).
 * @typedef {{
 *   tabla: string,
 *   op: 'upsert' | 'borrar',
 *   clave: Record<string, unknown>,
 *   fila?: Record<string, unknown>,
 * }} CambioLote
 */

/**
 * Chained event of a sync batch.
 * @typedef {{
 *   seq: number,
 *   hashPrevio: string,
 *   hash: string,
 *   cambios: CambioLote[],
 * }} EventoLote
 */

/**
 * Batch envelope of POST /api/sincronizacion/lotes (protocolo-sincronizacion §2.2).
 * @typedef {{
 *   schemaVersion: number,
 *   eventos: EventoLote[],
 * }} LoteSincronizacion
 */

/**
 * Cursor the cloud expects next after a 409 (protocolo-sincronizacion §2.5).
 * @typedef {{ seq: number, hashPrevio: string }} EsperadoNube
 */

/**
 * Remote sync state of GET /api/sincronizacion/estado (protocolo-sincronizacion §2.6).
 * @typedef {{
 *   ultimoSeqConfirmado: number,
 *   ultimaConfirmacion: string | null,
 *   ultimoSeqAplicado: number,
 *   pendientesAplicar: number,
 *   ultimoErrorAplicacion: { seq: number, mensaje: string, fecha: string } | null,
 *   versionEsquemaSoportada: number[],
 * }} EstadoNube
 */

/** @typedef {{ tipo: 'aceptado', estado: 200, aceptadoHasta: number, hash: string, duplicado: boolean }} ResultadoLoteAceptado */
/** @typedef {{ tipo: 'conflicto', estado: 409, mensaje: string, esperado: EsperadoNube }} ResultadoLoteConflicto */
/** @typedef {{ tipo: 'invalido', estado: 400, mensaje: string }} ResultadoInvalido */
/** @typedef {{ tipo: 'no-autorizado', estado: 401, mensaje: string }} ResultadoNoAutorizado */
/** @typedef {{ tipo: 'demasiado-grande', estado: 413, mensaje: string }} ResultadoDemasiadoGrande */
/** @typedef {{ tipo: 'limite', estado: 429, mensaje: string, retryAfterSeg: number | null }} ResultadoLimite */
/** @typedef {{ tipo: 'error-servidor', estado: 500, mensaje: string, requestId: string | null }} ResultadoErrorServidor */
/** @typedef {{ tipo: 'no-disponible', estado: 503, mensaje: string, requestId: string | null }} ResultadoNoDisponible */
/** @typedef {{ tipo: 'inesperado', estado: number, mensaje: string }} ResultadoInesperado */
/** @typedef {{ tipo: 'activada', estado: 201, instalacionId: string, credencial: string }} ResultadoActivada */
/** @typedef {{ tipo: 'conflicto', estado: 409, mensaje: string }} ResultadoActivacionConflicto */
/** @typedef {{ tipo: 'aceptado', estado: 204 }} ResultadoNotificacionAceptada */

/**
 * Raw categorized answer of POST /api/sincronizacion/lotes (protocolo-sincronizacion §2.5).
 * Choosing confirmar/retomar/pausar/reintentar is the caller's policy.
 * @typedef {ResultadoLoteAceptado | ResultadoLoteConflicto | ResultadoInvalido | ResultadoNoAutorizado | ResultadoDemasiadoGrande | ResultadoLimite | ResultadoErrorServidor | ResultadoNoDisponible | ResultadoInesperado} ResultadoLote
 */

/**
 * Raw categorized answer of GET /api/sincronizacion/estado (protocolo-sincronizacion §2.6).
 * @typedef {{ tipo: 'estado', estado: 200, estadoRemoto: EstadoNube } | ResultadoInvalido | ResultadoNoAutorizado | ResultadoDemasiadoGrande | ResultadoLimite | ResultadoErrorServidor | ResultadoNoDisponible | ResultadoInesperado} ResultadoEstadoNube
 */

/**
 * Raw categorized answer of POST /api/activacion/instalacion (protocolo-sincronizacion §1.1).
 * @typedef {ResultadoActivada | ResultadoActivacionConflicto | ResultadoInvalido | ResultadoNoAutorizado | ResultadoDemasiadoGrande | ResultadoLimite | ResultadoErrorServidor | ResultadoNoDisponible | ResultadoInesperado} ResultadoActivacion
 */

/**
 * Raw categorized answer of POST /api/notificaciones (docs/contratos/notificaciones.md §5.2):
 * the N5 divergence notice the local API sends when the emitter pauses on a non-convergent 409.
 * @typedef {ResultadoNotificacionAceptada | ResultadoInvalido | ResultadoNoAutorizado | ResultadoDemasiadoGrande | ResultadoLimite | ResultadoErrorServidor | ResultadoNoDisponible | ResultadoInesperado} ResultadoNotificacion
 */

/**
 * Transport port to nube-inventario (protocolo-sincronizacion §1-§2). It returns raw categorized
 * HTTP outcomes; policy belongs to the sync module. enviarLote and leerEstado read the
 * installation credential from the configured 0600 file on every call and send it only in
 * `Authorization: Bearer`, never in the URL or query. activarInstalacion is public and sends no
 * credential. HTTP statuses always resolve; credential-file and network failures reject with an
 * Error whose `codigo` is 'NUBE_CREDENCIAL' or 'NUBE_RED' and whose Spanish message carries no
 * URL, credential or path.
 * @typedef {{
 *   enviarLote: (lote: LoteSincronizacion) => Promise<ResultadoLote>,
 *   leerEstado: () => Promise<ResultadoEstadoNube>,
 *   activarInstalacion: (datos: { token: string, etiqueta: string, identificador: string }) => Promise<ResultadoActivacion>,
 *   notificarDivergencia: (aviso: unknown) => Promise<ResultadoNotificacion>,
 * }} ClienteNube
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
 *   clienteNube: ClienteNube | null,
 * }} Dependencias
 */

/** Transporte a la nube; null cuando NUBE_URL no está configurada (sincronización deshabilitada). */

export {};
