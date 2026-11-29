# Iteración AAAA-MM-DD — <seguridad | usabilidad>

## Hallazgo
- Prioridad: P0 | P1 | P2
- Perfiles: on-premise | servidor | ambos
- Evidencia: `api/src/<ruta>/archivo.js:línea`
- Riesgo o fricción: <una frase>

## Cambio
- Archivos: <lista>
- Variables de entorno nuevas/cambiadas: <nombre, default, perfil>
- Contrato HTTP afectado: no | sí (<cuál, aprobado por el usuario>)
- Migración o restauración afectada: no | sí (<C03 / detalle>)

## Verificación
- Pruebas agregadas: `api/test/<archivo>.test.js`
- Comandos: `pnpm test` / `pnpm typecheck` / `pnpm lint` / suites HTTP
- Ejecutado: sí | no (falta "puedes ejecutar")
- Perfil verificado: on-premise | servidor

## Pendientes
- <siguiente hallazgo sugerido>
