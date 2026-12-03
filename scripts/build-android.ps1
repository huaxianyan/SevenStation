# Builds the signed release APK and puts it in dist/ next to the desktop packages.
#
#   pwsh -File scripts/build-android.ps1
#
# Output: dist/SevenStation-Android-<version>.apk and a same-named .sha256.
# The version must match Seven Station Core; the signing key must match the published one, or the
# update will refuse to install over an existing copy.

param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$android = Join-Path $root "src/SevenStation.Android"
$dist = Join-Path $root "dist"

$env:ANDROID_HOME = "C:\Users\7inaBranford\scoop\apps\android-clt\current"
$env:JAVA_HOME = "C:\Users\7inaBranford\scoop\apps\temurin17-jdk\current"

# --- version ----------------------------------------------------------------
function Read-CoreVersion {
    $text = Get-Content (Join-Path $root "src/SevenStation.Core/SevenStation.Core.csproj") -Raw
    $match = [regex]::Match($text, '<Version>([^<]+)</Version>')
    if (-not $match.Success) { throw "Seven Station Core 的 csproj 里没有 <Version>" }
    return $match.Groups[1].Value.Trim()
}

function Read-AndroidVersion {
    $text = Get-Content (Join-Path $android "app/build.gradle.kts") -Raw
    $match = [regex]::Match($text, 'versionName\s*=\s*"([^"]+)"')
    if (-not $match.Success) { throw "build.gradle.kts 里没有 versionName" }
    return $match.Groups[1].Value.Trim()
}

$coreVersion = Read-CoreVersion
$androidVersion = Read-AndroidVersion
if ($coreVersion -ne $androidVersion) {
    throw "版本号不一致：Seven Station Core $coreVersion / Android $androidVersion"
}

Write-Host "版本 $androidVersion"

# --- signing ----------------------------------------------------------------
$keystoreProps = Join-Path $env:USERPROFILE ".android/signing/SevenStation/keystore.properties"
if (-not (Test-Path $keystoreProps)) {
    throw "找不到签名配置 $keystoreProps（备份在 \\Siren\homes\NeKo7inA\Dev\Android Signing\SevenStation）"
}

# The certificate the published packages are signed with; a different key cannot update them.
$expected = "DBE111D3F8E18C30CDD87FBCF6028A279742567AD87D237C0A5FB23BEE6F51DA"

# --- build ------------------------------------------------------------------
if (-not $SkipBuild) {
    Push-Location $android
    try {
        & (Join-Path $android "gradlew.bat") assembleRelease --no-daemon
        if ($LASTEXITCODE -ne 0) { throw "gradlew assembleRelease 失败" }
    }
    finally {
        Pop-Location
    }
}

$apk = Join-Path $android "app/build/outputs/apk/release/app-release.apk"
if (-not (Test-Path $apk)) {
    throw "没有产物 $apk"
}

# --- verify the signature ---------------------------------------------------
$buildTools = Get-ChildItem (Join-Path $env:ANDROID_HOME "build-tools") -Directory |
    Sort-Object Name -Descending | Select-Object -First 1
$apksigner = Join-Path $buildTools.FullName "apksigner.bat"
$certLine = & $apksigner verify --print-certs $apk | Select-String "SHA-256 digest" | Select-Object -First 1
# Only the part after the label is the fingerprint; the label itself contains hex letters.
$actual = (($certLine.ToString() -split "digest:")[1] -replace "[^0-9A-Fa-f]", "")
if ($actual.ToUpperInvariant() -ne $expected) {
    throw "签名指纹不对：$actual（应为 $expected）——这不是发布用的密钥，装上去覆盖不了已发布版本"
}
Write-Host "签名指纹正确"

# --- publish ----------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$name = "SevenStation-Android-$androidVersion.apk"
$out = Join-Path $dist $name

Remove-Item $out -Force -ErrorAction SilentlyContinue
Remove-Item "$out.sha256" -Force -ErrorAction SilentlyContinue
Copy-Item $apk $out

$hash = (Get-FileHash -Path $out -Algorithm SHA256).Hash.ToLowerInvariant()
# sha256sum format, so `sha256sum -c` works on the other side too.
Set-Content -Path "$out.sha256" -Value "$hash  $name" -Encoding ASCII

$size = [math]::Round((Get-Item $out).Length / 1MB, 1)
Write-Host "$out ($size MB)"
Write-Host "sha256 $hash"
