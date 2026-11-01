# Reporte de vulnerabilidades — 2026-11-01

**Alcance:** paso 2 de la norma 3 (búsqueda en la web) **antes de descargar nada**.
No se ejecutó `pnpm ci`, `pnpm audit`, `osv-scanner` ni `trivy`: todavía no existe `pnpm-lock.yaml`.
Esos pasos automáticos quedan pendientes y se agregan a este mismo reporte cuando se ejecuten.

## Resumen

**Sin hallazgos críticos ni altos que afecten las versiones fijadas.** Todos los avisos encontrados
están corregidos en la versión elegida o no aplican a cómo se usa el paquete. Producción puede seguir.

## Detalle por paquete

| Paquete | Versión | Aviso | Severidad | ¿Afecta? | Llega a prod | Acción |
| --- | --- | --- | --- | --- | --- | --- |
| Node.js | 26.13.0 | 10 CVE del 21-oct-2026 ([blog nodejs.org](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)), incl. CVE-2026-111497 (Brotli, posible RCE), CVE-2026-106071/106073 (Permission Model) | Alta | No: corregidos en 26.12.1 y [26.13.0](https://nodejs.org/en/blog/release/v26.13.0) = 26.12.1 + metadatos LTS | Sí | Ninguna. Verificar SHASUMS de la imagen |
| pnpm | 12.16.1 | [GHSA-w8f5-6m3h-r453](https://github.com/pnpm/pnpm/security/advisories/GHSA-w8f5-6m3h-r453) (binarios standalone); GHSA-vx52-2968-3vc6 y otros de 2026 | Media / Alta | No: afectan 10.x/11.x | No | Ninguna. No fijar pnpm 10/11 en el repo; plan B 11.28.9 sí está corregido (≥ 11.28.8) |
| express | 5.3.0 | [Avisos de expressjs](https://github.com/expressjs/express/security/advisories): 2024 (corregidos en 4.x/5.0) y uno rechazado de 2025 | Media | No | Sí | Ninguna |
| multer | 2.5.0 | [GHSA-q7qp-rjg7-q26m](https://github.com/expressjs/multer/security/advisories/GHSA-q7qp-rjg7-q26m) / CVE-2026-113872 (DoS con fileFilter async) | Alta | No: afecta ≥ 2.0.0 < 2.5.0; corregido en 2.5.0. Además no usamos fileFilter | Sí | Ninguna. Revisar en la verificación automática los 10 avisos de 2026 ([lista](https://github.com/expressjs/multer/security/advisories)) |
| multer | 2.5.0 | [GHSA-3pph-fpjx-jg34](https://github.com/expressjs/multer/security/advisories/GHSA-3pph-fpjx-jg34) / CVE-2026-88932 (diskStorage) | Media | No: corregido en 2.4.0 | Sí | Ninguna |
| drizzle-orm | 0.45.4 | [CVE-2026-39356](https://nvd.nist.gov/vuln/detail/CVE-2026-39356) (inyección SQL por delimitadores) | Alta | No: corregido en 0.45.2 | Sí | Ninguna |
| better-sqlite3 | 13.0.3 (SQLite 3.53.4) | CVE de FTS5 en SQLite < 3.53.2 | Alta | No (inferido: trae 3.53.4, [PR de referencia](https://github.com/nest-native/reference-app/pull/79)) | Sí | Confirmar versión de SQLite con `select sqlite_version()` al ejecutar |
| express-rate-limit | 8.7.1 | [CVE-2026-30827](https://nvd.nist.gov/vuln/detail/CVE-2026-30827) (IPv4 mapeado comparte bucket) | Media | No: corregido en 8.2.2 / 8.3.0 | Sí | Ninguna |
| yauzl | 3.4.0 | CVE-2026-31988 / [GHSA-gmq8-994r-jv83](https://osv.dev/vulnerability/ROOT-APP-NPM-CVE-2026-31988) (DoS en fecha NTFS) | Media | No: solo 3.2.0 | Sí | Ninguna |
| csv-parse | 7.0.3 | [CVE-2026-85063](https://vulert.com/vuln-db/CVE-2026-85063) (prototipo) | Sin confirmar | No: fuente única dice corregido en 7.0.2 | Sí | Confirmar con `pnpm audit` / OSV |
| bcrypt | 6.0.0 | Sin avisos encontrados ([Snyk](https://security.snyk.io/package/npm/bcrypt)) | — | — | Sí | Confirmar con `pnpm audit` |
| helmet, cors, cookie-parser, zod, drizzle-zod, decimal.js, pino, pino-http, pdfkit | versiones fijadas | Sin avisos encontrados | — | — | Sí | Confirmar con `pnpm audit` / OSV |
| drizzle-kit | 0.31.11 | V1: esbuild ≤ 0.24.2 ([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)) | Media | Sí (solo desarrollo) | No | Aceptado (ver `docs/diseno-port.md`) |
| eslint | 10.13.0 | V2: minimatch < 11.0.1 ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)) | Media | Sí (solo desarrollo) | No | Probar `overrides` minimatch 11.0.1; si no, aceptar |
| typescript, @types/node, @types/express | versiones fijadas | Sin avisos encontrados | — | — | No | — |

## Notas

- La API usa `--permission` en producción: los dos CVE del Permission Model (bajos) están corregidos en 26.12.1+, por lo que la versión fijada es la mínima aceptable.
- Las fuentes agregadoras (vulert, cvemon, releasealert) se usaron solo como pista; los rangos se tomaron de GitHub Advisories, NVD o nodejs.org cuando fue posible.
- **Pendiente (requiere "puedes ejecutar")**: `pnpm ci` (cuarentena y trustPolicy), `pnpm audit --prod --json`, `pnpm audit --json`, `osv-scanner` sobre el lockfile, consulta a `nodejs.org/dist/index.json` y `trivy image`, en el contenedor `verificador` sin puertos publicados.

## Verificación automática (2026-11-01, dentro de Docker)

- `pnpm install` en contenedor `node:26.13.0-alpine` (digest `sha256:c6ad9e9c…6d94`), sin puertos publicados. Generó `pnpm-lock.yaml` (228 paquetes) respetando `minimumReleaseAge` y `trustPolicy`.
- `pnpm audit --prod`: **sin vulnerabilidades conocidas**.
- `pnpm audit` (incluye desarrollo): 2 moderadas, ya previstas y aceptadas: V1 `esbuild` ≤ 0.24.2 vía `drizzle-kit` y V2 `minimatch` < 11.0.1 vía `eslint`. No llegan a producción.
- SQLite embebido en better-sqlite3 13.0.3: `3.53.4` (confirmado con `select sqlite_version()`), fuera del rango de los CVE de FTS5.
- bcrypt y better-sqlite3 cargaron sus binarios precompilados para musl, sin compilar.
- Pendiente: `osv-scanner` y `trivy image` (requieren descargar esas herramientas).

## Frontend (2026-11-01)

`pnpm audit` sobre `frontend/package-lock.json` (convertido con `pnpm import`) dio 7 avisos, todos en herramientas de desarrollo; ninguno llega al bundle del navegador.

| Paquete | Versión | Avisos | Severidad | Corrección aplicada |
| --- | --- | --- | --- | --- |
| vite | 8.2.1 | GHSA-587h-7wmj-h5pm, GHSA-r825-w8mm-5pxw, GHSA-698v-4r3x-3vcv (launch-editor), GHSA-vfpm-58rq-9qcg, GHSA-rq7h-c2jc-7f22 (`server.fs`), GHSA-9jrq-w75r-8gcw | 1 alta, 4 medias, 1 baja | 8.2.4 (publicada 2026-10-06) |
| source-map-js | 1.2.1 (vía postcss) | GHSA-68fv-2mgg-jv7q (DoS) | Alta | 1.2.2 (publicada 2026-09-30) |

- Tras el cambio: `pnpm audit` → sin vulnerabilidades conocidas.
- Sin afectación: react/react-dom 19.2.8 (avisos de 2026 solo para Server Components, corregidos en 19.2.8) y react-router 7.18.2 (los 5 CVE de julio corregidos en 7.18.0).
- La etapa `web` del `Dockerfile` ignoraba el lockfile (`--frozen-lockfile=false`) y resolvía versiones nuevas sin auditar. Ahora usa `pnpm import` + `--frozen-lockfile`.
