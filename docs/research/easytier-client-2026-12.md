# 客户端内置 EasyTier（2026-12-02 设计）

## 一、要解决的事

现在手机要连家里的 Seven Station Core，只有一条路：和 Core 在同一个局域网里。出门就断了，
用户只能自己想办法（ZeroTier / 端口转发 / 公网 IP）。这一层不该由用户自己搭。

目标：**在同一个 app 里自带给 Core 的回家通道，用户配一次，之后在哪都能连。**

明确不做的：

- **不接管系统流量**。不做 VpnService、不建系统 VPN、不影响任何别的程序。只有本 app 到 Core 的那条连接走隧道。
- **不常驻**。EasyTier 不是后台常开的东西。在家连局域网时它根本不启动；出门连不上才拉起来，
  连上以后保持（对话不能断），长时间空闲再收。
- **不做成第二个开关**。用户看不到「EasyTier」「隧道」这类词，只看到「回家」「在外」。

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
│  ├ WebView → 127.0.0.1:8790 ─┐       │        │  ├ 监听 0.0.0.0:8787          │
│  ├ EasyTier (no-tun)         │       │        │  └ EasyTier (no-tun) 10.126.126.1
│  │   port_forward ───────────┘       │        │       └ 虚拟 IP 上可达 8787    │
│  │   ↓ EasyTier 通道（P2P / 中继）    │◄──────►│   ↓                           │
│  └ 局域网直连 ────────────────────────┼────────┼─► 192.168.x.x:8787            │
└──────────────────────────────────────┘        └───────────────────────────────┘
```

两边都是 no-tun：手机侧不需要 VpnService，Core 侧（Windows 服务）不需要管理员和 TUN 驱动。
Core 不需要主动访问任何东西，它只是「被访问」的一方，正好符合 no-tun 的约束。

## 四、连接策略

**局域网优先，隧道兜底**，用户不选。

```text
启动
 └─ 用上次的地址连（默认是局域网地址，见 STATUS-129 的排序）
     ├─ 连上 → 完事，EasyTier 不启动
     └─ 超时 / 拒绝（约 3 秒）
         └─ 拉起 EasyTier（no-tun + port_forward）
             ├─ 等虚拟网就绪（轮询 collectNetworkInfosAsMap，最多 15 秒）
             ├─ 切到 http://127.0.0.1:8790，重新连
             │   ├─ 成功 → 记住「这台 Core 要走隧道」，本次会话保持
             │   └─ 失败 → 报错并给出原因（隧道没起来 / 中继不可达 / 令牌过期）
             └─ 超时 → 报错，不静默重试
```

关键点：

- **探测要能区分失败类型**。`ECONNREFUSED` 说明到了机器但端口不对（配错了），
  超时说明根本到不了（该走隧道）。前者不该触发隧道。
- **不暴露「正在启动隧道」的细节**。界面只有连接中 → 连上了，等待期间显示既有的连接态。
- **失败必须说清楚**。这是用户唯一能看到的「为什么在外面连不上」，比任何隐藏重试都重要。

## 五、配对信息

二维码现在带的是 `http://<局域网地址>:8787?token=xxx`。加隧道以后需要多带三项：
网络名、网络密钥、Core 的虚拟 IP。

做法：二维码里带一个 Core 生成的 **JSON（base64）**，而不是改 URL 参数：

```json
{
  "url": "http://192.168.7.230:8787",
  "token": "...",
  "et": { "network": "ss-<随机>", "secret": "<随机>", "host": "10.126.126.1", "port": 8787 }
}
```

- 网络名与密钥由 Core 首次开启隧道时生成，存 `settings.json`，不进日志。
- 有 `et` 才尝试隧道；老版本扫到的纯 URL 照样能用（向后兼容）。
- **令牌与网络密钥都是凭据**，配对码本身就是凭据，两者一并保护即可。

## 六、EasyTier 的生命周期

| 事件 | 动作 |
| --- | --- |
| app 启动、上次是局域网 | 不启动 |
| 局域网连不上 | 启动（no-tun + port_forward） |
| 连上以后 | 保持运行，跑在前台服务里（no-tun 模式官方 PR #1203 为此加了 FOREGROUND_SERVICE，否则后台会被杀） |
| app 退到后台 | 保持（对话可能还在跑） |
| 连续 5 分钟无连接 | 收掉，省电 |
| 用户手动断开 / 重置配对 | 停止实例（`stopAllInstances`） |

前台服务会有一条常驻通知。**这是这一层唯一的可见代价**，文案要说人话：「正在通过回家通道连接」。

## 七、风险评估

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| Android no-tun 性能差 / 偶发卡死（EasyTier issue #1021：实测 50 Mbps，对比直连 900 Mbps，偶发无响应） | 用户以为连不上 | 先做连通性验证；文本对话带宽不是瓶颈，但「卡死」必须实测复现。不行就只能当兜底，不能当主通道——与「局域网优先」一致 |
| 打洞失败走中继 | 延迟、速度不可控 | 接口上允许配置自建中继；默认用社区共享节点，失败要报清楚 |
| 首连耗时（打洞/中继握手） | 出门第一下感觉慢 | 连接态要连续，不要在中途弹错 |
| Core 侧也要跑 EasyTier | 多一个部署环节 | 内置进 Core（见下） |
| `.so` 体积（四架构） | 安装包变大 | 只带 `arm64-v8a`（目标设备都是 arm64），必要时加 `armeabi-v7a` |

## 八、Core 侧怎么办

两边都得在同一个 EasyTier 网络里，所以家里的 Core 也要跑。

建议 **Core 内置 `easytier-core.exe` 作为子进程**（no-tun，不需要管理员）：

- 首次在 Control 里打开「外网访问」时生成网络名/密钥，写进 `settings.json`；
- Core 以 `--no-tun --network-name ... --network-secret ... --ipv4 10.126.126.1` 起它，随 Core 起停；
- 不占额外端口（EasyTier 自己的监听端口 + 虚拟 IP 上的 8787）；
- 体积约 15 MB，随安装包分发。

备选：让用户自己装 EasyTier GUI 客户端，Core 只负责把配置告诉他。省体积，但多一步部署，
与「装好就能用」冲突，不建议作为默认路径。

## 九、分阶段

1. **能连上**（先不做自动化）：Android 里集成 JNI + no-tun + port_forward，设置页给一个隐藏的
   「手动输入隧道配置」入口，验证在外网真能连到家里 Core。**这一步是全部可行性的前提。**
2. **自动切换**：局域网探测 → 隧道兜底，连接状态机。
3. **Core 侧内置**：`easytier-core.exe` 子进程 + 配对码带 `et` 段。
4. **Windows 客户端**：同一套逻辑（Rust/Tauri 侧集成 EasyTier 库或子进程），可选。

每一步都能单独验收，第 1 步失败则整个方向要重估。

## 十、待定

- 中继用社区共享节点还是自建（影响可用性承诺）。
- 是否允许用户改虚拟网段（与 ZeroTier 的 `10.77.x.x` 冲突时要能换）。
- 手机侧 `port_forward` 的本地端口固定 8790 还是探测空闲端口（与 Core 的 8787 冲突时不至于打架）。
- 隧道连上后，`WebTarget.isPrivateHost()` 的校验要覆盖 `127.0.0.1`（已有）与 EasyTier 网段（需确认）。
