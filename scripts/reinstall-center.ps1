# 清掉所有 Seven Station 的注册（含重复安装留下的条目），再装一份干净的 Seven Station Core。
#
#   pwsh -File scripts/reinstall-center.ps1
#
# 需要管理员权限。数据不删：%ProgramData%\SevenStation.Core 与 %LOCALAPPDATA%\SevenStation 都不动。
# 重复的注册会让 MSI 卡在 MIGRATE（同版本产品抢同一个升级位置），报 1708 直接失败，
# 所以重装之前必须先把它们清干净。

[CmdletBinding()]
param(
    [string]$Package = ""
)

$ErrorActionPreference = "Stop"

$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "要以管理员身份运行（Win+X → 终端(管理员)）。"
}

$root = Split-Path -Parent $PSScriptRoot
if (-not $Package) {
    $Package = Join-Path $root "dist/SevenStationCore-Setup-0.5.27.exe"
}
if (-not (Test-Path $Package)) {
    throw "找不到安装包：$Package"
}

function Get-SevenStationEntries {
    $paths = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"
    )

    foreach ($path in $paths) {
        if (-not (Test-Path $path)) { continue }
        Get-ChildItem $path -ErrorAction SilentlyContinue | ForEach-Object {
            $item = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
            if ($item -and $item.DisplayName -like "*Seven Station*" -and $item.UninstallString) {
                $item
            }
        }
    }
}

function Remove-SevenStation {
    $entries = @(Get-SevenStationEntries)
    if ($entries.Count -eq 0) {
        Write-Host "没有需要卸载的条目。"
        return
    }

    foreach ($entry in $entries) {
        Write-Host ("卸载 {0} {1}" -f $entry.DisplayName, $entry.DisplayVersion)

        if ($entry.UninstallString -match '^MsiExec\.exe\s+(/X\{[^}]+\})') {
            # MSI 入口：交给 msiexec 静默卸载。
            Start-Process msiexec.exe -ArgumentList $Matches[1], '/qn', '/norestart' -Wait -ErrorAction SilentlyContinue
        }
        elseif ($entry.UninstallString -match '^"([^"]+)"\s*(.*)$') {
            # Burn bundle 入口：路径带空格，参数必须单独传，不能拼进字符串。
            Start-Process $Matches[1] -ArgumentList '/uninstall', '/quiet', '/norestart' -Wait -ErrorAction SilentlyContinue
        }
    }
}

function Show-State {
    Write-Host ""
    Write-Host "=== 剩余注册项（应为空）==="
    $left = @(Get-SevenStationEntries)
    if ($left.Count -eq 0) {
        Write-Host "无"
    }
    else {
        $left | ForEach-Object { Write-Host ("  {0} {1}" -f $_.DisplayName, $_.DisplayVersion) }
    }

    Write-Host "=== 安装目录（应为 False）==="
    foreach ($dir in "C:\Program Files\SevenStation Core", "C:\Program Files\SevenStation") {
        Write-Host ("  {0} -> {1}" -f $dir, (Test-Path $dir))
    }

    Write-Host "=== 服务 ==="
    $service = Get-Service SevenStationCore -ErrorAction SilentlyContinue
    if ($service) { Write-Host ("  {0}" -f $service.Status) } else { Write-Host "  不存在" }
}

Write-Host "== 1/3 卸载现有条目 =="
Remove-SevenStation

# MSI 的静默卸载是异步收尾的，给它一点时间落盘。
Start-Sleep -Seconds 3

Write-Host ""
Write-Host "== 2/3 安装 =="
Write-Host $Package
$install = Start-Process $Package -ArgumentList '/install', '/passive', '/norestart' -Wait -PassThru
Write-Host ("安装程序退出码：{0}" -f $install.ExitCode)

Write-Host ""
Write-Host "== 3/3 结果 =="
Show-State

Write-Host ""
Write-Host "=== 执行代理的登录任务 ==="
# schtasks reports a missing task on stderr while ErrorActionPreference is Stop, which would throw
# here and abort the script before the summary is read. Treat it as a plain command.
$previous = $ErrorActionPreference
$ErrorActionPreference = "Continue"
schtasks /query /tn "SevenStation Core Runner" /fo LIST *> $null
$taskExists = $LASTEXITCODE -eq 0
$ErrorActionPreference = $previous

if ($taskExists) {
    Write-Host "  已建好"
}
else {
    Write-Host "  还没建出来（服务起来后 8 秒内会自己建，稍等再看一次）"
}

if ($install.ExitCode -ne 0 -and $install.ExitCode -ne 3010) {
    Write-Host ""
    Write-Host "安装失败。查看 %TEMP%\Seven_Station_Core_*.log 的最后几行。"
    exit $install.ExitCode
}
