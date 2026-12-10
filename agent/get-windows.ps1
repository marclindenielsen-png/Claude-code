# Downloads PC Power to C:\pcpower and installs the agent.
# Run in PowerShell as administrator:
#   irm https://raw.githubusercontent.com/marclindenielsen-png/Claude-code/claude/remote-computer-control-529k8n/agent/get-windows.ps1 | iex
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw 'Koer PowerShell som administrator (hoejreklik -> Koer som administrator).' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$branch = 'claude/remote-computer-control-529k8n'
$zipUrl = "https://github.com/marclindenielsen-png/Claude-code/archive/refs/heads/$branch.zip"
$target = 'C:\pcpower'
$tmp    = Join-Path $env:TEMP ('pcpower-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null

Write-Host 'Henter PC Power...'
Invoke-WebRequest -Uri $zipUrl -OutFile "$tmp\pcpower.zip" -UseBasicParsing
Expand-Archive "$tmp\pcpower.zip" -DestinationPath $tmp -Force
$src = Get-ChildItem $tmp -Directory | Select-Object -First 1

# Keep an existing config.json when updating
$oldConfig = Join-Path $target 'agent\config.json'
$keep = if (Test-Path $oldConfig) { Get-Content $oldConfig -Raw } else { $null }
Stop-ScheduledTask -TaskName 'PC Power Agent' -ErrorAction SilentlyContinue
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
Copy-Item $src.FullName $target -Recurse
if ($keep) { [IO.File]::WriteAllText($oldConfig, $keep) }
Remove-Item $tmp -Recurse -Force
Write-Host "OK: Hentet til $target" -ForegroundColor Green

powershell -NoProfile -ExecutionPolicy Bypass -File "$target\agent\install-windows.ps1"
