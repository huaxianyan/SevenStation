# 执行节点化：边界、路线与代价

2026-12-04。起因是打算在另一台设备装 Linux，第二种客户端要做起来，用户提出「Core 不直接操作本机，
全部通过客户端节点来做」。

## 现在谁在干什么

| 部分 | 跑在哪 | 碰什么 |
| --- | --- | --- |
| Seven Station Core | 机器级服务，Session 0（SYSTEM） | 对话库、WebSocket、托管前端；**直接**读写工作区文件（`CenterHub.cs` 里 43 处 `Directory.*` / `File.*`）、**直接**起终端（`TerminalSession`）、读 Pi 的配置与会话目录（`PiAgent` / `PiUpdates` 走 `PiHome`） |
| 执行代理（`--runner`） | 用户登录会话 | 只转 stdio：`start` / `line` / `eof` / `kill` → `out` / `err` / `failed` / `exit`。一条命名管道，按行 JSON 分帧 |
| 客户端 | 任意设备 | 只连 Core 的 WebSocket，不碰文件系统 |

`RunnerHost` 的注释写得很明确：「It does exactly one thing - start the process Core asks for and
relay the three pipes; everything about how Pi is used belongs to Core.」

## 边界其实已经画了一半

D12 定过：Core 在 Session 0 起 Pi 会拿到 SYSTEM 的环境、凭据和窗口站，所以 Pi 必须由登录会话里
的进程起。执行代理就是为这件事存在的。

但它现在只包住了「起进程」，没包住「文件」和「终端」。而这三者**必须同机**：

- 用户在文件面板里看的，就是 Pi 正在改的那份代码。
- 终端里 `cd` 到的目录，跟对话的 cwd 是同一个。
- Pi 的会话文件在 `<用户家目录>\.pi\agent\sessions\<工作区slug>\` 下，跟着 Pi 走。

所以「节点」的合理定义是：**Pi 进程 + 文件系统 + 终端**，一整块，不可拆。Core 负责数据、路由、
前端，不直接碰这三样。

现在的架构方向是对的，只是这个块还缺两角。

## 两件事，别混在一起

用户提的「Linux 上做第二种客户端」有两种完全不同的解读，工作量差一个数量级：

### A. Linux 只作客户端

Pi 仍在 Windows 上跑，操作 Windows 上的工作区。Linux 那台只是另一个前端壳，连 Core 的 WebSocket，
显示对话、发消息、看文件。

- 要做：一个新的前端壳（Linux 桌面 / 浏览器 / Tauri on Linux），配对与令牌流程复用现有那套。
- 不用做：动 Core 的执行边界。
- 量级：几天。现有 `wwwroot` 是同一份前端，Linux 壳基本就是再包一层。

### B. Linux 作执行节点

Pi 在 Linux 上跑，操作 Linux 上的代码与工具链。Core 退化成「数据 + 路由 + 前端托管」。

- 要做：文件操作与终端下沉到节点、跨机器传输、节点注册与认证、工作区的机器归属。
- 量级：周。`CenterHub.cs` 那 43 处文件访问、`TerminalSession`、`PiAgent`、`PiUpdates` 全要改造。
- 风险：这是把一条进程内调用换成网络调用，失败面从「抛异常」变成「超时 / 断开 / 半死」。

**这个选择必须先拍板，否则后面每一步都是在猜。**

## 一个反直觉的代价

在本机场景下把文件操作从 Core 挪到节点，是**纯成本**：多一次序列化往返、多一条会断的链路，
收益为零。收益只在跨机器时才出现。

所以不要为了「架构更干净」先做这一步。只有当 B 被确认，这个成本才付得起；为了它先改造本机路径，
是在给还没到的需求预支复杂度。

## 如果要 B，分阶段走

### 阶段 0：协议先行，本机验证（建议先做）

把节点协议从「stdio 转发」扩成三组能力，但仍跑在命名管道上、仍在本机：

```text
process.start / line / eof / kill   （已有，改名归组）
fs.list / fs.read / fs.write / fs.stat / fs.exists
term.start / term.line / term.resize / term.kill
```

Core 侧把这 43 处文件访问换成走协议。跑通之后 Core 就完全不碰本机文件系统了，
这是「节点化」的可验证标志，而且**能在单机上验证，不需要第二台机器**。

代价：本机延迟增加。收益：跨机器时这一步是前提，且此时改错影响面只有一台机器。

### 阶段 1：传输层抽象

`RunnerClient` 现在直接 `new NamedPipeClientStream(...)`。抽出 `INodeTransport`：

```text
NamedPipeTransport   本机（现在这套）
WebSocketTransport   跨机器（复用 Core 已经在跑的 Kestrel 与令牌）
```

`RunnerHost` 那边对应抽象成「节点宿主」，同一份协议两种接线。

### 阶段 2：Linux 节点

`TerminalSession` 已经有 `OperatingSystem.IsWindows()` 分支（`/bin/bash -s`），说明跨平台起终端
这件事早被考虑过。Linux 节点要的是：

- 一个能在 Linux 上跑的节点程序（可以是 Core 的同一份二进制加 `--node` 角色，`net10.0` 跨平台）
- 节点侧不需要 Session 0 的判定——Linux 上它由用户自己起，天然就在用户会话里

### 阶段 3：多节点与工作区归属

这一步是真正的设计难题，不是工程难题。

**对话的 cwd 属于哪台机器？** 现在 `cwd` 就是一个本机绝对路径（`E:\Dev\SevenStation`）。
多个节点之后，同一个路径字符串在 Windows 和 Linux 上指向完全不同的东西。

可选：

- **对话绑定节点**：`conversations` 表加 `node_id`，cwd 相对该节点解释。语义最清楚，要迁移。
- **工作区注册表**：`(node_id, path)` 成对，对话引用工作区 id。更重，但支持「同一个项目在两台机器上都有」。
- **路径带节点前缀**：`node1:E:\Dev\...`。侵入所有路径处理，不推荐。

推荐第一种：对话本来就是一个连续的会话历史，它发生在哪台机器上是确定的属性。

## 需要拍板的四件事

1. **Linux 那台是 A 还是 B？** 这决定后面全部工作量。
2. **一个 Core 能挂几个节点？** 一个（当前机器）还是多个（家里 Windows + 公司 Linux）。
3. **工作区归属用哪种？** 推荐「对话绑定节点」。
4. **节点怎么认证？** 局域网明文 + 令牌（现有 `/ws` 那套），还是必须走隧道（EasyTier）？
   节点能起任意进程，等于把一台机器的 shell 交出去，这个边界要跟现有「绑定到局域网等于开放 shell」
   那条一致：需要用户明确授权。

## 不建议现在做的

- 不要为了「架构正确」先改造本机路径。没有跨机器需求时它只是净成本。
- 不要在阶段 0 之前引入网络层。协议没定就换传输，等于两个变量一起动，出了问题定位不了。
- 不要动 `conversations` 表结构，直到第 3 步的方案定了。迁移一次比迁移三次便宜。

## 与现有约定的一致性

- D12「Pi 只能由登录会话里的进程起，绝不回落成 SYSTEM」——节点化的方向与它一致，
  节点就是这个约定的载体，只是从「本机登录会话」扩到「任意一台被授权的机器」。
- D13「执行代理拿普通令牌，Pi 不继承管理员身份」——节点侧同样适用，且跨机器后更重要：
  不能因为网络对端说自己是管理员，就在节点上提权起进程。
