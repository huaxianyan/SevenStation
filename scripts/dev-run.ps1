# 起 SevenStation.Core（Seven Station Core）+ Seven Station 桌面客户端。
#
# Usage:
# pwsh -File scripts/dev-run.ps1
# pwsh -File scripts/dev-run.ps1 -SessionDir work\smoke\sessions
# pwsh -File scripts/dev-run.ps1 -Listen http://0.0.0.0:8787 # let other devices on the LAN connect
param(
    [string]$SessionDir = "",
    [string]$Listen = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$serverProject = Join-Path $root "src/SevenStation.Core/SevenStation.Core.csproj"
$desktopProject = Join-Path $root "src/SevenStation.Desktop"
$serverExe = Join-Path $root "src/SevenStation.Core/bin/Debug/net10.0/SevenStation.Core.exe"
$desktopExe = Join-Path $root "src/SevenStation.Desktop/target/debug/SevenStation.exe"
$logDir = Join-Path $env:LOCALAPPDATA "SevenStation/logs"

# Tools installed by rustup are not necessarily on PATH in this session.
$cargoBin = Join-Path $env:USERPROFILE ".cargo/bin"
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }

Get-Process SevenStation, SevenStation.Core -ErrorAction SilentlyContinue | Stop-Process -Force
# Killing the main process leaves WebView2 browser processes holding the cache directory, and the client will not start.
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" |
    Where-Object { $_.CommandLine -like '*SevenStation*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 400

dotnet build $serverProject -v q --nologo
if ($LASTEXITCODE -ne 0) { throw "SevenStation.Core 构建失败" }

Push-Location $desktopProject
try {
    cargo build
    if ($LASTEXITCODE -ne 0) { throw "客户端构建失败" }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
if ($SessionDir) {
    New-Item -ItemType Directory -Force -Path $SessionDir | Out-Null
    $env:PI_CODING_AGENT_SESSION_DIR = $SessionDir
    Write-Host "会话目录：$SessionDir"
}
if ($Listen) { $env:SEVENSTATION_LISTEN = $Listen }
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"

# The Core start address is printed in center.out.log, together with the access token.
Start-Process -FilePath $serverExe -WorkingDirectory (Split-Path $serverExe) `
    -RedirectStandardOutput (Join-Path $logDir "center.out.log") `
    -RedirectStandardError (Join-Path $logDir "center.err.log") | Out-Null

$probe = if ($Listen) { $Listen.Replace("0.0.0.0", "127.0.0.1") } else { "http://127.0.0.1:8787" }
for ($i = 0; $i -lt 60; $i++) {
    try {
        Invoke-WebRequest "$probe/health" -UseBasicParsing -TimeoutSec 2 | Out-Null
        break
    } catch {
        Start-Sleep -Milliseconds 500
    }
}

Start-Process -FilePath $desktopExe -WorkingDirectory $desktopProject `
    -RedirectStandardOutput (Join-Path $logDir "desktop.out.log") `
    -RedirectStandardError (Join-Path $logDir "desktop.err.log") | Out-Null
Write-Host "Seven Station Core：$probe"
# Core moved to the machine-wide directory per D7, development included; the lines below say where to find the token and logs.
$coreHome = Join-Path $env:ProgramData "SevenStation.Core"
Write-Host "令牌：$(Join-Path $coreHome 'token.txt')"
Write-Host "Seven Station Core 日志：$(Join-Path $coreHome 'logs/center.log')"
Write-Host "客户端日志：$logDir"
