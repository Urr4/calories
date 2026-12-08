<#
.SYNOPSIS
  Installiert den Ollama-Start-Helfer (ollama-launcher.ps1) auf dem Windows-PC.

.DESCRIPTION
  Als Administrator in PowerShell ausführen. Das Skript
    1. holt ollama-launcher.ps1 aus dem GitHub-Repo (git clone, benötigt git und
       Zugriff auf das Repo; liegt dieses Skript schon in einem Checkout, wird
       die Datei von dort kopiert),
    2. legt sie in $env:USERPROFILE\.scripts\ollama ab,
    3. erzeugt ollama-launcher.token mit einem zufälligen Token (bleibt bei
       erneutem Lauf erhalten, außer mit -NewToken),
    4. richtet urlacl und Firewall-Regel (nur lokales Netz) ein,
    5. trägt die Aufgabe "Ollama Launcher" (Beim Systemstart) ein und startet sie,
    6. zeigt das Token an (in der App unter Ollama -> Start-Helfer Token eintragen).

  Die Aufgabe läuft unter deinem Benutzer, damit Ollama deine Modelle findet.
  Dafür wird einmalig dein Windows-Passwort abgefragt (wird nicht gespeichert,
  nur an die Aufgabenplanung übergeben).
#>
param(
  [string]$Repo = 'git@urr4.com:Urr4/calories.git',
  [string]$Branch = 'main',
  [int]$Port = 11435,
  [switch]$NewToken
)

$ErrorActionPreference = 'Stop'

Write-Host 'install-ollama-launcher v10'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$admin = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Keine Administratorrechte (Benutzer: $($identity.Name)). Bitte PowerShell per Rechtsklick -> 'Als Administrator ausführen' starten und prüfen, dass die Titelleiste mit 'Administrator:' beginnt." }

$target = Join-Path $env:USERPROFILE '.scripts\ollama'
$script = Join-Path $target 'ollama-launcher.ps1'
$tokenFile = Join-Path $target 'ollama-launcher.token'
$taskName = 'Ollama Launcher'
New-Item -ItemType Directory -Force -Path $target | Out-Null

# 1./2. Skript besorgen und ablegen
$local = Join-Path $PSScriptRoot 'ollama-launcher.ps1'
if (Test-Path $local) {
  Copy-Item $local $script -Force
} else {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'git ist nicht installiert.' }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("calories-" + [guid]::NewGuid())
  try {
    git clone --depth 1 --branch $Branch $Repo $tmp
    if ($LASTEXITCODE -ne 0) { throw "git clone fehlgeschlagen ($Repo). Tipp: Skript aus dem Checkout starten (tools\ollama-launcher.ps1 liegt dann daneben) oder -Repo mit https-URL angeben." }
    Copy-Item (Join-Path $tmp 'tools\ollama-launcher.ps1') $script -Force
  } finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  }
}

# 3. Token (nur der eigene Benutzer darf die Datei lesen)
if ($NewToken -or -not (Test-Path $tokenFile)) {
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $generated = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', 'A').Replace('/', 'B')
  Set-Content -Path $tokenFile -Value $generated -NoNewline
  icacls $tokenFile /inheritance:r /grant:r "${env:USERNAME}:(R,W)" | Out-Null
}
$token = (Get-Content $tokenFile -Raw).Trim()

# 4. Reservierung für den HTTP-Listener und Firewall (nur lokales Netz)
netsh http delete urlacl url="http://+:$Port/" 2>$null | Out-Null
netsh http add urlacl url="http://+:$Port/" user="$env:USERDOMAIN\$env:USERNAME" | Out-Null
foreach ($rule in @(@('Ollama Launcher', $Port), @('Ollama', 11434))) {
  Get-NetFirewallRule -DisplayName $rule[0] -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $rule[0] -Direction Inbound -Protocol TCP -LocalPort $rule[1] `
    -RemoteAddress LocalSubnet -Action Allow | Out-Null
}

# Die Ollama-Tray-App bindet sonst nur an localhost und ist vom Pi aus nicht erreichbar.
[Environment]::SetEnvironmentVariable('OLLAMA_HOST', '0.0.0.0', 'User')

# Laufenden alten Helfer beenden, sonst bleibt die alte Version aktiv (Port 11435 belegt).
Stop-ScheduledTask -TaskName 'Ollama Launcher' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -like '*ollama-launcher.ps1*' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 5. Autostart: bevorzugt beim Systemstart (auch ohne Anmeldung, braucht das Windows-Passwort),
# sonst beim Anmelden (ohne Passwort, z. B. bei PIN-/Microsoft-Konto ohne Kennwort).
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
$mode = $null
$me = "$env:USERDOMAIN\$env:USERNAME"
try {
  # S4U: läuft beim Hochfahren ohne Anmeldung und ohne gespeichertes Passwort (PIN-Konten)
  $principal = New-ScheduledTaskPrincipal -UserId $me -LogonType S4U -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) `
    -Settings $settings -Principal $principal -ErrorAction Stop | Out-Null
  $mode = 'beim Systemstart, ohne Passwort'
} catch {
  Write-Warning "Start beim Systemstart nicht möglich ($($_.Exception.Message)); verwende Start bei Anmeldung."
  Register-ScheduledTask -TaskName $taskName -Action $action `
    -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $me) -Settings $settings `
    -User $me -RunLevel Limited -ErrorAction Stop | Out-Null
  $mode = 'bei Anmeldung (PC muss angemeldet sein)'
}

# Zweite Aufgabe (ohne Zeitplan, nur auf Abruf): startet die Ollama-Tray-App in der Sitzung des angemeldeten Benutzers.
$trayName = 'Ollama Tray'
$trayExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe'
Unregister-ScheduledTask -TaskName $trayName -Confirm:$false -ErrorAction SilentlyContinue
if (Test-Path $trayExe) {
  $trayCmd = "`$env:OLLAMA_HOST = '0.0.0.0'; Start-Process -FilePath '$trayExe'"
  $trayAction = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoProfile -WindowStyle Hidden -EncodedCommand ' + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($trayCmd)))
  Register-ScheduledTask -TaskName $trayName -Action $trayAction -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries) `
    -Principal (New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited) -ErrorAction Stop | Out-Null
} else {
  Write-Warning "ollama app.exe nicht gefunden ($trayExe): Ollama wird ohne Tray-Symbol gestartet."
}
Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 3
try { Invoke-RestMethod "http://localhost:$Port/status" | Out-Null; $running = 'läuft' } catch { $running = 'antwortet noch nicht (Get-ScheduledTask "Ollama Launcher" | Get-ScheduledTaskInfo prüfen)' }

# 6. Ergebnis
Write-Host ''
Write-Host "Installiert in:  $target"
Write-Host "Autostart:       Aufgabe '$taskName' ($mode), Helfer $running"
Write-Host "Start-Helfer:    http://$($env:COMPUTERNAME):$Port"
Write-Host ''
Write-Host 'Falls Ollama schon läuft: einmal beenden (Tray-Symbol -> Quit) und neu starten, damit OLLAMA_HOST=0.0.0.0 gilt.'
Write-Host 'Token (in der App unter Ollama -> Start-Helfer Token eintragen):' -ForegroundColor Yellow
Write-Host $token -ForegroundColor Green
