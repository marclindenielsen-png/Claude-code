# Installerer PC Power agenten så den starter automatisk når Windows starter.
# Kør i PowerShell som administrator:  powershell -ExecutionPolicy Bypass -File install-windows.ps1
$ErrorActionPreference = 'Stop'

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js er ikke installeret. Hent det fra https://nodejs.org (LTS) og prøv igen.' }

$agentDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$agentJs  = Join-Path $agentDir 'agent.js'
$config   = Join-Path $agentDir 'config.json'
if (-not (Test-Path $config)) { throw "Mangler $config - kopier config.example.json til config.json og udfyld token." }

$port = (Get-Content $config | ConvertFrom-Json).port
if (-not $port) { $port = 8765 }

# Opret planlagt opgave der kører ved opstart som SYSTEM (så den virker før nogen logger ind)
$action    = New-ScheduledTaskAction -Execute $node -Argument "`"$agentJs`"" -WorkingDirectory $agentDir
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
              -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName 'PC Power Agent' -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

# Tillad agentens port i firewallen (kun privat netværk)
Get-NetFirewallRule -DisplayName 'PC Power Agent' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'PC Power Agent' -Direction Inbound -Protocol TCP -LocalPort $port `
  -Action Allow -Profile Private | Out-Null

Start-ScheduledTask -TaskName 'PC Power Agent'
Write-Host "✓ PC Power agent installeret og startet på port $port" -ForegroundColor Green
Write-Host ''
Write-Host 'Din MAC-adresse (brug den kablede "Ethernet"-adapter i relay-config):'
Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Format-Table Name, MacAddress, LinkSpeed -AutoSize
