# 客户端内置 EasyTier（2026-12-02 设计）

## 一、要解决的事

现在手机要连家里的 Seven Station Core，只有一条路：和 Core 在同一个局域网里。出门就断了，
用户只能自己想办法（ZeroTier / 端口转发 / 公网 IP）。这一层不该由用户自己搭。

目标：**在同一个 app 里自带给 Core 的回家通道，用户配一次，之后在哪都能连。**

明确不做的：

- **不接管系统流量**。不做 VpnService、不建系统 VPN、不影响任何别的程序。只有本 app 到 Core 的那条连接走隧道。
- **不常驻**。EasyTier 不是后台常开的东西。在家连局域网时它根本不启动；出门连不上才拉起来，
  连上以后保持（对话不能断），长时间空闲再收。
- **不做成需要用户每次操作的开关**。设置里配一次，之后自动判断：局域网能通就用局域网，不通才拉隧道。
  界面上不出现「EasyTier」「隧道」这类词。

## 二、技术选型（已核实）

| 项 | 结论 | 依据 |
| --- | --- | --- |
| Android 集成 | 官方 `easytier-android-jni`（`com.easytier.jni.EasyTierJNI`） | EasyTier PR #1340（2025-09 合入），提供 `parseConfig` / `runNetworkInstance` / `stopAllInstances` / `collectNetworkInfosAsMap` |
| 免 TUN | `[flags] no_tun = true`，且**不调用** `setTunFd` | 官方「无 TUN 模式（免 Root）」；`setTunFd` 只有要 TUN 时才需要 |
| 主动访问 | 不做 SOCKS5，用 `[[port_forward]]` | no-tun 模式下节点不能主动发起访问，官方给的两条路是 SOCKS5 与端口转发；port-forward 自 v2.3.0 起免管理员权限 |
| 配置 | TOML 文本，`EasyTierJNI.runNetworkInstance(config)` | JNI README |

配置形状（字段名取自示例工程 `TomlModels.kt`，已核对）：

```toml
instance_name = "sevenstation"
network_identity = { network_name = "<网络名>", network_secret = "<网络密钥>" }
ipv4 = "10.126.126.2"

[[port_forward]]
bind_addr = "127.0.0.1:8790"
dst_addr = "10.126.126.1:8787"
proto = "tcp"

[flags]
no_tun = true
```

**不设 `ipv4` 等于不建 TUN**，但显式写 `no_tun = true` 更稳，两边都要。

## 三、拓扑

```text
┌─ 手机 ──────────────────────────────┐        ┌─ 家里 ───────────────────────┐
│ SevenStation (Android)               │        │ Seven Station Core            │
│  ├ WebView → 127.0.0.1:8790 ─┐       │        │  └ 监听 0.0.0.0:8787          │
│  ├ EasyTier (no-tun)         │       │        │       ↑ 虚拟 IP 上可达        │
│  │   port_forward ───────────┘       │        │ EasyTier（用户自己装）        │
│  │   ↓ EasyTier 通道（P2P / 中继）    │◄──────►│   10.126.126.1               │
│  └ 局域网直连 ────────────────────────┼────────┼─► 192.168.x.x:8787            │
└──────────────────────────────────────┘        └───────────────────────────────┘
```

手机侧必须是 no-tun（不要 VpnService）。家里那台是用户自己装的 EasyTier，普通模式（带 TUN）
或 no-tun 都行——no-tun 的好处只是 Windows 上不用管理员、Linux 上不用 root；Core 不需要主动访问别人，
只是被访问的一方，所以两种模式都能工作。

## 四、连接策略

**局域网优先，隧道兜底**，用户不选。

```text
启动
 └─ GET <上次地址>/api/ping（1.2 秒）
     ├─ 200 → 用这个地址连，EasyTier 不启动
     └─ 超时 / 拒绝
         └─ 没开回家通道：报「连不上」并给出地址
         └─ 开了：拉起 EasyTier（no-tun + port_forward）
             ├─ 等虚拟网就绪（轮询 collectNetworkInfosAsMap，最多 15 秒）
             ├─ GET http://127.0.0.1:8790/api/ping
             │   ├─ 200 → 用隧道连，本次会话保持
             │   └─ 失败 → 报错并给出原因（隧道没起来 / 中继不可达 / 令牌过期）
             └─ 超时 → 报错，不静默重试
```

### 判定用专门的探活接口，不用 WebSocket

Core 提供 `GET /api/ping`，无鉴权，只回 `{"ok":true,"version":"..."}`：

- **比 WebSocket 快**：不用 upgrade、不校验令牌、不等会话恢复，一次 TCP 加一个 GET 就够；
  「连上了但 Core 卡着」这种情况也能立刻区分出来。
- 本机实测：可达 222 ms（含 PowerShell 自己的启动开销，真机客户端是几十毫秒）；
  不可达 3182 ms——**这里的瓶颈是 TCP 连接超时，不是接口本身**。所以客户端把 ping 超时压到
  **1.2 秒**：局域网内没有任何正常设备会慢过这个值，宁可早失败去试隧道。
- 版本号顺便用来确认「对面是 Seven Station Core」，而不只是「某个 HTTP 服务」。

**不拿 WebSocket 的失败当判定**：那条路要跑完整握手，失败时「连不上」「令牌错」「Core 卡住」
混在一起，分不清是地址不对还是别的问题。

关键点：

- **探测要能区分失败类型**。`ECONNREFUSED` 说明到了机器但端口不对（配错了），
  超时说明根本到不了（该走隧道）。前者不该触发隧道。
- **不暴露「正在启动隧道」的细节**。界面只有连接中 → 连上了，等待期间显示既有的连接态。
- **失败必须说清楚**。这是用户唯一能看到的「为什么在外面连不上」，比任何隐藏重试都重要。

## 五、隧道配置放在设置页，不进配对码

用户在**家里那台机器上自己装 EasyTier**（Windows 或 Linux 都有发行包），加入自己的网络。
客户端这边只知道四样东西：网络名、网络密钥、Core 的虚拟 IP、以及可选的中继/对端地址。

这四项都由用户在设置的「回家通道」里填，存在手机本地（不进 Core，也不进配对码）：

```
网络名         ss-home
网络密钥       ****
Core 虚拟地址  10.126.126.1:8787
中继 / 对端    tcp://<用户自建的公共节点>:11010   （可空，空则用社区共享节点）
[测试连接]
```

为什么不塞进二维码：网络名与密钥是**用户自己的网络**（他可能已经用它连 NAS、路由器），
不该由 Core 生成；塞进配对码也只是把「填四个字段」换成「配对时自动填」，而这一步一辈子做一次。
本地端口固定 `8790`（只监听 `127.0.0.1`，不出本机）。

## 六、EasyTier 的生命周期

| 事件 | 动作 |
| --- | --- |
| 打开 app、上次是局域网 | 不启动 |
| 局域网连不上 | 启动（no-tun + port_forward） |
| 连上以后 | 跟着 app 的连接生命周期走：界面在、连接在，它就在 |
| app 退到后台（对话还在跑） | 保持，跑在前台服务里（no-tun 模式官方 PR #1203 为此加了 FOREGROUND_SERVICE，否则会被杀） |
| app 关闭 / 手动断开 | 立即 `stopAllInstances` |
| 连续 5 分钟无连接 | 收掉 |

**生命周期跟 app 一致，不常驻、不预连**：用户打开才连，关掉就断，跟现在的连接行为是同一个模型。
这同时也是 EasyTier 那类「长时间挂着会卡死」问题的解法——不做常驻守护。

前台服务会有一条常驻通知，只在隧道真的在用的时候出现，文案说人话：「正在通过回家通道连接」。

## 七、风险评估

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| Android no-tun 性能差 / 偶发卡死（EasyTier issue #1021：实测 50 Mbps，对比直连 900 Mbps，偶发无响应） | 用户以为连不上 | 先做连通性验证；文本对话带宽不是瓶颈，但「卡死」必须实测复现。不行就只能当兜底，不能当主通道——与「局域网优先」一致 |
| 打洞失败走中继 | 延迟、速度不可控 | 接口上允许配置自建中继；默认用社区共享节点，失败要报清楚 |
| 首连耗时（打洞/中继握手） | 出门第一下感觉慢 | 连接态要连续，不要在中途弹错 |
| Core 侧也要跑 EasyTier | 多一个部署环节 | 内置进 Core（见下） |
| `.so` 体积（四架构） | 安装包变大 | 只带 `arm64-v8a`（目标设备都是 arm64），必要时加 `armeabi-v7a` |

## 八、Core 侧怎么办：不内置

**Core 不管这件事**。用户自己在家里那台机器上装 EasyTier（Windows 有安装包，Linux 有脚本/二进制），
把它加入自己的网络，记下这台机器的虚拟 IP。Core 不需要知道 EasyTier 存在——它只是照常监听
`0.0.0.0:8787`，虚拟 IP 上自然可达。

这样切的理由：Core 的设备本来就是 Windows 或 Linux，装一个软件是常规操作；而 Android 上系统
只允许一个 VPN 接口，内置才有必要。把 EasyTier 塞进 Core 只是多背一个 15 MB 的二进制和一套子进程管理，
换不来任何东西。

副作用是 Core 侧不需要任何改动，也不产生新的凭据。

## 九、分阶段

1. **能连上**（先不做自动化）：Android 里集成 JNI + no-tun + port_forward，设置页给一个
   「回家通道」表单（网络名/密钥/Core 虚拟地址/中继）+「测试连接」，验证在外网真能连到家里 Core。
   **这一步是全部可行性的前提**，也顺带验证 no-tun 在真机上会不会卡死。

   > 机制已用桌面端 `easytier-core 2.6.4` 验证（STATUS-135）：no-tun 实例 + `[[port_forward]]`
   > 能把虚拟网的 8787 映射到 `127.0.0.1:8790`，并拿到 Core 的真实响应。剩下的是 Android 侧的
   > JNI 打包与真机表现。
2. **自动切换**：局域网探测 → 隧道兜底，连接状态机；顺手把「测试连接」的内核复用到正式连接上。
3. **Windows 客户端**：同一套逻辑（Tauri 侧集成 EasyTier），可选，不做也不影响手机。

Core 侧不需要任何改动，所以没有对应的阶段。

## 十、待定

- 中继用社区共享节点还是自建：做成设置项，默认社区节点，留一个填自建地址的口子（用户自己就是自建）。
- 是否允许用户改虚拟网段：与 ZeroTier 的 `10.77.x.x` 冲突时要能换，所以网段不写死。
- 手机侧 `port_forward` 的本地端口固定 `8790`；若被占用，报错而不是悄悄换端口（用户排错时要知道连的是什么）。
- 隧道连上后 `WebTarget.isPrivateHost()` 要认 `127.0.0.1`（已有）与 EasyTier 网段（需按用户填的地址放开）。

## 十一、secure mode（EasyTier 2.6.4，2026-12-22）

服务端/Phoenix 准备从共享 `network_secret` 迁到 secure mode。Android 端先具备生成合法配置的能力；
客户端默认不启用，现有网络密钥连接的行为不变。

### 配置形状（2.6.4 schema）

- `[secure_mode]` 是顶层表，对应 `common/config.rs` 的 `secure_mode: Option<SecureModeConfig>`：

  ```toml
  [secure_mode]
  enabled = true
  local_private_key = "<base64 X25519 private key>"
  local_public_key = "<base64 X25519 public key>"
  ```

- `credential_file` 是 `Config` 的顶层字段（`Option<PathBuf>`），必须写在第一个 `[table]` 之前。
- 凭据节点（`--credential`）：不写 `network_secret`（`NetworkIdentity::new_credential`），
  `[network_identity]` 只留 `network_name`；私钥进 `[secure_mode].local_private_key`。
- `local_public_key` 必须由 App 写全：FFI 的 `run_network_instance` 不经过 CLI 的
  `process_secure_mode_cfg`，缺 key 不会补；`SecureModeConfig::public_key()` 缺值报
  `local public key is not set`。

### 密钥生成与持久化

App 用 RFC 7748 X25519 生成 32 字节私钥，公钥取 `X25519(private, 9)`，都以 `Base64` 标准编码。
存 `SharedPreferences`（`TunnelStore`）：`tunnel.securePrivate` / `tunnel.securePublic`。
`ensureSecureKeys` 只在安全模式打开且没有有效私钥时生成一次；之后重启、重建隧道沿用，
私钥存在则公钥一律由它重算。凭据模式不生成自有密钥对，直接用填的凭据（公钥由它派生）。

### 界面（设置 → 回家通道）

- 「安全模式」开关（有凭据时自动视为开启并锁定）。
- 「本机公钥」只读字段：给服务端登记用。
- 「凭据（可空）」（Base64 X25519 私钥）与「凭据文件（可空）」（credential_file 路径）。
- 原有「网络密钥」保留；填了凭据时不写 `network_secret`，可用性校验要求凭据是合法 32 字节 base64。

### 切换顺序

服务端先开 secure mode：`peer_conn_secure_mode_server_accept_legacy_client` 证明服务端开 secure
mode 时旧客户端仍能接入。然后 Android 设置里打开「安全模式」并重连（重建隧道）。反过来客户端先开
而服务端未开会停在 `NoiseHandshakeMsg1` 握手失败（服务端 `do_handshake_as_server_ext` 只认
`HandShake`/Noise，但未开 secure mode 时不接收 Noise）。要转凭据节点：先在服务端用「本机公钥」
登记，再在 Android 上填「凭据」。

### 源码/二进制核对

- 内嵌两个 `.so` 是 EasyTier `v2.6.4`（`scripts/android/build-easytier-jni.ps1` 的 `Version`，源码
  8428a89）；`libeasytier_ffi.so` 里能搜到 `secure_mode` / `secure mode config not set` / `2.6.4`。
- 测试：`X25519Test`（RFC 7748 向量）、`SecureModeConfigTest`（旧配置逐字不变、secure/凭据 TOML、
  转义、`ensureSecureKeys`）。另用 Python `tomllib` 校验了两种 TOML 语法。
