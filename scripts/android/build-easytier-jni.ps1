# Builds libeasytier_android_jni.so + libeasytier_ffi.so for arm64-v8a and drops them
# into the Android app's jniLibs.
#
# Everything here was learned the hard way; see docs/research/easytier-build.md.
# Requires: rustup (stable), a JDK-free toolchain only, and network for the first run.
#
#   pwsh -File scripts/android/build-easytier-jni.ps1
#   pwsh -File scripts/android/build-easytier-jni.ps1 -Clean     # wipe target/ and rebuild

param(
    [switch]$Clean,
    [string]$Version = "v2.6.4"
)

$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$work = Join-Path $repo "work\easytier-src"
$jniLibs = Join-Path $repo "src\SevenStation.Android\app\src\main\jniLibs\arm64-v8a"
$ndkRoot = Join-Path $env:USERPROFILE "scoop\persist\android-clt\ndk\android-ndk-r27c"
$ndkZipUrl = "https://mirrors.cloud.tencent.com/AndroidSDK/android-ndk-r27c-windows.zip"

function Need($name, $path) {
    if (-not (Test-Path $path)) {
        throw "$name not found at $path"
    }
}

# --- rust -------------------------------------------------------------------
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$env:PATH = "$cargoBin;$env:PATH"
# The repo pins an older toolchain; ours is newer and already has the target installed.
$env:RUSTUP_TOOLCHAIN = "stable"

$installed = & rustup target list --installed
if ($installed -notcontains "aarch64-linux-android") {
    Write-Host "adding rust target aarch64-linux-android"
    & rustup target add aarch64-linux-android
}

# --- NDK --------------------------------------------------------------------
if (-not (Test-Path $ndkRoot)) {
    Write-Host "downloading NDK r27c (Google's host is blocked here, Tencent's mirror works)"
    $ndkDir = Split-Path -Parent $ndkRoot
    New-Item -ItemType Directory -Force -Path $ndkDir | Out-Null
    $zip = Join-Path $ndkDir "ndk.zip"
    Invoke-WebRequest -Uri $ndkZipUrl -OutFile $zip
    Expand-Archive -Path $zip -DestinationPath $ndkDir -Force
    Remove-Item $zip
}

$ndkBin = Join-Path $ndkRoot "toolchains\llvm\prebuilt\windows-x86_64\bin"
$sysroot = Join-Path $ndkRoot "toolchains\llvm\prebuilt\windows-x86_64\sysroot"
$clangInc = Join-Path $ndkRoot "toolchains\llvm\prebuilt\windows-x86_64\lib\clang\18\include"

Need "NDK clang" (Join-Path $ndkBin "aarch64-linux-android26-clang.cmd")
Need "NDK sysroot" (Join-Path $sysroot "usr\include")
Need "clang builtin headers" (Join-Path $clangInc "stddef.h")

# --- protoc (prost-wkt-types needs it) --------------------------------------
if (-not (Get-Command protoc -ErrorAction SilentlyContinue)) {
    Write-Host "installing protobuf via scoop (protoc is required by prost-wkt-types)"
    & scoop install protobuf
    $env:PATH = "$env:USERPROFILE\scoop\shims;$env:PATH"
}
Need "protoc" (Get-Command protoc).Source

# --- libclang (bindgen needs it; NDK's clang is static and ships no dll) -----
$libclang = "C:\Python312\Lib\site-packages\clang\native"
if (-not (Test-Path (Join-Path $libclang "libclang.dll"))) {
    Write-Host "installing libclang via pip"
    & python -m pip install --quiet libclang
}
Need "libclang.dll" (Join-Path $libclang "libclang.dll")

# --- source -----------------------------------------------------------------
if (-not (Test-Path $work)) {
    Write-Host "cloning EasyTier $Version"
    & git clone --depth 1 --branch $Version https://github.com/EasyTier/EasyTier.git $work
}

$libRs = Join-Path $work "easytier-contrib\easytier-android-jni\src\lib.rs"
$libSs = Get-Content $libRs -Raw
if ($libSs -notmatch '#\[link\(name = "easytier_ffi"\)\]') {
    Write-Host "patching lib.rs: make libeasytier_ffi.so a real DT_NEEDED"
    $libSs = $libSs -replace '// 声明外部 C 函数\s*\r?\nunsafe extern "C" \{',
        "// 声明外部 C 函数。``#[link]`` makes libeasytier_ffi.so a real DT_NEEDED of this cdylib: without it`r`n// the symbols stay undefined and Android's loader refuses to open the facade, because a library`r`n// that is merely loaded earlier does not export its symbols to later ones.`r`n#[link(name = `"easytier_ffi`")]`r`nunsafe extern `"C`" {"
    Set-Content -Path $libRs -Value $libSs -Encoding UTF8
}

# EasyTier binds every non-unspecified socket to a device (SO_BINDTODEVICE, default BindDev::Auto).
# Android apps have no CAP_NET_RAW, so the loopback port forward (127.0.0.1:8790 -> "lo") dies with
# EPERM and takes the whole instance down. Treat bind_device failures as a warning on Android, like
# the ICMP raw-socket path already does.
$commonRs = Join-Path $work "easytier\src\tunnel\common.rs"
if ((Test-Path $commonRs) -and -not (Select-String -Path $commonRs -SimpleMatch -Pattern 'bind device failed, ignored')) {
    Write-Host "patching tunnel/common.rs: ignore SO_BINDTODEVICE EPERM on Android"
    $commonSs = Get-Content $commonRs -Raw
    $commonSs = $commonSs.Replace(
        "        socket2_socket.bind_device(Some(dev_name.as_bytes()))?;",
        "        if let Err(e) = socket2_socket.bind_device(Some(dev_name.as_bytes())) {`n            // Android apps have no CAP_NET_RAW, so SO_BINDTODEVICE always fails with EPERM.`n            // Binding to a device is only a hint (loopback port forwards resolve to `"lo`").`n            if cfg!(target_os = `"android`") {`n                tracing::warn!(%e, dev_name = ?dev_name, `"bind device failed, ignored`");`n            } else {`n                return Err(e.into());`n            }`n        }")
    Set-Content -Path $commonRs -Value $commonSs -Encoding UTF8
}

# --- build ------------------------------------------------------------------
$env:LIBCLANG_PATH = $libclang
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = Join-Path $ndkBin "aarch64-linux-android26-clang.cmd"
$env:CC_aarch64_linux_android = Join-Path $ndkBin "aarch64-linux-android26-clang.cmd"
$env:CXX_aarch64_linux_android = Join-Path $ndkBin "aarch64-linux-android26-clang++.cmd"
$env:AR_aarch64_linux_android = Join-Path $ndkBin "llvm-ar.exe"
# bindgen splits this string shell-style: backslashes in the paths would be read as escapes.
$env:BINDGEN_EXTRA_CLANG_ARGS = "--target=aarch64-linux-android26 --sysroot=$($sysroot -replace '\\', '/') -I$($clangInc -replace '\\', '/')"
$env:BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android = $env:BINDGEN_EXTRA_CLANG_ARGS
# Windows path on purpose: the linker is a native binary and cannot read MSYS paths.
$targetRelease = (Join-Path $work "target\aarch64-linux-android\release") -replace '\\', '/'
# Android 15 runs on 16 KB page size devices; load segments aligned to 4 KB fail to load there
# and the store warns at install time. NDK r28 aligns to 16 KB by default, r27 has to be told.
$env:RUSTFLAGS = "-L native=$targetRelease -C link-arg=-Wl,-z,max-page-size=16384"

Push-Location $work
try {
    if ($Clean) {
        Write-Host "cleaning target/"
        Remove-Item -Recurse -Force (Join-Path $work "target") -ErrorAction SilentlyContinue
    }

    Write-Host "building easytier-ffi"
    & cargo build --release --target aarch64-linux-android -p easytier-ffi
    if ($LASTEXITCODE -ne 0) { throw "easytier-ffi build failed" }

    Write-Host "building easytier-android-jni"
    & cargo build --release --target aarch64-linux-android -p easytier-android-jni
    if ($LASTEXITCODE -ne 0) { throw "easytier-android-jni build failed" }
}
finally {
    Pop-Location
}

# --- output -----------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $jniLibs | Out-Null
Copy-Item (Join-Path $targetRelease "libeasytier_ffi.so") $jniLibs -Force
Copy-Item (Join-Path $targetRelease "libeasytier_android_jni.so") $jniLibs -Force

$readelf = Join-Path $ndkBin "llvm-readelf.exe"
$needed = & $readelf -d (Join-Path $jniLibs "libeasytier_android_jni.so") | Select-String "NEEDED"
if (-not ($needed -match "libeasytier_ffi\.so")) {
    throw "libeasytier_android_jni.so does not depend on libeasytier_ffi.so; the facade will fail to load"
}

# Both libraries have to be 16 KB aligned, not just the facade.
foreach ($name in @("libeasytier_ffi.so", "libeasytier_android_jni.so")) {
    $loads = & $readelf -l (Join-Path $jniLibs $name) | Select-String "^\s+LOAD"
    $unaligned = $loads | Where-Object { $_ -notmatch "0x4000" }
    if ($unaligned) {
        throw "$name has load segments aligned below 16 KB; Android 15 will refuse it"
    }
}

Get-ChildItem $jniLibs | Select-Object Name, Length | Format-Table -AutoSize
Write-Host "done: $jniLibs"
