# Iteración 2026-11-20 (1/5) — integración: configuración y clave de firma coherentes

## Investigación
Estado tras fusionar `iter/seguridad` y `iter/usabilidad` en `iter/integracion` (sin conflictos de texto).
Línea base: API 150/151, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 8/8.

| Hallazgo | Evidencia | Prioridad |
| --- | --- | --- |
| Prueba rota: usabilidad asume `SECRETO_FIRMA` obligatorio (`cargarConfig({})` debía fallar); seguridad lo hizo opcional y generado | `api/test/usabilidad.test.js:191`, `api/src/config/index.js:71-73` | P1 (rompe la suite) |
| El mapa de ayuda en español (usabilidad) no cubre las validaciones nuevas de seguridad: `TRUST_PROXY`, `CORS_ORIGENES`, `SECRETO_FIRMA` pública o de baja entropía en producción caen en "valor inválido; compare con api/example.txt"; y la ayuda de `SECRETO_FIRMA` decía "falta… genérelo con Instalar-Api.ps1", lo contrario de la nueva política | `api/src/config/index.js:126-133` (antes) | P1 (operador) |
| Dos historias de la clave: `scripts/Instalar-Api.ps1` escribe un `SECRETO_FIRMA` aleatorio en `api\.env` (texto plano junto al programa); seguridad lo genera en `DATA_DIR/.secreto-firma` (0600, en el volumen). `api/example.txt` sigue diciendo "REQUIRED… openssl rand" | `scripts/Instalar-Api.ps1:27-36`, `api/example.txt:23-26`, `CONFIGURAR-CLIENTE.md:146`, `api/DESPLIEGUE.md:21` | P1 |
| Clave de firma dañada: el arranque dice solo "la configuración es inválida" sin decir qué archivo borrar | `api/src/plataforma/seguridad/secreto-firma.js:40`, `api/src/plataforma/arranque.js:13` | P2 |

Decisión (una sola historia, ambos perfiles): **la API genera la clave en el volumen de datos**. El script ya no
escribe secretos; un `api\.env` antiguo con `SECRETO_FIRMA` lleno sigue funcionando (el entorno gana) y el
script lo avisa. Motivo: el volumen ya guarda los demás secretos (`.env.auth`), tiene permisos 0600 y no
viaja en copias de la carpeta del programa.

## Requisitos (Given/When/Then)
1. Given la suite completa, When se ejecuta, Then pasa 100 % (incluida la prueba de errores de configuración actualizada).
2. Given `cargarConfig({})` (on-premise sin `.env`), Then carga con `secretoFirma = null` (se generará).
3. Given `TRUST_PROXY=true`, `CORS_ORIGENES=https://x.com/`, `SECRETO_FIRMA` pública o de baja entropía con `NODE_ENV=production`, o un límite fuera de rango, Then el error nombra la variable con una línea de ayuda propia en español (no la genérica) y nunca repite el valor del secreto.
4. Given los valores de `docker-compose.dev.yml`, Then siguen siendo válidos.
5. Given `.secreto-firma` dañado, Then la primera línea del log dice qué archivo borrar y qué pasa al borrarlo.
6. Given `scripts/Instalar-Api.ps1` sin `api\.env`, Then crea `api\.env` desde la plantilla sin escribir ningún secreto; con un `api\.env` que define `SECRETO_FIRMA`, lo conserva y avisa que se sigue usando. El script sigue siendo ASCII y PowerShell 5.1 lo analiza sin errores.
7. `api/example.txt`, `CONFIGURAR-CLIENTE.md` y `api/DESPLIEGUE.md` cuentan la misma historia.

## Plan
- `api/src/config/index.js`: completar `AYUDA` (sin tocar el esquema `Entorno`).
- `api/src/plataforma/seguridad/secreto-firma.js`: error con `code: 'SECRETO_FIRMA_CORRUPTO'` y `path`; `api/src/plataforma/arranque.js`: línea propia.
- `api/test/usabilidad.test.js`: actualizar la prueba rota y agregar una por cada validación de seguridad.
- `scripts/Instalar-Api.ps1`, `api/example.txt`, `CONFIGURAR-CLIENTE.md`, `api/DESPLIEGUE.md`.

## Hallazgo
- Prioridad: P1
- Perfiles: ambos
- Evidencia: `api/test/usabilidad.test.js:191`, `api/src/config/index.js:126-133`, `scripts/Instalar-Api.ps1:27-36`
- Riesgo o fricción: suite rota y dos instrucciones contradictorias sobre dónde vive la clave de firma.

## Cambio
- Archivos: `api/src/config/index.js`, `api/src/plataforma/seguridad/secreto-firma.js`, `api/src/plataforma/arranque.js`, `api/test/usabilidad.test.js`, `api/example.txt`, `api/DESPLIEGUE.md`, `CONFIGURAR-CLIENTE.md`, `scripts/Instalar-Api.ps1`
- Variables de entorno nuevas/cambiadas: ninguna (solo textos de ayuda; `SECRETO_FIRMA` documentada como "dejar vacía")
- Contrato HTTP afectado: no

## Verificación
- Pruebas agregadas: 1 nueva y 2 ajustadas en `api/test/usabilidad.test.js`
- Ejecutado: sí. API 152/152, `tsc` 0, `eslint` 0; frontend oxlint 0, build OK, `npm test` 8/8.
- Manual: `node src/main.js` con `TRUST_PROXY=true` → "El servidor no arrancó: la configuración es inválida" + línea de ayuda de `TRUST_PROXY`; con `.secreto-firma` de 5 caracteres → "la clave de firma guardada en … está dañada. Borre ese archivo…". `Instalar-Api.ps1`: parser de PowerShell 5.1 sin errores, solo ASCII. Docker no se ejecutó.
- Revisado en: on-premise (sin `.env`) y servidor (variables de proxy/CORS)

## Evaluación
| # | Criterio | Resultado |
| --- | --- | --- |
| 1 | Suite 100 % | PASS (152/152) |
| 2 | Sin `.env` carga y genera | PASS |
| 3 | Ayuda propia por variable de seguridad, sin eco del secreto | PASS |
| 4 | Valores de desarrollo válidos | PASS |
| 5 | Clave dañada: mensaje accionable | PASS (prueba + manual) |
| 6 | Script sin secretos, conserva y avisa | PASS por inspección y parser; la ejecución completa necesita Docker |
| 7 | Docs coherentes | PASS |

## Pendientes
- Ejecutar `Instalar-Api.ps1` con Docker Desktop real (no disponible en esta sesión).
- Siguiente: `X-Install-Token` desde `Instalacion.jsx` para rechazar antes de leer el multipart mientras la instalación está pendiente.
