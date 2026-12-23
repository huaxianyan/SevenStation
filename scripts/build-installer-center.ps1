# 打 Seven Station Core 的安装程序：一个 MSI，装文件、注册服务、开机自启。
#
# Usage:
#   powershell -File scripts/build-installer-center.ps1              # publish + package
#   powershell -File scripts/build-installer-center.ps1 -SkipPublish  # reuse existing publish output
#
# Output: dist/SevenStationCore-Setup-<version>.exe and the same-named .sha256
param(
    [switch]$SkipPublish
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"
$project = Join-Path $root "src/SevenStation.Core/SevenStation.Core.csproj"
$installer = Join-Path $root "installer/center/SevenStation.Core.wxs"
$publish = Join-Path $root "src/SevenStation.Core/bin/Release/net10.0/win-x64/publish"
$controlProject = Join-Path $root "src/SevenStation.Control"
$controlExe = Join-Path $controlProject "target/release/sevenstation-control.exe"
$assets = Join-Path $root "installer/assets"
# Core ARP icon uses the Control one (light background), the client uses the dark one, so the two are distinguishable side by side.
$iconFile = Join-Path $controlProject "icons/icon.ico"

# A cargo installed by rustup is not necessarily on PATH in this session.
$cargoBin = Join-Path $env:USERPROFILE ".cargo/bin"
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }

# wix is a dotnet global tool; do not assume it is on PATH.
$wix = Join-Path $env:USERPROFILE ".dotnet/tools/wix.exe"
if (-not (Test-Path $wix)) {
    throw "没找到 wix。装一下：dotnet tool install -g wix --version 5.0.2"
}

# The extensions are not part of the tool itself; a fresh machine or CI runner has none of them, and
# `-ext` then fails with WIX0144. Adding them is idempotent, so run it every time.
foreach ($ext in "WixToolset.UI.wixext", "WixToolset.Util.wixext", "WixToolset.BootstrapperApplications.wixext") {
    & $wix extension add -g "$ext/5.0.2" *> $null
    if ($LASTEXITCODE -ne 0) { throw "装不了 WiX 扩展 $ext" }
}

$text = Get-Content -Raw $project
$match = [regex]::Match($text, '<Version>([^<]+)</Version>')
if (-not $match.Success) { throw "找不到版本号：$project" }
$version = $match.Groups[1].Value.Trim()
Write-Host "版本 $version"

# MSI decides "replace the file or not" by file version: when a higher version is already
# at the target it skips the whole component. The number must therefore increase
# monotonically with every build. The old scheme used "seconds % 60000" as the third part,
# which wrapped: 0.4.0 produced 0.4.39632.0, 0.4.1 wrapped to 0.4.11411.0, the exe counted
# as "older" and was not replaced, while the component was recorded as installed - the
# parent directory ended up with no SevenStation.Core.exe at all.
# Now it is year + monthday + hourminute, each part <= 65535, later is always larger, and it
# beats every historic rolling value.
$now = Get-Date
$fileVersion = '0.{0}.{1}.{2}' -f ($now.Year % 100), $now.ToString('MMdd'), $now.ToString('HHmm')

if (-not $SkipPublish) {
    dotnet publish $project -c Release -r win-x64 --self-contained -o $publish -v q --nologo `
        -p:FileVersion=$fileVersion
    if ($LASTEXITCODE -ne 0) { throw "Seven Station Core 发布失败" }
} else {
    # -SkipPublish should only skip a repeated publish, never the version number: reusing a
    # publish from elsewhere (build-release.ps1) carries the csproj <Version> (0.5.24.0), which
    # is lower than the installed date version (0.26.1201.134). MSI then skips the whole
    # component - file and service registration both - which is exactly what happened in 0.5.24.
    $exe = Join-Path $publish 'SevenStation.Core.exe'
    if (-not (Test-Path $exe)) { throw "没有发布输出：$exe" }
    $actual = (Get-Item $exe).VersionInfo.FileVersion
    if ($actual -notmatch '^0\.\d{2}\.\d{4}\.\d{1,4}$') {
        throw "复用的发布产物版本号是 $actual，不是打包用的日期版本。去掉 -SkipPublish 重跑。"
    }
    Write-Host "复用发布产物（文件版本 $actual）"
}

if (-not (Test-Path $publish)) { throw "没有发布输出：$publish" }

# Only *.dll, *.json, wwwroot/** and Agents/** go into the MSI (see CorePayload in the wxs).
# Agents was once missing, so the installed machine had no UI guide, no rule was injected,
# and it looked like "the model does not listen".
foreach ($needed in @('Agents\pi-guidance.md', 'Agents\sevenstation-guard.js')) {
    if (-not (Test-Path (Join-Path $publish $needed))) { throw "发布输出里缺 $needed（检查 csproj 的 Content 项）" }
}

# Control ships in the same package as Core (DECISIONS D9), so it is built here too.
Push-Location $controlProject
try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) { throw "Seven Station Control 构建失败" }
} finally {
    Pop-Location
}

if (-not (Test-Path $controlExe)) { throw "没有 Seven Station Control 产物：$controlExe" }
if (-not (Test-Path (Join-Path $assets "banner.bmp"))) {
    throw "没有安装画面位图，先跑 python design/make-installer-art.py"
}

New-Item -ItemType Directory -Force -Path $dist | Out-Null
# The MSI is now only a payload inside the exe: Explorer gives .msi the system-wide icon and
# a custom ARPPRODUCTICON does not change the file icon (tried: two msi files extracted
# pixel-identical), so a setup.exe wraps it.
$msiDir = Join-Path $root "work/msi"
New-Item -ItemType Directory -Force -Path $msiDir | Out-Null
$license = Join-Path $root "installer/license.rtf"
$name = "SevenStationCore-win-x64-$version"
$msi = Join-Path $msiDir "$name.msi"
Remove-Item $msi -Force -ErrorAction SilentlyContinue
Remove-Item "$msi.wixpdb" -Force -ErrorAction SilentlyContinue

$setup = "SevenStationCore-Setup-$version"
$setupExe = Join-Path $dist "$setup.exe"
Remove-Item $setupExe -Force -ErrorAction SilentlyContinue
Remove-Item "$setupExe.sha256" -Force -ErrorAction SilentlyContinue

# dist keeps only the current version: older installers sitting next to it make it easy to click the wrong one.
Get-ChildItem $dist -File | Where-Object {
    $_.Name -match '^SevenStation.*\.(msi|wixpdb|exe|sha256)$' -and $_.Name -notlike "*$version*"
} | Remove-Item -Force -ErrorAction SilentlyContinue

Push-Location (Split-Path -Parent $installer)
try {
    & $wix build (Split-Path -Leaf $installer) -arch x64 -culture zh-cn -o $msi `
        -ext WixToolset.UI.wixext `
        -ext WixToolset.Util.wixext `
        -d "Version=$version" -d "PublishDir=$publish" -d "LicenseRtf=$license" `
        -d "AssetsDir=$assets" -d "IconFile=$iconFile" -d "ControlExe=$controlExe"
    if ($LASTEXITCODE -ne 0) { throw "打包失败" }
} finally {
    Pop-Location
}

Push-Location (Split-Path -Parent $installer)
try {
    & $wix build Bundle.wxs -arch x64 -o $setupExe `
        -ext WixToolset.BootstrapperApplications.wixext `
        -d "Version=$version" -d "IconFile=$iconFile" -d "MsiPath=$msi" -d "AssetsDir=$assets" `
        -d "LocalizationFile=$root/installer/zh-cn.wxl"
    if ($LASTEXITCODE -ne 0) { throw "打 exe 失败" }
} finally {
    Pop-Location
}
# wix leaves a .wixpdb debug symbol next to the exe; keep it out of the release surface.
Remove-Item ([System.IO.Path]::ChangeExtension($setupExe, '.wixpdb')) -Force -ErrorAction SilentlyContinue

# Same idea as zipping: hash it ourselves instead of relying on Get-FileHash (missing from 5.1 on this machine).
$sha = [System.Security.Cryptography.SHA256]::Create()
$stream = [System.IO.File]::OpenRead($setupExe)
try {
    $hash = ([System.BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant()
} finally {
    $stream.Dispose()
    $sha.Dispose()
}
[System.IO.File]::WriteAllText("$setupExe.sha256", "$hash $setup.exe`n")

$sizeMb = [math]::Round((Get-Item $setupExe).Length / 1MB, 1)
Write-Host "$setup.exe $sizeMb MB $($hash.Substring(0, 16))…"
Write-Host "产物在 $dist（MSI 在 $msiDir，只作中间产物）"
