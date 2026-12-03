# 把 wwwroot 的改动同步到已安装的 Seven Station Core，然后重启服务。
#
#   pwsh -File scripts/deploy-wwwroot.ps1
#
# 只用于开发时快速验证前端改动：页面是从安装目录的 wwwroot 读的，光改源码看不到效果。
# 正式发布仍然走安装包，不要用这个代替。
#
# 需要管理员权限。重启服务会断开正在连着的客户端。

[CmdletBinding()]
param(
    [string]$Target = "C:\Program Files\SevenStation Core\wwwroot",
    [switch]$SkipRestart
)

$ErrorActionPreference = "Stop"

$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "要以管理员身份运行（Win+X → 终端(管理员)）。"
}

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root "src/SevenStation.Core/wwwroot"

if (-not (Test-Path $source)) { throw "找不到源码目录：$source" }
if (-not (Test-Path $Target)) { throw "找不到安装目录：$Target（Seven Station Core 装了吗？）" }

$copied = 0
Get-ChildItem $source -Recurse -File | ForEach-Object {
    $relative = $_.FullName.Substring($source.Length).TrimStart('\')
    $dest = Join-Path $Target $relative

    $destDir = Split-Path -Parent $dest
    if (-not (Test-Path $destDir)) {
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    }

    $unchanged = (Test-Path $dest) -and
        ((Get-FileHash $_.FullName).Hash -eq (Get-FileHash $dest).Hash)
    if ($unchanged) { return }

    Copy-Item $_.FullName $dest -Force
    Write-Host "更新 $relative"
    $copied++
}

Write-Host ("同步了 {0} 个文件。" -f $copied)

if ($SkipRestart) {
    Write-Host "没有重启服务（-SkipRestart）。改动要重启后才生效。"
}
else {
    Restart-Service SevenStationCore
    Write-Host "服务已重启，页面改动生效。手机上要杀掉 app 再打开（WebView 会缓存旧资源）。"
}
