<#
.SYNOPSIS
  Kleiner Start-Helfer für Ollama auf dem Windows-PC (für die calories-App).

.DESCRIPTION
  Läuft dauerhaft (Aufgabenplanung, "Beim Systemstart") und stellt im lokalen
  Netz zwei Endpunkte bereit:
    GET  /status  -> {"ollamaRunning":true|false}   (zeigt der App, dass der PC an ist)
    POST /stop    -> beendet Ollama (gibt RAM/VRAM frei, z. B. zum Spielen; Bearer-Token)
    POST /start   -> startet "ollama serve", falls es nicht läuft
                     (Header "Authorization: Bearer <Token>" erforderlich)
  Es wird ausschließlich "ollama serve" gestartet bzw. Ollama beendet, keine frei wählbaren Befehle.
  Beim Start des Helfers wird Ollama ebenfalls gestartet, falls es nicht läuft.

  Das Token steht in der Datei ollama-launcher.token neben dem Skript
  (oder in der Umgebungsvariable OLLAMA_LAUNCHER_TOKEN) und muss in der App
  unter Einstellungen -> Ollama eingetragen werden.

  Einmalig (als Administrator):
    netsh http add urlacl url=http://+:11435/ user=<DEIN-BENUTZER>
    New-NetFirewallRule -DisplayName "Ollama Launcher" -Direction Inbound -Protocol TCP `
      -LocalPort 11435 -RemoteAddress LocalSubnet -Action Allow
#>
param(
  [int]$Port = 11435,
  [string]$OllamaUrl = 'http://127.0.0.1:11434'
)

$ErrorActionPreference = 'Stop'

$token = $env:OLLAMA_LAUNCHER_TOKEN
if (-not $token) {
  $tokenFile = Join-Path $PSScriptRoot 'ollama-launcher.token'
  if (Test-Path $tokenFile) { $token = (Get-Content $tokenFile -Raw).Trim() }
}
if (-not $token -or $token.Length -lt 16) {
  throw 'Kein Token (mindestens 16 Zeichen): Datei ollama-launcher.token anlegen oder OLLAMA_LAUNCHER_TOKEN setzen.'
}

$logFile = Join-Path $PSScriptRoot 'ollama-launcher.log'
function Write-Log([string]$msg) {
  try {
    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 200KB) { Remove-Item $logFile -Force }
    Add-Content -Path $logFile -Value "$(Get-Date -Format s) $msg"
  } catch { }
}

function Test-Ollama {
  try {
    $null = Invoke-WebRequest -Uri "$OllamaUrl/api/tags" -UseBasicParsing -TimeoutSec 2
    return $true
  } catch { return $false }
}

function Start-Ollama {
  if (Test-Ollama) { return }
  # Ist jemand am PC angemeldet, startet die Aufgabe "Ollama Tray" die Ollama-App in dessen Sitzung
  # (Tray-Symbol wie beim Start von Hand; "Quit" im Tray beendet dann alles).
  if ((Get-Process -Name explorer -ErrorAction SilentlyContinue) -and (Get-ScheduledTask -TaskName 'Ollama Tray' -ErrorAction SilentlyContinue)) {
    Write-Log 'starte Ollama-Tray-App über Aufgabe "Ollama Tray"'
    Start-ScheduledTask -TaskName 'Ollama Tray'
    for ($i = 0; $i -lt 15 -and -not (Test-Ollama); $i++) { Start-Sleep -Seconds 1 }
    Write-Log "Tray-App gestartet, antwortet: $(Test-Ollama)"
    if (Test-Ollama) { return }
  }
  $exe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
  if (-not $exe) { $exe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
  if (-not (Test-Path $exe)) { throw "ollama.exe nicht gefunden ($exe)" }
  # Erreichbar im Netzwerk (nicht nur localhost).
  $env:OLLAMA_HOST = '0.0.0.0'
  Write-Log "starte $exe serve"
  $p = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru `
    -RedirectStandardError (Join-Path $PSScriptRoot 'ollama-serve.err.log') `
    -RedirectStandardOutput (Join-Path $PSScriptRoot 'ollama-serve.out.log')
  Start-Sleep -Seconds 3
  Write-Log "ollama pid $($p.Id), beendet: $($p.HasExited), antwortet: $(Test-Ollama)"
}

function Stop-Ollama {
  # Tray-App und Server samt Modell-Runnern beenden (gibt RAM/VRAM frei).
  $names = 'ollama app', 'ollama', 'ollama_llama_server'
  $procs = Get-Process -Name $names -ErrorAction SilentlyContinue
  Write-Log "beende Ollama: $(($procs | ForEach-Object { $_.ProcessName + ':' + $_.Id }) -join ', ')"
  $procs | Stop-Process -Force -ErrorAction SilentlyContinue
}

# Vergleich ohne Zeitunterschiede.
function Test-Token([string]$given) {
  $a = [Text.Encoding]::UTF8.GetBytes($given)
  $b = [Text.Encoding]::UTF8.GetBytes($token)
  if ($a.Length -ne $b.Length) { return $false }
  $diff = 0
  for ($i = 0; $i -lt $a.Length; $i++) { $diff = $diff -bor ($a[$i] -bxor $b[$i]) }
  return $diff -eq 0
}

function Send-Json($response, [int]$status, $body) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))
  $response.StatusCode = $status
  $response.ContentType = 'application/json'
  $response.OutputStream.Write($bytes, 0, $bytes.Length)
  $response.Close()
}

try { Start-Ollama } catch { Write-Warning "Ollama konnte beim Start nicht gestartet werden: $_"; Write-Log "Start fehlgeschlagen: $_" }

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://+:$Port/")
$listener.Start()
Write-Host "Ollama-Launcher lauscht auf Port $Port"

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath
    if ($req.HttpMethod -eq 'GET' -and $path -eq '/status') {
      Send-Json $ctx.Response 200 @{ ollamaRunning = (Test-Ollama) }
    } elseif ($req.HttpMethod -eq 'POST' -and $path -eq '/start') {
      $auth = $req.Headers['Authorization']
      if (-not $auth -or -not $auth.StartsWith('Bearer ') -or -not (Test-Token $auth.Substring(7))) {
        Send-Json $ctx.Response 401 @{ error = 'unauthorized' }
      } else {
        Start-Ollama
        Send-Json $ctx.Response 202 @{ ok = $true }
      }
    } elseif ($req.HttpMethod -eq 'POST' -and $path -eq '/stop') {
      $auth = $req.Headers['Authorization']
      if (-not $auth -or -not $auth.StartsWith('Bearer ') -or -not (Test-Token $auth.Substring(7))) {
        Send-Json $ctx.Response 401 @{ error = 'unauthorized' }
      } else {
        Stop-Ollama
        Send-Json $ctx.Response 202 @{ ok = $true }
      }
    } else {
      Send-Json $ctx.Response 404 @{ error = 'not found' }
    }
  } catch {
    Write-Warning "Anfrage fehlgeschlagen: $_"
    try { Send-Json $ctx.Response 500 @{ error = 'internal error' } } catch { }
  }
}
