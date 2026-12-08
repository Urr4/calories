# Prüft auf dem Windows-PC, warum der Pi Ollama/den Start-Helfer nicht erreicht.
# Aufruf (PowerShell): powershell -ExecutionPolicy Bypass -File .\debug-ollama-pc.ps1
Write-Host '== Aufgabe "Ollama Launcher"'
Get-ScheduledTask 'Ollama Launcher' -ErrorAction SilentlyContinue | Get-ScheduledTaskInfo |
  Format-List LastRunTime, LastTaskResult, NextRunTime   # 267009 = läuft
if (-not (Get-ScheduledTask 'Ollama Launcher' -ErrorAction SilentlyContinue)) { Write-Host 'FEHLT -> install-ollama-launcher.ps1 ausführen' }

Write-Host '== Lauschende Ports (muss 0.0.0.0 sein, nicht 127.0.0.1)'
Get-NetTCPConnection -LocalPort 11434, 11435 -State Listen -ErrorAction SilentlyContinue |
  Format-Table LocalAddress, LocalPort, OwningProcess
if (-not (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue)) { Write-Host 'Port 11435: Helfer läuft nicht' }
if (-not (Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue)) { Write-Host 'Port 11434: Ollama läuft nicht' }

Write-Host '== Firewall-Regeln'
$rules = Get-NetFirewallRule -DisplayName 'Ollama*' -ErrorAction SilentlyContinue
if ($rules) { $rules | Format-Table DisplayName, Enabled, Direction, Action } else { Write-Host 'FEHLEN -> Installer ausführen (Admin)' }

Write-Host '== Helfer lokal'
try { Invoke-RestMethod http://localhost:11435/status | ConvertTo-Json -Compress } catch { Write-Host "keine Antwort: $($_.Exception.Message)" }

Write-Host '== OLLAMA_HOST (Benutzer)'
[Environment]::GetEnvironmentVariable('OLLAMA_HOST', 'User')

Write-Host '== Netzwerkprofil (Öffentlich blockt eingehend stärker)'
Get-NetConnectionProfile | Format-Table Name, NetworkCategory, InterfaceAlias
