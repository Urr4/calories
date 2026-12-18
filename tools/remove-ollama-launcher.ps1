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
Write-Host 'remove-ollama-launcher v3'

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

# Das vom Helfer gestartete "ollama serve" (und dessen Eltern-Prozess) hält die Log-Dateien offen.
$dir = Join-Path $env:USERPROFILE '.scripts\ollama'
$holders = @(Get-CimInstance Win32_Process | Where-Object {
  $_.ProcessId -ne $PID -and (
    $_.Name -like 'ollama*' -or
    $_.CommandLine -like '*.scripts\ollama*' -or
    $_.ExecutablePath -like '*\Ollama\*')
})
foreach ($p in $holders) {
  Write-Host "Beende Prozess $($p.ProcessId) ($($p.Name))"
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
}
if ($holders) { Start-Sleep -Seconds 3 }

if (Test-Path $dir) {
  for ($i = 1; $i -le 5 -and (Test-Path $dir); $i++) {
    Get-ChildItem -Path $dir -Recurse -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $dir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $dir) { Start-Sleep -Seconds 2 }
  }
  if (Test-Path $dir) {
    Write-Warning "Ordner konnte nicht vollständig gelöscht werden. PC neu starten und dann von Hand löschen: $dir"
    Get-ChildItem -Path $dir -Recurse -Force | ForEach-Object { Write-Host "  übrig: $($_.FullName)" }
  } else {
    Write-Host "Ordner gelöscht: $dir"
  }
}
if ($holders) { Write-Host 'Ollama wurde beendet; bitte normal neu starten (Startmenü/Tray).' }

Write-Host 'Fertig. Der Ollama-Start-Helfer ist entfernt.'
