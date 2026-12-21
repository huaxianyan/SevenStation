# EasyTier 客户端接入（Android）

家里的 Seven Station Core 只监听在内网，手机在外面就要一条回内网的路。这里用 EasyTier 建虚拟网，
手机拿到一个 `10.77.7.x` 地址之后，直接访问 Core 的虚拟地址即可，网页层与令牌校验都不用改。

不用官方的 `EasyTierManager` / `EasyTierService`：那套自带 VPN 服务、流量接管和 activity，
而我们要的是 **no-tun** 模式——只把发往虚拟网段的包送进 EasyTier，不改系统路由，也不接管其他流量。
于是只编 JNI 库，Kotlin 侧自己封一层（`EasyTierTunnel.kt`）。

## 产物

`src/SevenStation.Android/app/src/main/jniLibs/arm64-v8a/` 里两个文件，都必须入库：

| 文件 | 来源 crate | 说明 |
| --- | --- | --- |
| `libeasytier_ffi.so` | `easytier-contrib/easytier-ffi` | 真正的实现，导出 `run_network_instance` 等 C 接口 |
| `libeasytier_android_jni.so` | `easytier-contrib/easytier-android-jni` | JNI 门面，**DT_NEEDED 指向上面那个** |

只打包 JNI 那个会在 `System.loadLibrary` 时炸：
`dlopen failed: cannot locate symbol "collect_network_infos"`。

## 构建

```powershell
pwsh -File E:\Dev\SevenStation\scripts\android\build-easytier-jni.ps1
```

脚本会补齐 NDK r27c、protoc、libclang，打上源码补丁，编两个 crate，复制到 `jniLibs`，
最后用 `llvm-readelf` 校验 `NEEDED` 里有 `libeasytier_ffi.so`。

源码在 `work/easytier-src`（已忽略），版本 v2.6.4，只出 `arm64-v8a`。

## 踩过的坑

- **16 KB page size 对齐（Android 15+）**：NDK r27 默认按 4 KB 链接，编出来的 `.so` 加载段是 `0x1000`，
  在 16 KB 页的设备上装不了、跑不起来，装包时也会报兼容性警告。必须在 `RUSTFLAGS` 里加
  `-C link-arg=-Wl,-z,max-page-size=16384`（NDK r28 才默认 16 KB）。
  两个库都要，编完用 `llvm-readelf -l <so> | grep LOAD` 看末列是不是 `0x4000`。
  APK 里 `.so` 的**文件偏移**对齐是另一回事，由 `zipalign -c -P 16` 验（AGP 已处理好）。
- **NDK 走腾讯镜像**：Google 的 `dl.google.com` 在本机下不动，`https://mirrors.cloud.tencent.com/AndroidSDK/android-ndk-r27c-windows.zip` 可以。
- **`prost-wkt-types` 的 build.rs 要 `protoc`**：缺了报 protoc not found，`scoop install protobuf` 解决。
- **bindgen 要 `libclang.dll`，而 NDK 的 clang 是静态编译、不自带 dll**：`python -m pip install libclang`，
  再把 `LIBCLANG_PATH` 指到 `C:\Python312\Lib\site-packages\clang\native`。
- **`#[link(name = "easytier_ffi")]` 必须加在 `lib.rs` 的 `unsafe extern "C"` 块上**（本次唯一改的源码）。
  不加的话 Rust 的 cdylib 允许留未定义符号，编出来能用但一加载就报上面那条 `collect_network_infos`。
  **把 ffi 也塞进 apk、在 Kotlin 里先 `loadLibrary` 不够**：Android 的 linkerd 按 `RTLD_LOCAL` 加载，
  先前加载的库不把符号暴露给后来的库。只有让 JNI 库自己 `NEEDED` 它才行。
- **`RUSTFLAGS` 里的 `-L` 要用 Windows 路径**（`E:/Dev/...`）：链接器是原生程序，读不了 MSYS 的 `/e/Dev/...`，
  报 `unable to find library -leasytier_ffi`。
- **改了 `RUSTFLAGS` 会全量重编**（6 分钟上下），别以为只编那一个 crate。

## 配置从哪来

`TunnelStore` 存在 `SharedPreferences`（`sevenstation.xml`）里的 `tunnel.*` 五个键：

| 键 | 例 |
| --- | --- |
| `tunnel.enabled` | `true` |
| `tunnel.network` | `Numeron` |
| `tunnel.secret` | 网络密钥（凭据，不写进仓库文档） |
| `tunnel.host` | `10.77.7.77:8787` |
| `tunnel.relay` | `tcp://easytier.neko7ina.com:11017` |

`tunnel.host` 是 Core 在虚拟网里的地址，不是局域网 IP——走隧道时页面直接连它。

## 还没验的部分

- 真机 `测试连接` 只在库加载这一步通过了，隧道拉起来之后能不能真的访问到 `10.77.7.77:8787` 还没验。
- 「局域网优先、连不上再起隧道」的自动策略还没接进 `WebScreen` 的加载链路（现在是设置页手动测）。
- APK 一共多了 24 MB 的 `.so`，没做按 ABI 拆包，也没 strip（`--strip-all` 已带，剩余是符号表外的代码体积）。

## 2026-12-22 重编时新增（真机打通 secure mode）

- **`BINDGEN_EXTRA_CLANG_ARGS` 里的路径要用正斜杠**：bindgen 会按 shell 规则切这个环境变量，
  Windows 反斜杠会被当转义吃掉（`-IC:\...` 变成 `-IC:...`），kcp-sys 重编时报
  `'stddef.h' file not found`。脚本已把 `sysroot` / `clangInc` 转成 `/`。
- **EasyTier 在 Android 上的 `bind_device` EPERM**：`[[port_forward]]` 的
  `bind::<TcpListener>()` 默认 `BindDev::Auto`，`127.0.0.1` 解析出 `lo`，Android 分支调
  `SO_BINDTODEVICE`；app 没有 `CAP_NET_RAW` → EPERM → `socks5_server.run` 把错误冒上去，
  实例整个退出，8790 不监听（应用侧看到的是「隧道起来了，但一直连不到 Core」）。
  脚本现在幂等地给 `easytier/src/tunnel/common.rs` 的 `setup_socket2_ext` 打补丁：
  Android 上 `bind_device` 失败只 warn，其他平台照旧返回错。
