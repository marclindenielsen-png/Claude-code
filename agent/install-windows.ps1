# Installerer PC Power agenten så den starter automatisk når Windows starter.
# Kør i PowerShell som administrator:  powershell -ExecutionPolicy Bypass -File install-windows.ps1
$ErrorActionPreference = 'Stop'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw 'Kør PowerShell som administrator (højreklik -> Kør som administrator).' }

# Find Node.js; installer den med winget hvis den mangler
function Find-Node {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $p = Join-Path $env:ProgramFiles 'nodejs\node.exe'
  if (Test-Path $p) { return $p }
  return $null
}
$node = Find-Node
if (-not $node) {
  Write-Host 'Node.js mangler – installerer den (tager et par minutter)...' -ForegroundColor Yellow
  winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  $node = Find-Node
  if (-not $node) { throw 'Node.js kunne ikke installeres automatisk. Hent det fra https://nodejs.org (LTS) og kør scriptet igen.' }
}
Write-Host "✓ Node.js: $node" -ForegroundColor Green

$agentDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$agentJs  = Join-Path $agentDir 'agent.js'
$config   = Join-Path $agentDir 'config.json'

# Opret config.json hvis den mangler
if (-not (Test-Path $config)) {
  Write-Host ''
  Write-Host 'Find koderne på den gamle telefon i Termux med:  cat ~/pcpower/relay/config.json' -ForegroundColor Cyan
  do {
    $token = (Read-Host 'Kode til computerens agent ("agentToken")').Trim()
    if ($token.Length -lt 16) { Write-Host 'Koden skal være mindst 16 tegn – prøv igen.' -ForegroundColor Red }
  } while ($token.Length -lt 16)
  $relayIp = (Read-Host 'IP-adresse på den gamle telefon (fx 192.168.1.84)').Trim()
  $cfg = [ordered]@{ port = 8765; token = $token; allowedIps = @() }
  if ($relayIp) { $cfg.allowedIps = @($relayIp) }
  # Skriv UTF-8 uden BOM
  [IO.File]::WriteAllText($config, ($cfg | ConvertTo-Json))
  Write-Host "✓ Gemt i $config" -ForegroundColor Green
}

$cfgObj = Get-Content $config -Raw | ConvertFrom-Json
$port = if ($cfgObj.port) { [int]$cfgObj.port } else { 8765 }
$remote = if ($cfgObj.allowedIps -and @($cfgObj.allowedIps).Count) { @($cfgObj.allowedIps) } else { @('LocalSubnet') }

# Planlagt opgave der kører ved opstart som SYSTEM (virker før nogen logger ind)
$action    = New-ScheduledTaskAction -Execute $node -Argument "`"$agentJs`"" -WorkingDirectory $agentDir
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
              -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Stop-ScheduledTask -TaskName 'PC Power Agent' -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName 'PC Power Agent' -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

# Firewall: tillad agentens port, men kun fra relay-telefonen (eller det lokale net)
Get-NetFirewallRule -DisplayName 'PC Power Agent' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'PC Power Agent' -Direction Inbound -Protocol TCP -LocalPort $port `
  -RemoteAddress $remote -Action Allow -Profile Any | Out-Null

Start-ScheduledTask -TaskName 'PC Power Agent'
Start-Sleep -Seconds 3

# Selvtest
try {
  $r = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -Headers @{ Authorization = "Bearer $($cfgObj.token)" } -TimeoutSec 5
  Write-Host ''
  Write-Host "✓ PC Power agent kører på port $port ($($r.hostname))" -ForegroundColor Green
  Write-Host '  Åbn appen på telefonen – computeren skulle nu stå som "Tændt".' -ForegroundColor Green
} catch {
  Write-Host ''
  Write-Host "✗ Agenten svarer ikke endnu: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  Tjek "PC Power Agent" i Opgavestyring (Task Scheduler), eller send en skærmdump.' -ForegroundColor Red
}

Write-Host ''
Write-Host 'Husk Wake-on-LAN: se "Slå Wake-on-LAN til" i README.md.'
