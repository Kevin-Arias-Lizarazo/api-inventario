---
name: iterar-seguridad-usabilidad
description: "Trigger: iterar, mejorar seguridad, mejorar usabilidad, hardening, UX, despliegue servidor u on-premise. Itera la API de Inventario en ciclos cortos de seguridad y usabilidad válidos en ambos perfiles."
license: Apache-2.0
metadata:
  author: "camilo"
  version: "1.0"
---

## Activation Contract

Cargar cuando el usuario pida mejorar seguridad o usabilidad de la API de Inventario, endurecer el despliegue, o "iterar" sobre `api/`, las rutas, la auditoría o la documentación de instalación.

## Hard Rules

- Las reglas del proyecto (`../docs/api-inventario/reglas.md` del repositorio paraguas, desde la raíz de este repositorio) mandan: no ejecutar nada sin "puedes ejecutar", no dependencias nuevas sin preguntar, toda ruta con `ruta()`, auditoría en la misma transacción, C03 para restauraciones, `restart: "no"` siempre.
- Este repositorio contiene solo la API (Express/Drizzle/SQLite). El cliente HTTP se entrega por separado y no está en este árbol: no se proponen cambios en él sin permiso explícito.
- Cada cambio DEBE funcionar en los dos perfiles (ver Decision Gates). La diferencia entre perfiles vive SOLO en variables de entorno validadas en `api/src/config/index.js`, nunca en `if` dispersos por el código.
- El perfil por defecto es el más seguro: on-premise (`127.0.0.1`, sin proxy, CORS vacío o exacto). Abrir red exige configuración explícita.
- No romper el contrato HTTP (C1–C6 de `reglas.md`). Un cambio de contrato se pregunta antes.
- Una iteración = una unidad de trabajo pequeña (1 hallazgo, ≤ ~300 líneas) con su prueba en `api/test/` y su doc actualizada.
- Nunca debilitar un control existente para ganar usabilidad; buscar la alternativa que mantenga ambos.

## Decision Gates

| Perfil | Red | Requisitos que la mejora debe respetar |
|---|---|---|
| on-premise (1 cliente + 1 servidor) | `127.0.0.1:8080` o LAN fija | Sin TLS obligatorio en loopback; sin dependencias de internet; conectar, instalar y respaldar operables por un no técnico (Windows + Docker Desktop). |
| servidor | Detrás de proxy inverso con TLS | `TRUST_PROXY` explícito, `CORS_ORIGENES` exactos, cookies `Secure`, HSTS en el proxy, límites por IP real. |

| Hallazgo | Prioridad |
|---|---|
| Explotable sin sesión o expone datos/secretos | P0: arreglar ya |
| Escalada de rol, CSRF, sesión, auditoría alterable | P1 |
| Fricción que provoca errores del operador al instalar, respaldar, recuperar clave o interpretar un mensaje de la API | P1 |
| Endurecimiento defensivo o mejora estética | P2 |

## Execution Steps

1. Leer `../docs/api-inventario/reglas.md` y el historial reciente de git (`git log`) para no repetir lo ya hecho.
2. Elegir el eje de la iteración (seguridad o usabilidad); si el usuario no lo dijo, alternar respecto a la anterior.
3. Auditar contra `references/checklist.md` en ambos perfiles. Citar evidencia `archivo:línea`; sin evidencia no hay hallazgo.
4. Presentar como máximo 3 hallazgos priorizados y recomendar uno. Esperar confirmación.
5. Implementar el elegido siguiendo la arquitectura (capas, `ruta()`, `dependencias/`). Agregar o ajustar la prueba en `api/test/`.
6. Actualizar la doc afectada en `../docs/api-inventario/` del paraguas: `INSTALACION-SERVIDOR.md` (on-premise), `INSTRUCCIONES_DESPLIEGUE_LINUX.md` / `DESPLIEGUE.md` (servidor); y `api/example.txt` si cambia una variable.
7. Resumir la iteración en la respuesta con el formato de `assets/reporte-iteracion.md`. No se crean archivos de reporte: los reportes históricos se retiraron y el registro queda en el historial de git.

## Output Contract

Responder en español, corto:
- Hallazgo atendido, prioridad y perfil(es) afectados.
- Archivos creados/cambiados.
- Qué se verificó y qué queda sin verificar (si no hubo "puedes ejecutar", decirlo).
- Siguiente hallazgo sugerido.

## References

- `references/checklist.md` — checklist de seguridad y usabilidad por perfil.
- `assets/reporte-iteracion.md` — plantilla del reporte de iteración.
- `../../../../docs/api-inventario/reglas.md` — reglas no negociables del proyecto (repositorio paraguas).
