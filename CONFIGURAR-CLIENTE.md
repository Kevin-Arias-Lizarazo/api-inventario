# Cómo configurar Inventario en la máquina del cliente

Guía paso a paso para dejar el sistema funcionando. Si un paso dice "espere" o "verifique", haga exactamente eso y no continúe hasta que pase.

---

## 1. Qué es esto

Es un sistema de inventario (herramientas, EPP, materiales, consumibles, empleados, proyectos, compras). Corre como una sola aplicación. Hay tres formas de instalarlo: **con Docker** (opción A) o **sin Docker con Java** (opción B), ambas con el
backend Java actual, o la **API nueva** (opción C, carpeta `api/`, con Docker). Elija UNA.

Esta guía cubre el perfil **on-premise**: un equipo que es servidor y cliente a la vez (o una LAN fija), sin
internet obligatorio, abierto en `http://127.0.0.1:8080`. Para publicar la API nueva a usuarios remotos
detrás de un proxy con TLS (perfil **servidor**), la referencia única es [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md).

---

## 2. Qué necesita la máquina

- Windows 11 (actualizado).
- Disco libre: al menos 2 GB.
- Memoria: al menos 2 GB libres (4 GB recomendados).
- Opción A: instalar **Docker Desktop**.
- Opción B: instalar **Java 17 (JRE)**.

---

## OPCIÓN A — Con Docker (recomendada)

### Paso A1. Instalar Docker Desktop

1. Descargue Docker Desktop desde: https://www.docker.com/products/docker-desktop/
2. Ejecute el instalador y acepte todo con los valores por defecto.
3. Reinicie la computadora cuando lo pida.
4. Abra Docker Desktop y acepte el contrato la primera vez.
5. Espere a que diga "Engine running" (el motor corriendo).
6. Verifique: abra PowerShell y escriba:

```powershell
docker version
```

Debe mostrar algo como "Client" y "Server". Si no aparece "Server", Docker no está listo: espere o reinicie.

### Paso A2. Copiar el programa

1. Copie la carpeta del proyecto (la que contiene este archivo) a la máquina del cliente, por ejemplo en `C:\inventario`.
2. Confirme que dentro de `C:\inventario` existe el archivo `docker-compose.prod.yml`.

### Paso A3. Levantar la aplicación

Abra PowerShell **en esa carpeta** y ejecute:

```powershell
cd C:\inventario
docker compose -f docker-compose.prod.yml up --build -d
```

Espere. La primera vez tarda varios minutos (está compilando). No cierre la ventana.

### Paso A4. Verificar que funciona

En PowerShell:

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8080/api/instalacion/estado
```

Debe responder `200` y algo como `{"pendiente":true}`. Si responde, siga al paso A5.

### Paso A5. Instalación inicial (una sola vez)

1. Abra el navegador en: http://localhost:8080
2. Complete el asistente de instalación:
   - **Contraseña de root**: elija una segura y anótela.
   - **Contraseña de admin**: elija otra segura y anótela.
   - **Secreto de recuperación**: cópielo y guárdelo en un lugar seguro. Es la única forma de recuperar la cuenta admin si se olvida la contraseña.
3. Espere a que termine y entre al sistema.

### Paso A6. Iconos de doble clic (opcional pero recomendado)

En PowerShell (en `C:\inventario`):

```powershell
.\scripts\Instalar-Accesos.ps1 -AutoInicio
```

Esto crea en el escritorio dos iconos: **Inventario - Iniciar** y **Inventario - Detener**, y deja la aplicación para que arranque sola al encender la máquina.

---

## OPCIÓN B — Sin Docker (con Java)

### Paso B1. Instalar Java 17

1. Descargue Java 17 (JRE) desde: https://adoptium.net
2. Instale con los valores por defecto.
3. Verifique en PowerShell:

```powershell
java -version
```

Debe mostrar `17.0.x`. Si no, reinicie y pruebe otra vez.

### Paso B2. Copiar el programa

1. Copie la carpeta del proyecto a la máquina, por ejemplo `C:\inventario`.
2. Confirme que en `C:\inventario` existen: `app.jar` e `Iniciar-JAR.exe`.
3. Si `app.jar` no existe, debe generarlo en la máquina de desarrollo (con `.\backend\gradlew.bat bootJar`) y copiarlo.

### Paso B3. Levantar la aplicación

Haga **doble clic** en `Iniciar-JAR.exe` (o en PowerShell):

```powershell
cd C:\inventario
.\Iniciar-JAR.exe
```

Espere hasta que diga "Inventario disponible en http://localhost:8080".

### Paso B4. Instalación inicial

Igual que el paso A5: abra http://localhost:8080, complete root/admin y guarde el secreto.

### Paso B5. Iconos de doble clic

Igual que el paso A6:

```powershell
.\scripts\Instalar-Accesos.ps1 -AutoInicio
```

---

## OPCIÓN C — API nueva (Node, carpeta `api/`) con Docker

Es la versión que reemplaza al backend Java. Usa Docker Desktop (Paso A1) y la misma carpeta `C:\inventario`.

### Paso C1. Instalar y levantar (un solo comando)

Abra PowerShell en `C:\inventario` y ejecute:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Instalar-Api.ps1
```

El script hace todo esto y se puede repetir sin riesgo:

1. Crea `api\.env` a partir de `api\example.txt` (si ya existe, no lo toca). No escribe secretos: la clave de
   firma (`SECRETO_FIRMA`) la genera la API en el primer arranque y la guarda en el volumen de datos
   (`/data/.secreto-firma`). Un `api\.env` antiguo con `SECRETO_FIRMA=` lleno sigue funcionando.
2. Construye y levanta el contenedor `api` (la primera vez tarda varios minutos).
3. Espera a que responda `http://127.0.0.1:8080/api/instalacion/estado`.
4. Muestra el **token de instalación** y abre el navegador.

### Paso C2. Dónde está el token de instalación

La pantalla "Instalación inicial" pide un **token de instalación** de un solo uso. El servidor lo genera al arrancar
mientras la instalación está pendiente. **Cambia cada vez que el servidor se reinicia**: use siempre el más reciente.
Puede verlo de tres formas:

| Forma | Cómo |
|---|---|
| Script (recomendado) | Vuelva a ejecutar `.\scripts\Instalar-Api.ps1`; lo imprime en verde al final. |
| Docker Desktop, sin comandos | Containers → contenedor `api` → pestaña **Logs** → busque `Install token:`. |
| PowerShell | En `C:\inventario\api`: `docker compose -f docker-compose.prod.yml exec api cat /data/install-token` |

Después de completar la instalación el token se borra y deja de servir.

### Paso C3. Completar la instalación

1. En http://127.0.0.1:8080 pegue el token, elija la contraseña de root (mínimo 8 caracteres) y, si quiere,
   la del admin (si la deja vacía se genera una y se muestra **una sola vez**).
2. Copie y guarde el **secreto de recuperación** que aparece al final: es la única forma de restablecer la
   contraseña del admin.

### Comprobar la configuración

Entre como admin y abra **Administración → Mantenimiento → Estado del sistema**. Además de disco y backups,
muestra el **perfil de red** (este equipo / servidor detrás de proxy), de dónde sale la **clave de firma**
(generada por el servidor en la carpeta de datos, lo normal) y cuántos orígenes externos se permiten. Si
aparece un aviso sobre `TRUST_PROXY`, siga lo que dice.

### Servidor con usuarios remotos (proxy inverso con TLS)

Es el perfil **servidor**: mismo contenedor, pero las variables, el proxy (ejemplo nginx), las cookies
`Secure` y los límites por IP están en [`api/DESPLIEGUE.md`](api/DESPLIEGUE.md). Puntos que más fallan:

- `TRUST_PROXY` es la IP con la que el proxy **llega al contenedor**, no siempre `127.0.0.1`: con Docker
  suele ser la puerta de enlace de la red Docker. Si falta, la API escribe una vez en el registro
  `X-Forwarded-For received but TRUST_PROXY is empty` con el campo `ipProxy` (esa es la IP) y "Estado del
  sistema" muestra el aviso.
- `CORS_ORIGENES` vacío si el proxy sirve la aplicación y la API en el mismo dominio.
- El puerto sigue publicado solo en `127.0.0.1:8080`; el proxy es el único que se expone a la red.
- Complete la instalación antes de abrir el proxy a internet. El token se lee en el servidor:
  `docker compose -f docker-compose.prod.yml logs api | grep "Install token"`. Nunca lo envíe por un
  canal inseguro: quien lo tenga puede crear el usuario raíz.

---

## 3. Usar el lector de códigos (lo importante)

1. Entre al sistema.
2. En la barra lateral izquierda, haga clic en **Inventario**.
3. Haga clic en **Lector de códigos**.
4. Con el lector (scanner), escanee en este orden:
   - **El destino**: el código del empleado (empieza con `E`) o del proyecto (empieza con `P`).
   - **Los ítems**: códigos de herramientas (empiezan con `H`) o consumibles (empiezan con `C`). Puede escanear varios.
   - **FIN**: para cerrar el lote.
5. Revise el lote en pantalla y presione **Confirmar**.

Qué pasa si:
- **El código no existe**: el lote queda "pendiente de acomodar" y NO se abre nada solo. Haga clic en el ítem pendiente y use el formulario para crear el ítem rápido, o verifique el código.
- **Falta stock**: el sistema avisa cuántas unidades hay; puede usar "Incrementar stock" (mini formulario) o corregir.
- **Es una devolución**: escanee primero `DV`, luego el empleado, luego los códigos de herramientas a devolver, y FIN.

---

## 4. Operación diaria

| Acción | Cómo |
|---|---|
| Iniciar la app | Doble clic en **Inventario - Iniciar** (o arranca sola si se configuró auto-inicio) |
| Detener antes de apagar la máquina | Doble clic en **Inventario - Detener** (conserva los datos) |
| Entrar al sistema | Navegador → http://localhost:8080 |
| Revisar que todo esté bien | **Administración → Mantenimiento → Estado del sistema** (API nueva): versión, espacio libre en disco, tamaño de la base, fecha del último backup y avisos (sin backup reciente, poco disco, restauración pendiente de reinicio) |
| Hacer backup | En el sistema: **Administración → Mantenimiento** → Descargar backup (.db) y Descargar uploads (.zip) |
| Guardar el backup fuera del equipo | Copie los dos archivos descargados (`inventario-backup-AAAA-MM-DD_HHMM.db` y `inventario-uploads-….zip`) a una USB o a la nube. Si el disco del equipo falla, es la única copia. Contienen todos los datos: guárdelos con el mismo cuidado que las contraseñas |
| Restaurar | Manual, con la aplicación detenida (la pantalla ya no sube archivos): descargue primero un backup actual y luego (1) copie el `.db` como `restaurar-pendiente.db` en la carpeta de datos (junto a `inventario.db`) y (2) extraiga el ZIP sobre la carpeta de uploads. Al volver a iniciar se valida y se aplica. Detener + Iniciar (o *Stop* / *Start* del contenedor en Docker Desktop). En la API nueva, la base reemplazada queda como `antes-de-restaurar-….db` en `backups/` |

**IMPORTANTE:** no ejecute `docker compose down -v` (con `-v`) — borraría todos los datos.

---

## 5. Si algo falla

| Problema | Qué hacer |
|---|---|
| "No se puede conectar a Docker" | Abra Docker Desktop, espere "Engine running", pruebe de nuevo |
| "Puerto 8080 en uso" | Cierre programas que usen el puerto, o reinicie la máquina y pruebe |
| La página no abre | Verifique que el paso "Verificar que funciona" respondió `200`; si no, mire los logs: `docker compose -f docker-compose.prod.yml logs inventario` |
| Se olvidó la contraseña de admin | Use el secreto de recuperación guardado en la instalación (Administración → Mantenimiento o la pantalla de login) |
| "Token de instalación inválido" | El servidor se reinició y generó otro token. Vuelva a leerlo (Paso C2) y péguelo de nuevo |
| La API nueva no arranca | Mire el registro: `docker compose -f api\docker-compose.prod.yml logs api`. Si dice `Invalid configuration`, corrija la variable que nombra en `api\.env` (debajo aparece qué hacer con cada una). La primera línea del error siempre empieza con "El servidor no arrancó:" y dice la causa: configuración, migraciones faltantes (copia incompleta de la carpeta `api`), permisos de `/data`, disco lleno o puerto en uso |
| El lector no escanea | Verifique que el cursor esté en el campo de captura y que el lector esté configurado como teclado USB |

---

## 6. Checklist final

- [ ] La página http://localhost:8080 abre y pide login.
- [ ] Entró con admin.
- [ ] En Inventario aparece **Lector de códigos**.
- [ ] Al escanear un código existente, se agrega al lote.
- [ ] Al escanear FIN, el lote se cierra y se puede Confirmar.
- [ ] Al escanear un código que no existe, el lote queda pendiente y NO abre formularios solo.
- [ ] El icono **Inventario - Detener** existe en el escritorio.
- [ ] Se hizo un backup inicial desde Mantenimiento.

Si todo está marcado, la máquina del cliente quedó configurada.