# First-time install of the Node API (api/) on Windows + Docker Desktop.
# - Creates api\.env from api\example.txt when missing (local settings; no secrets written).
#   The signing secret (SECRETO_FIRMA) is NOT written here: the API generates it on first start
#   and keeps it in the data volume (/data/.secreto-firma, mode 0600), so it never sits in a
#   plain-text file next to the program or in a copy of the folder.
# - Builds and starts the container (no automatic restart: restart "no").
# - Waits until the API answers and, if installation is pending, prints the install token.
# Safe to run again: it never overwrites an existing api\.env.
# ASCII only on purpose: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param(
  [int]$EsperaSegundos = 180,
  [switch]$SinNavegador
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$api = Join-Path $root 'api'
$compose = Join-Path $api 'docker-compose.prod.yml'
$envFile = Join-Path $api '.env'
$plantilla = Join-Path $api 'example.txt'

function Paso($texto) { Write-Host "==> $texto" -ForegroundColor Cyan }

Paso 'Verificando Docker...'
docker version --format '{{.Server.Version}}' | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw 'Docker no responde. Abra Docker Desktop, espere "Engine running" y ejecute este script de nuevo.'
}

if (-not (Test-Path $envFile)) {
  Paso 'Creando api\.env a partir de api\example.txt...'
  Copy-Item -Path $plantilla -Destination $envFile
  Write-Host '    api\.env creado. La clave de firma la genera el servidor en el volumen de datos.' -ForegroundColor Yellow
} else {
  Paso 'api\.env ya existe: se conserva sin cambios.'
  if (Select-String -Path $envFile -Pattern '^\s*SECRETO_FIRMA\s*=\s*\S' -Quiet) {
    Write-Host '    api\.env define SECRETO_FIRMA: se sigue usando ese valor. Si borra la linea, el servidor' -ForegroundColor Yellow
    Write-Host '    genera su propia clave (las sesiones siguen; los enlaces de fotos se renuevan).' -ForegroundColor Yellow
  }
}

Paso 'Construyendo y levantando la aplicacion (la primera vez tarda varios minutos)...'
docker compose -f $compose up --build -d
if ($LASTEXITCODE -ne 0) {
  throw "Fallo docker compose. Revise el registro con: docker compose -f `"$compose`" logs api"
}

Paso 'Esperando a que la aplicacion responda en http://127.0.0.1:8080 ...'
$estado = $null
$limite = (Get-Date).AddSeconds($EsperaSegundos)
while ((Get-Date) -lt $limite) {
  try {
    $estado = Invoke-RestMethod -UseBasicParsing -TimeoutSec 5 -Uri 'http://127.0.0.1:8080/api/instalacion/estado'
    break
  } catch {
    Start-Sleep -Seconds 3
  }
}
if ($null -eq $estado) {
  Write-Host 'La aplicacion no respondio a tiempo. Ultimas lineas del registro:' -ForegroundColor Red
  docker compose -f $compose logs --tail 40 api
  throw 'Revise el mensaje "Invalid configuration" o el error anterior y corrija api\.env.'
}

if ($estado.pendiente) {
  $token = (docker compose -f $compose exec -T api cat /data/install-token | Out-String).Trim()
  Write-Host ''
  Write-Host 'Instalacion pendiente. Copie este token de instalacion:' -ForegroundColor Green
  Write-Host ''
  Write-Host "    $token" -ForegroundColor White
  Write-Host ''
  Write-Host 'Peguelo en la pantalla "Instalacion inicial". Si el servidor se reinicia antes de'
  Write-Host 'completar la instalacion, el token cambia: ejecute este script otra vez para verlo.'
} else {
  Write-Host 'La instalacion ya estaba completada: entre con su usuario.' -ForegroundColor Green
}

if (-not $SinNavegador) { Start-Process 'http://127.0.0.1:8080' }
