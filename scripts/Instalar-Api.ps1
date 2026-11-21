# First-time install of the Node API (api/) on Windows + Docker Desktop.
# - Creates api\.env from api\example.txt when missing, with a random SECRETO_FIRMA.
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
  Paso 'Creando api\.env con un SECRETO_FIRMA aleatorio...'
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secreto = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
  $lineas = Get-Content $plantilla | ForEach-Object {
    if ($_ -match '^SECRETO_FIRMA=') { "SECRETO_FIRMA=$secreto" } else { $_ }
  }
  Set-Content -Path $envFile -Value $lineas -Encoding Ascii
  Write-Host '    api\.env creado. No lo comparta ni lo suba a git.' -ForegroundColor Yellow
} else {
  Paso 'api\.env ya existe: se conserva sin cambios.'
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
