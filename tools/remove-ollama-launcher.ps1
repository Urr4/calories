<#
.SYNOPSIS
  Entfernt den früher installierten Ollama-Start-Helfer vom Windows-PC.

.DESCRIPTION
  Als Administrator in PowerShell ausführen:
    powershell -ExecutionPolicy Bypass -File tools\remove-ollama-launcher.ps1

  Entfernt: geplante Aufgaben "Ollama Launcher" und "Ollama Tray", den laufenden
  Helfer-Prozess, die URL-Reservierung (Port 11435), die Firewall-Regel
  "Ollama Launcher" und den Ordner %USERPROFILE%\.scripts\ollama.

  Bleibt bewusst bestehen (die App braucht es weiter): Firewall-Regel "Ollama"
  (Port 11434), die Benutzervariable OLLAMA_HOST und Ollama selbst.
  Mit -RemoveOllamaAccess werden Firewall-Regel und OLLAMA_HOST ebenfalls entfernt.
#>
param(
  [int]$Port = 11435,
  [switch]$RemoveOllamaAccess
)

$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$admin = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Keine Administratorrechte. Bitte PowerShell per Rechtsklick -> "Als Administrator ausführen" starten.' }

foreach ($name in 'Ollama Launcher', 'Ollama Tray') {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    Write-Host "Aufgabe entfernt: $name"
  }
}

# Läuft der Helfer noch (PowerShell mit ollama-launcher.ps1), beenden. Ollama selbst bleibt unberührt.
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" |
  Where-Object { $_.CommandLine -like '*ollama-launcher*' -and $_.ProcessId -ne $PID } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
    Write-Host "Helfer-Prozess beendet: $($_.ProcessId)"
  }

netsh http delete urlacl url="http://+:$Port/" 2>$null | Out-Null
Write-Host "URL-Reservierung (Port $Port) entfernt."

$rules = @('Ollama Launcher')
if ($RemoveOllamaAccess) { $rules += 'Ollama' }
foreach ($rule in $rules) {
  $found = Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
  if ($found) {
    $found | Remove-NetFirewallRule
    Write-Host "Firewall-Regel entfernt: $rule"
  }
}

if ($RemoveOllamaAccess) {
  [Environment]::SetEnvironmentVariable('OLLAMA_HOST', $null, 'User')
  Write-Host 'Benutzervariable OLLAMA_HOST entfernt (Ollama danach neu starten).'
}

# Das vom Helfer gestartete "ollama serve" hält die Log-Dateien im Ordner offen: Ollama kurz beenden.
$ollama = Get-Process -Name 'ollama', 'ollama app', 'ollama_llama_server' -ErrorAction SilentlyContinue
if ($ollama) {
  $ollama | Stop-Process -Force
  Write-Host 'Ollama beendet (wegen gesperrter Log-Dateien); danach normal neu starten (Startmenü/Tray).'
  Start-Sleep -Seconds 2
}

$dir = Join-Path $env:USERPROFILE '.scripts\ollama'
if (Test-Path $dir) {
  try {
    Remove-Item -Recurse -Force $dir
    Write-Host "Ordner gelöscht: $dir"
  } catch {
    Write-Warning "Ordner konnte nicht vollständig gelöscht werden ($($_.Exception.Message)). Nach einem Neustart des PCs von Hand löschen: $dir"
  }
}

Write-Host 'Fertig. Der Ollama-Start-Helfer ist entfernt.'
