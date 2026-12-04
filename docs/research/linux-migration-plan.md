# Core 迁移到 Linux：障碍清单与迁移路线

2026-12-04。目标是把 Seven Station Core 从 Windows 迁到一台新装的 Linux，迁完之后 Windows 这台只留客户端。

用户的顾虑是中间某一步没打通、两头都不可用。所以路线要保证：**每一步之后都能退回现在这个能干活的状态**。

## 一个关键的事实：Linux 上不需要执行代理

执行代理（`--runner`）存在的唯一理由是 D12：Core 作为 Windows 服务跑在 Session 0，直接起 Pi 会拿到
SYSTEM 的环境、凭据和窗口站。

Linux 上不存在这个前提。Core 由用户自己起（终端里跑，或 **systemd user unit**），天然就在用户会话里，
能直接拿到用户的环境与 PATH。所以 `PiHost.NoDesktopSession` 在 Linux 上应当永远为假，走 `ProcessTransport`。

代码里已经有这条路径，环境变量 `SEVENSTATION_PI_TRANSPORT=process` 就是强制走它：

```csharp
var viaRunner = Environment.GetEnvironmentVariable("SEVENSTATION_PI_TRANSPORT")?.Trim().ToLowerInvariant() switch
{
    "process" => false,
    "runner" => true,
    _ => NoDesktopSession,
};
```

**这是整件事里最大的简化**：迁移不需要把代理那一整套（计划任务、命名管道、INTERACTIVE 组 SID、
schtasks 超时）搬到 Linux，而是整个跳过它。

## 必须改的八处

| # | 现在 | Linux 上要做的 | 难度 |
| --- | --- | --- | --- |
| 1 | `builder.Host.UseWindowsService()` | 去掉；Linux 用 systemd unit 托管，进程不需要知道自己被托管 | 低 |
| 2 | `RunnerTask`（schtasks + XML + SID） | 整个跳过。`PiHost` 的平台分支要显式，不能靠 SessionId 巧合 | 低 |
| 3 | `NoDesktopSession`：`SessionId == 0` | Linux 上这个判定没有意义（init 是 0，用户进程不是）。改为按平台：Windows 看 SessionId，Linux 永远 false | 低 |
| 4 | `UserHomes()` 读注册表 `ProfileList` | 改成读 `/etc/passwd`，或扫 `/home/*`。只在「服务账户找不到 Pi」时用，Linux 上基本用不到 | 低 |
| 5 | 命名管道（`NamedPipeServerStream` / `ClientStream`） | .NET 在 Linux 上把它映射成 Unix domain socket，能跑但语义不同（权限、路径长度）。**如果按上面的结论跳过代理，这处根本不需要移植** | 低（可跳过） |
| 6 | 终端 `pwsh -Command -` | 已有 `/bin/bash -s` 分支，但要实测：`-s` 读 stdin、变量与 cwd 延续、无 PTY 的行为 | 中 |
| 7 | 安装形态：MSI + bundle + Control | Linux 要 tar.gz + systemd unit + 安装脚本。**Control 在 Linux 上完全无用**（它负责启动服务、防火墙规则、二维码），要么重做，要么用脚本替代 | 高 |
| 8 | 数据目录 `%ProgramData%\SevenStation.Core` | `SpecialFolder.CommonApplicationData` 在 Linux 上是 `/usr/share`，普通用户不可写。应改为 `~/.local/share/sevenstation` 或 `/var/lib/sevenstation`（配合专属系统用户） | 中 |

## 数据迁移的两个坑

### 坑一：`conversations.cwd` 存的是 Windows 绝对路径

`E:\Dev\SevenStation` 这样的字符串在 Linux 上毫无意义。迁移后：

- 对话列表能显示（标题、时间都在）
- 点进去**打不开**：`RequireConversationCwd` 会抛「工作目录不在了，历史还能看，但没法继续聊」

要迁移历史对话，得做一次路径映射：`E:\Dev\<项目>` → `/home/<用户>/dev/<项目>`。
映射表只能人工给，猜不出来。

**或者接受降级**：历史对话只读，新对话在新路径下建立。对「只是查旧记录」的场景够用。

### 坑二：`pi_session_file` 指向 Windows 上的 Pi 会话文件

`CenterHub.cs:1888` 已经做了优雅降级——文件不存在就改开新会话，Core 里的历史不受影响：

```csharp
if (!string.IsNullOrEmpty(resume) && !File.Exists(resume))
{
    Log.Write($"对话 {conversation.Id} 的 Pi 会话文件已不存在，改开新会话：{resume}");
    resume = null;
}
```

代价是**Pi 那边的上下文会丢**（模型看不到之前的对话历史），Core 里显示的记录还在。
如果要把 Pi 的会话文件也迁过去，`<用户家目录>\.pi\agent\sessions\<工作区slug>\` 里的 slug
是按工作区路径算的，路径变了 slug 也变，需要连目录一起重命名。

## 关于「先在单机开发」这个策略

策略是对的：**并行跑，不切换**。生产环境一直不动，新东西在别处验证。
但「单机开发」能验证什么、不能验证什么要说清楚。

### 能在 Windows 上验证的

用这套环境跑一个「模拟 Linux 形态」的实例：

```powershell
$env:SEVENSTATION_CORE_HOME = "E:\Dev\SevenStation\work\linux-sim\home"
$env:SEVENSTATION_LISTEN = "http://127.0.0.1:8899"
$env:SEVENSTATION_PI_TRANSPORT = "process"   # 关键：不起代理，直接起 Pi
```

`=process` 让它跳过执行代理，直接在本进程起 Pi——**这正是 Linux 上的运行形态**。
配合非 8787 端口与临时 home，跟生产（8787 + 真服务 + 真代理）完全隔离。

这个模式能验证：跨平台代码路径、没有代理时的错误提示、路径处理、`fs` 与终端的调用。

### 不能在 Windows 上验证的

- systemd unit 的实际行为（重启策略、日志去向、环境变量注入）
- Linux 的路径与权限语义（大小写敏感、`/` 分隔、可执行位、符号链接）
- 真实文件系统上的性能与并发
- `bash -s` 在没有 PTY 时的实际表现
- 数据目录的权限（`/var/lib` 需要 root 或专用用户）

这些只能在真 Linux 上验。折中办法：在 Windows 上装 **WSL2**，把 Core 的 Linux 构建丢进去跑——
编译、启动、Pi 起进程、终端、文件面板都能验，只有 systemd 和真实权限验不了。
比等新机器到位再发现问题要早得多。

## 建议的分阶段

### 阶段 1：代码跨平台化（不动任何现有环境）

按上面表格改 1–4 与 8，加平台分支。每改一处就用 `=process` 模式在 Windows 上跑一遍。

CI 加一个 `ubuntu-latest` 的构建任务（现在只有 Windows 出包）。**只要能在 Linux 上编译通过，
一大半语法与 API 兼容问题就暴露了**，成本极低。

### 阶段 2：WSL2 里跑起来

把 Linux 构建丢进 WSL2，用临时 home、8899 端口起 Core。验证：

- Core 能起、浏览器能开
- Pi 能起（`PI_AGENT_DIR` 指到 Linux 侧的 Pi 安装）
- 对话能新建、能续聊
- 终端能用（bash）
- 文件面板能列目录、能读文件

这一步不需要那台新机器。

### 阶段 3：数据迁移演练

拷一份生产库到临时目录，跑路径映射脚本，验证对话能打开、历史完整、条数对得上。
**在真机上做这一步，不要在唯一的一份库上做。** 生产库在 Linux 起来之前一直是唯一真相源。

### 阶段 4：切换

- Linux 上正式安装，配 systemd unit（建议 user unit，因为它要能起 Pi）
- 客户端重新配对：Core 的地址变了，`%LOCALAPPDATA%\SevenStation\center.json` 要更新，
  手机上要重新扫码
- Windows 上卸载 Core，只保留客户端

## 回退路径（这是用户最关心的）

按上面的顺序，**回退成本始终是零**，因为生产环境从头到尾没被动过：

| 阶段 | 出错时怎么办 |
| --- | --- |
| 1–2 | 什么都不影响。生产还是 8787 + 服务 + 代理，照常干活 |
| 3 | 演练用的是拷贝，删掉拷贝即可 |
| 4 | Linux 上没起来之前不卸载 Windows 的 Core。客户端想退回，改 `center.json` 的地址或重新扫旧二维码 |

唯一不可逆的一步是「卸载 Windows 上的 Core」——它必须放在最后，且之前已经用新环境完整干过一天活。

## 需要先确认的

1. **Linux 什么发行版？** 影响 systemd unit 的写法与包管理。Debian/Ubuntu 与 Arch 的安装脚本不一样。
2. **Core 用什么身份跑？** 用户自己的账号（能直接起 Pi，路径都在 `~` 下），还是建一个专用系统用户
   （数据在 `/var/lib`，但要处理 Pi 的安装与凭据归属）。**建议用用户账号**，当前架构对它的假设最少。
3. **历史对话要不要迁？** 要迁就得人工给路径映射表；不迁就接受「旧对话只读」。
4. **Control 怎么办？** Linux 上要么重做一个（启动、状态、二维码），要么用脚本，要么这部分功能并进客户端。
