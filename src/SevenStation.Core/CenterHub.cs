using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using SevenStation.Core.Rpc;
using SevenStation.Core.Agents;
using SevenStation.Core.Sessions;
using SevenStation.Core.Storage;
using SevenStation.Shared;

namespace SevenStation.Core;

/// <summary>
/// Conversations. A conversation is a Seven Station Core concept: it lives in the local
/// database and the client only talks to it. Each one maps to a <c>pi --mode rpc</c>
/// subprocess when needed; the Pi session file is just an internal binding used to
/// resume, never exposed to clients. Messages are pulled back and stored after each
/// turn, so history never goes through Pi again.
/// </summary>
public sealed class CenterHub
{
    private sealed class Live
    {
        public required Conversation Conversation { get; init; }
        public required PiSession Session { get; init; }
        public bool Streaming { get; set; }

        /// <summary>Pi version at the time this subprocess started. Upgrading only moves the pointer; the running process still has the old code.</summary>
        public string PiVersion { get; set; } = string.Empty;

        /// <summary>Model and thinking level already pushed to this subprocess. A new subprocess uses its own config, so skipping the push makes the two disagree.</summary>
        public bool SettingsApplied { get; set; }

        /// <summary>
        /// This turn was handed over by another conversation. Delegation does not chain: a delegated
        /// conversation doing the work itself is the point, and a second hop would let two
        /// conversations wait on each other. Cleared when the turn settles, so the user can hand the
        /// same conversation work again later.
        /// </summary>
        public bool Delegated { get; set; }

        /// <summary>When a Pi event last arrived. While Pi is stuck in a tool it never moves, so the UI can only show elapsed seconds.</summary>
        public DateTimeOffset LastEventAt { get; set; } = DateTimeOffset.UtcNow;

        /// <summary>Last time the "no events" log line was written, so it does not repeat every minute.</summary>
        public DateTimeOffset QuietLoggedAt { get; set; } = DateTimeOffset.MinValue;

        /// <summary>Last time usage was asked for. Asking on every message during a turn is wasteful.</summary>
        public DateTimeOffset StatsAskedAt { get; set; } = DateTimeOffset.MinValue;

        /// <summary>
        /// Input added while working. Held here instead of being handed to Pi: Pi queue only has
        /// clear_queue (drop everything), and single entries cannot be edited or removed.
        /// </summary>
        public List<QueuedPrompt> Queue { get; } = new();

        /// <summary>Fingerprints of messages already written for this turn, so the same one is stored once.</summary>
        public HashSet<string> Persisted { get; } = new();

        /// <summary>
        /// The user pressed stop. Do not quietly deliver queued input afterwards: they wanted it
        /// to stop now, not "stop then do the next thing". Cleared on agent_settled.
        /// </summary>
        public bool StopRequested { get; set; }
    }

    private sealed record QueuedPrompt(string Id, string Text, JsonArray? Images);

    public static readonly JsonSerializerOptions SerializerOptions = new()
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly object _gate = new();

    // Set once shutdown begins: clients keep retrying while the service stops, and one that slips
    // past the sweep keeps Kestrel waiting for the whole ShutdownTimeout.
    private bool _shuttingDown;
    private readonly Dictionary<string, Live> _live = new();
    private int _queueSeq;

    /// <summary>Demo switch: counts sends, odd ones fail and even ones go through.</summary>
    private int _demoAttempts;

    private Timer? _quietTimer;

    private const long ModelsTtlMs = 24 * 60 * 60 * 1000;
    private readonly Dictionary<string, TerminalSession> _terminals = new();
    private readonly object _terminalGate = new();
    private readonly List<CenterConnection> _clients = new();
    private readonly ConversationStore _store;
    private readonly PiUpdates _updates;
    private readonly PiUpgrader _upgrader = new();

    public CenterHub(ConversationStore store, string listenUrl)
    {
        _store = store;
        ListenUrl = listenUrl;
        _updates = new PiUpdates(() => CoreSettings.Current.PiHome);

        _quietTimer = new Timer(_ =>
        {
            try { WatchQuietSessions(); }
            catch (Exception error) { Log.Write($"检查静默会话失败：{error.Message}"); }
        }, null, TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(1));
    }

    public string ListenUrl { get; }

    public bool Join(CenterConnection connection)
    {
        lock (_gate)
        {
            if (_shuttingDown)
            {
                connection.Abort();
                return false;
            }

            _clients.Add(connection);
        }

        connection.Send(new JsonObject
        {
            ["type"] = "hello",
            ["center"] = "SevenStation",
            ["version"] = typeof(CenterHub).Assembly.GetName().Version?.ToString() ?? "0",
            ["data"] = _store.DatabasePath,
            ["agent"] = AgentRegistry.PrimaryId,
            ["agents"] = AgentPayload(),
            ["listen"] = ListenUrl,
            ["css"] = _store.GetSetting("custom_css"),
            ["workspaces"] = new JsonArray(RecentWorkspaces().Select(entry => (JsonNode?)JsonValue.Create(entry)).ToArray()),
        });

        // The update status may already be known; a client that just connected should not wait
        // for the next round. If it has never been checked, check now instead of showing a blank
        // for 20 seconds.
        var known = _updates.Current();
        if (known["checkedAt"] is not null)
        {
            connection.Send(WithModels(known));
        }
        else
        {
            _ = CheckUpdatesAsync(force: true);
        }

        return true;
    }

    public void Leave(CenterConnection connection)
    {
        lock (_gate)
        {
            _clients.Remove(connection);
        }
    }

    private void Broadcast(JsonObject payload)
    {
        CenterConnection[] targets;
        lock (_gate)
        {
            targets = _clients.ToArray();
        }

        foreach (var target in targets)
        {
            target.Send(payload);
        }
    }

    public async Task HandleAsync(JsonObject message, CenterConnection sender)
    {
        var type = message["type"]?.GetValue<string>();
        var key = message["key"]?.GetValue<string>();
        try
        {
            switch (type)
            {
                case "list_conversations":
                    SendConversationList(sender);
                    break;

                case "load_older":
                    SendOlderMessages(Require(message["key"]?.GetValue<string>(), "对话标识"), message, sender);
                    break;

                case "open_conversation":
                    SendState(Require(message["id"]?.GetValue<string>(), "对话标识"), sender);
                    break;

                case "new_conversation":
                    await NewConversationAsync(message, sender);
                    break;

                case "rename_conversation":
                    RenameConversation(Require(message["id"]?.GetValue<string>(), "对话标识"), message, sender);
                    break;

                case "delete_conversation":
                    await DeleteConversationAsync(Require(message["id"]?.GetValue<string>(), "对话标识"));
                    BroadcastConversations();
                    break;

                case "refresh_state":
                    SendState(Require(key, "对话标识"), sender);
                    break;

                case "refresh_stats":
                    await SendStatsAsync(Require(key, "对话标识"), sender);
                    break;

                case "git_status":
                    await SendGitStatusAsync(Require(key, "对话标识"), sender);
                    break;

                case "prompt":
                    await PromptAsync(Require(key, "对话标识"), message, sender);
                    break;

                case "queue_edit":
                    EditQueued(LiveFor(Require(key, "对话标识")), message);
                    break;

                case "queue_remove":
                    RemoveQueued(LiveFor(Require(key, "对话标识")), message["id"]?.GetValue<string>());
                    break;

                case "queue_clear":
                    ClearQueue(LiveFor(Require(key, "对话标识")));
                    break;

                case "abort":
                    await AbortAsync(Require(key, "对话标识"), sender);
                    break;

                case "compact":
                    await SimpleAsync(Require(key, "对话标识"), "compact");
                    break;

                case "reload_session":
                    await ReloadSessionsAsync(Require(key, "对话标识"), sender);
                    break;

                case "set_model":
                    await SetModelAsync(Require(key, "对话标识"), message, sender);
                    break;

                case "set_thinking":
                    await SetThinkingAsync(Require(key, "对话标识"), message, sender);
                    break;

                case "reveal_path":
                    RevealPath(sender, message);
                    break;

                case "list_models":
                    await SendModelsAsync(key, sender, message["force"]?.GetValue<bool>() == true);
                    break;

                case "list_commands":
                    await SendCommandsAsync(Require(key, "对话标识"), sender);
                    break;

                case "complete_files":
                    CompleteFiles(Require(key, "对话标识"), message, sender);
                    break;

                case "set_css":
                    SetCustomCss(message["css"]?.GetValue<string>() ?? string.Empty);
                    break;

                case "read_log":
                    ReadLog(message["lines"]?.GetValue<int?>() ?? 120, sender);
                    break;

                case "search":
                    SearchConversations(Require(message["query"]?.GetValue<string>() ?? string.Empty, "关键词"), sender);
                    break;

                case "list_skills":
                    SendSkills(message["cwd"]?.GetValue<string>() ?? string.Empty, sender);
                    break;

                case "upgrade_pi":
                    _ = UpgradePiAsync(message["stopRunning"]?.GetValue<bool>() ?? false);
                    break;

                case "check_updates":
                    _ = CheckUpdatesAsync(message["force"]?.GetValue<bool>() ?? false);
                    break;

                case "list_extensions":
                    _ = SendExtensionsAsync(message["cwd"]?.GetValue<string>() ?? string.Empty, sender);
                    break;

                case "list_restore_candidates":
                    SendRestoreCandidates(sender);
                    break;

                case "resolve_resume_command":
                    ResolveResumeCommand(message["command"]?.GetValue<string>() ?? string.Empty, sender);
                    break;

                case "restore_session":
                    RestoreSession(message, sender);
                    break;

                case "browse_dir":
                    BrowseDirectory(message["path"]?.GetValue<string>() ?? string.Empty, sender);
                    break;

                case "check_path":
                    CheckPath(Require(message["path"]?.GetValue<string>() ?? string.Empty, "路径"), sender);
                    break;

                case "list_dir":
                    ListDirectory(Require(key, "对话标识"), message, sender);
                    break;

                case "read_file":
                    ReadFile(Require(key, "对话标识"), message, sender);
                    break;

                case "terminal_start":
                    StartTerminal(Require(key, "对话标识"), sender);
                    break;

                case "terminal_input":
                    WriteTerminal(Require(key, "对话标识"), message);
                    break;

                case "terminal_stop":
                    StopTerminal(Require(key, "对话标识"), sender);
                    break;

                case "extension_response":
                    RespondToExtension(Require(key, "对话标识"), message);
                    break;

                default:
                    sender.Send(new JsonObject
                    {
                        ["type"] = "error",
                        ["key"] = key,
                        ["message"] = $"未知命令：{type}",
                    });
                    break;
            }
        }
        catch (Exception ex)
        {
            Log.Write($"命令 {type} 失败（key={key}）", ex);
            sender.Send(new JsonObject
            {
                ["type"] = "error",
                ["key"] = key,
                ["message"] = ex.Message,
            });
        }
    }

    private static string Require(string? value, string what)
    {
        if (string.IsNullOrEmpty(value))
        {
            throw new InvalidOperationException($"缺少{what}。");
        }

        return value;
    }

    private Conversation RequireConversation(string id) =>
        _store.Get(id) ?? throw new InvalidOperationException("这个对话已经不在了。");

    /// <summary>
    /// magpie hands over one command line (`Set-Location -LiteralPath '...'; pi --session
    /// &lt;id&gt;`). Turn it into a concrete conversation and let the UI show it before the
    /// user decides to restore.
    /// </summary>
    private void ResolveResumeCommand(string command, CenterConnection sender)
    {
        var (id, cwd) = PiSessionLibrary.ParseResumeCommand(command);
        var candidate = id is null ? null : PiSessionLibrary.Resolve(id);

        sender.Send(new JsonObject
        {
            ["type"] = "resume_resolved",
            ["cwd"] = cwd ?? candidate?.Cwd ?? string.Empty,
            ["item"] = candidate is null
                ? null
                : new JsonObject
                {
                    ["id"] = candidate.Id,
                    ["cwd"] = candidate.Cwd,
                    ["title"] = candidate.Title,
                    ["startedAt"] = candidate.StartedAt,
                    ["messageCount"] = candidate.MessageCount,
                    ["sizeBytes"] = candidate.SizeBytes,
                    ["model"] = candidate.Model,
                    ["lastMessage"] = candidate.LastMessage,
                    ["imported"] = _store.List().Any(conversation =>
                        string.Equals(conversation.PiSessionFile, candidate.Path, StringComparison.OrdinalIgnoreCase)),
                },
        });
    }

    private void SendRestoreCandidates(CenterConnection sender)
    {
        var imported = _store.List()
            .Select(conversation => conversation.PiSessionFile)
            .Where(file => !string.IsNullOrWhiteSpace(file))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var items = new JsonArray();
        foreach (var candidate in PiSessionLibrary.Scan())
        {
            items.Add(new JsonObject
            {
                ["id"] = candidate.Id,
                ["cwd"] = candidate.Cwd,
                ["title"] = candidate.Title,
                ["startedAt"] = candidate.StartedAt,
                ["messageCount"] = candidate.MessageCount,
                ["sizeBytes"] = candidate.SizeBytes,
                ["model"] = candidate.Model,
                ["lastMessage"] = candidate.LastMessage,
                ["imported"] = imported.Contains(candidate.Path),
            });
        }

        sender.Send(new JsonObject
        {
            ["type"] = "restore_candidates",
            ["items"] = items,
        });
    }

    /// <summary>
    /// Adopt a Pi session into the conversation store: the conversation binds to that session
    /// file and the messages are copied over as they are. Later turns keep using the same Pi
    /// session; no second one is created.
    /// </summary>
    private void RestoreSession(JsonObject message, CenterConnection sender)
    {
        var id = Require(message["sessionId"]?.GetValue<string>() ?? string.Empty, "会话标识");
        var candidate = PiSessionLibrary.Resolve(id)
            ?? throw new InvalidOperationException("Seven Station Core 这台机器上找不到这段会话，可能已经被删掉了。");

        var existing = _store.List()
            .FirstOrDefault(conversation =>
                string.Equals(conversation.PiSessionFile, candidate.Path, StringComparison.OrdinalIgnoreCase));

        if (existing is not null)
        {
            sender.Send(new JsonObject
            {
                ["type"] = "session_restored",
                ["id"] = existing.Id,
                ["already"] = true,
                ["messageCount"] = existing.MessageCount,
            });
            return;
        }

        var cwd = candidate.Cwd;
        if (string.IsNullOrWhiteSpace(cwd))
        {
            throw new InvalidOperationException("这段会话没记工作目录，得先新建一个对话再接着聊。");
        }

        var conversation = _store.Create(cwd, candidate.Title, candidate.Path, candidate.StartedAt);

        // Reading a large file takes a second or two; report by bytes so the UI does not just spin.
        var lastReport = 0L;
        var messages = PiSessionLibrary.ReadMessages(candidate.Path, (read, total, count) =>
        {
            var now = Environment.TickCount64;
            if (now - lastReport < 120)
            {
                return;
            }

            lastReport = now;
            sender.Send(new JsonObject
            {
                ["type"] = "restore_progress",
                ["stage"] = "read",
                ["done"] = read,
                ["total"] = total,
                ["messages"] = count,
            });
        });

        var added = _store.AppendMessages(conversation.Id, messages.ToArray());
        sender.Send(new JsonObject
        {
            ["type"] = "restore_progress",
            ["stage"] = "write",
            ["done"] = added,
            ["total"] = added,
            ["messages"] = added,
        });

        Log.Write($"恢复会话 {candidate.Id} → {conversation.Id}（{added} 条消息）");
        Broadcast(new JsonObject { ["type"] = "conversation_saved" });
        SendConversationList(sender);

        sender.Send(new JsonObject
        {
            ["type"] = "session_restored",
            ["id"] = conversation.Id,
            ["already"] = false,
            ["messageCount"] = added,
        });
    }

    /// <summary>
    /// The sidebar "working" marker follows this: both start and end are broadcast to every
    /// connected client. It used to be pushed only on list/new/rename/delete, so the spinner
    /// came and went at random.
    /// </summary>
    private void BroadcastConversations()
    {
        CenterConnection[] targets;
        lock (_gate)
        {
            targets = _clients.ToArray();
        }

        foreach (var target in targets)
        {
            SendConversationList(target);
        }
    }

    private void SetStreaming(Live live, bool value)
    {
        if (live.Streaming == value) return;
        live.Streaming = value;
        // When state gets inconsistent (sidebar says idle, conversation still spinning) this log line is the only way to line up the timeline.
        Log.Write($"对话 {live.Conversation.Id} {(value ? "开始工作" : "这次工作结束")}");
        BroadcastConversations();
    }

    /// <summary>
    /// Open a path: a directory opens the folder, a file opens with its associated program.
    /// Absolute paths shown in the UI are clickable, so there is no copy-paste. Only absolute
    /// paths that exist on this machine are touched; anything else is ignored.
    /// </summary>
    private void RevealPath(CenterConnection sender, JsonObject message)
    {
        var path = message["path"]?.GetValue<string>()?.Trim();
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path))
        {
            sender.Send(new JsonObject { ["type"] = "notice", ["text"] = "这个路径打不开：" + path, ["kind"] = "warning" });
            return;
        }

        if (!Directory.Exists(path) && !File.Exists(path))
        {
            sender.Send(new JsonObject { ["type"] = "notice", ["text"] = "找不到这个路径：" + path, ["kind"] = "warning" });
            return;
        }

        try
        {
            var start = new ProcessStartInfo("explorer.exe") { UseShellExecute = false };
            start.ArgumentList.Add(path);
            Process.Start(start);
        }
        catch (Exception ex)
        {
            Log.Write("打开路径失败 " + path + "：" + ex.Message, ex);
            sender.Send(new JsonObject { ["type"] = "notice", ["text"] = "打不开这个路径，可能被系统挡住了", ["kind"] = "error" });
        }
    }

    private void SendConversationList(CenterConnection sender)
    {
        var items = new JsonArray();
        foreach (var conversation in _store.List())
        {
            bool working;
            lock (_gate)
            {
                working = _live.TryGetValue(conversation.Id, out var live) && live.Streaming;
            }

            items.Add(new JsonObject
            {
                ["id"] = conversation.Id,
                ["title"] = conversation.Title,
                ["cwd"] = conversation.Cwd,
                ["updatedAt"] = conversation.UpdatedAt,
                ["messageCount"] = conversation.MessageCount,
                ["working"] = working,
                ["status"] = working ? "working" : conversation.MessageCount > 0 ? "ready" : "empty",
            });
        }

        sender.Send(new JsonObject
        {
            ["type"] = "conversation_list",
            ["items"] = items,
            ["workspaces"] = new JsonArray(RecentWorkspaces().Select(entry => (JsonNode?)JsonValue.Create(entry)).ToArray()),
        });
    }

    private const int MessagePageSize = 120;

    private void SendState(string id, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        Live? live;
        lock (_gate)
        {
            _live.TryGetValue(id, out live);
        }

        var (messages, total) = _store.MessageWindow(id, MessagePageSize);

        // With no turn running, mark trailing steps without a result as interrupted: a killed
        // process or a closed client leaves such a tail. The UI renders "finished" only when a
        // result exists, so without this it spins forever, even across restarts (state is in the
        // database).
        if (live is null || !live.Streaming)
        {
            MarkInterruptedSteps(messages);
        }

        sender.Send(new JsonObject
        {
            ["type"] = "session_state",
            ["key"] = id,
            ["cwd"] = conversation.Cwd,
            ["title"] = conversation.Title,
            ["state"] = StateWithModel(conversation, live),
            ["messages"] = messages,
            ["messageTotal"] = total,
            ["hasMore"] = total > messages.Count,
            ["stats"] = Parse(conversation.Stats),
        });
    }

    private static void MarkInterruptedSteps(JsonArray messages)
    {
        var answered = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in messages)
        {
            if (node is not JsonObject message) continue;
            if (message["role"]?.GetValue<string>() != "toolResult") continue;
            if (message["toolCallId"]?.GetValue<string>() is { } callId) answered.Add(callId);
        }

        foreach (var node in messages)
        {
            if (node is not JsonObject message) continue;
            if (message["content"] is not JsonArray content) continue;
            foreach (var item in content)
            {
                if (item is not JsonObject block) continue;
                if (block["type"]?.GetValue<string>() != "toolCall") continue;
                var callId = block["id"]?.GetValue<string>();
                if (callId is not null && answered.Contains(callId)) continue;
                block["interrupted"] = true;
            }
        }
    }

    private void SendOlderMessages(string id, JsonNode message, CenterConnection sender)
    {
        var loaded = Math.Max(0, message["loaded"]?.GetValue<int>() ?? 0);
        var (messages, total) = _store.MessageWindow(id, MessagePageSize, loaded);
        sender.Send(new JsonObject
        {
            ["type"] = "older_messages",
            ["key"] = id,
            ["messages"] = messages,
            ["hasMore"] = total > loaded + messages.Count,
        });
    }

    /// <summary>Title, model or thinking level changed: send only those fields, never the messages, so the UI copy is not overwritten.</summary>
    private static JsonObject Settings(Conversation conversation)
    {
        var payload = new JsonObject
        {
            ["type"] = "conversation_settings",
            ["key"] = conversation.Id,
            ["title"] = conversation.Title,
        };

        if (Parse(conversation.Model) is { } model)
        {
            payload["model"] = model.DeepClone();
        }

        if (!string.IsNullOrEmpty(conversation.ThinkingLevel))
        {
            payload["thinkingLevel"] = conversation.ThinkingLevel;
        }

        return payload;
    }

    private void RememberWorkspace(string cwd)
    {
        if (string.IsNullOrWhiteSpace(cwd))
        {
            return;
        }

        var list = RecentWorkspaces();
        list.RemoveAll(entry => string.Equals(entry, cwd, StringComparison.OrdinalIgnoreCase));
        list.Insert(0, cwd);

        var payload = new JsonArray();
        foreach (var entry in list.Take(8))
        {
            payload.Add(entry);
        }

        _store.SetSetting("recent_workspaces", payload.ToJsonString());
    }

    private List<string> RecentWorkspaces()
    {
        if (ParseNode(_store.GetSetting("recent_workspaces")) is not JsonArray stored)
        {
            return new List<string>();
        }

        return stored
            .Select(node => node?.GetValue<string>())
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Select(value => value!)
            .ToList();
    }

    private static JsonArray AgentPayload()
    {
        var agents = new JsonArray();
        foreach (var agent in AgentRegistry.Describe())
        {
            var capabilities = new JsonObject();
            capabilities["tools"] = agent.Capabilities.Tools;
            capabilities["thinkingLevels"] = agent.Capabilities.ThinkingLevels;
            capabilities["models"] = agent.Capabilities.Models;
            capabilities["contextUsage"] = agent.Capabilities.ContextUsage;
            capabilities["compaction"] = agent.Capabilities.Compaction;
            capabilities["extensions"] = agent.Capabilities.Extensions;
            capabilities["skills"] = agent.Capabilities.Skills;
            capabilities["commands"] = agent.Capabilities.Commands;
            capabilities["attachments"] = agent.Capabilities.Attachments;

            var info = new JsonArray();
            foreach (var row in agent.Info)
            {
                info.Add(new JsonObject
                {
                    ["label"] = row.Label,
                    ["value"] = row.Value,
                });
            }

            agents.Add(new JsonObject
            {
                ["id"] = agent.Id,
                ["name"] = agent.Name,
                ["version"] = agent.Version,
                ["ready"] = agent.Ready,
                ["capabilities"] = capabilities,
                ["info"] = info,
            });
        }

        return agents;
    }

    private static void BrowseDirectory(string path, CenterConnection sender)
    {
        var drives = new JsonArray();
        foreach (var drive in DriveInfo.GetDrives())
        {
            try
            {
                if (!drive.IsReady)
                {
                    continue;
                }

                var label = string.IsNullOrWhiteSpace(drive.VolumeLabel)
                    ? drive.Name
                    : $"{drive.VolumeLabel} ({drive.Name.TrimEnd('\\')})";

                drives.Add(new JsonObject
                {
                    ["name"] = label,
                    ["path"] = drive.Name,
                });
            }
            catch (Exception)
            {
                // Reading the volume label of an optical drive or an unplugged removable disk throws; skip it.
            }
        }

        var current = string.Empty;
        string? parent = null;
        var dirs = new JsonArray();
        var error = string.Empty;

        if (!string.IsNullOrWhiteSpace(path))
        {
            try
            {
                var full = Path.GetFullPath(path.Trim().Trim('"'));
                if (Directory.Exists(full))
                {
                    current = full;
                    parent = Directory.GetParent(full)?.FullName;
                    dirs = ListSubdirectories(full);
                }
                else
                {
                    error = "这个目录不存在";
                }
            }
            catch (Exception)
            {
                error = "这个路径打不开";
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "browse_dir",
            ["path"] = current,
            ["parent"] = parent,
            ["error"] = error,
            ["drives"] = drives,
            ["dirs"] = dirs,
        });
    }

    private static JsonArray ListSubdirectories(string folder)
    {
        var items = new JsonArray();
        List<string> entries;

        try
        {
            entries = Directory.EnumerateDirectories(folder).ToList();
        }
        catch (Exception)
        {
            return items;
        }

        foreach (var entry in entries.OrderBy(item => Path.GetFileName(item), StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                var info = new DirectoryInfo(entry);
                if (info.Attributes.HasFlag(FileAttributes.Hidden) || info.Attributes.HasFlag(FileAttributes.System))
                {
                    continue;
                }

                items.Add(new JsonObject
                {
                    ["name"] = info.Name,
                    ["path"] = info.FullName,
                });
            }
            catch (Exception)
            {
                // A directory without permission is skipped on its own; the rest of the level still lists.
            }
        }

        return items;
    }

    private static void SendSkills(string cwd, CenterConnection sender)
    {
        var items = new JsonArray();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var (root, scope) in SkillRoots(cwd))
        {
            List<string> directories;
            try
            {
                if (!Directory.Exists(root))
                {
                    continue;
                }

                directories = Directory.EnumerateDirectories(root, "*", SearchOption.AllDirectories).ToList();
            }
            catch (Exception)
            {
                continue;
            }

            foreach (var directory in directories.OrderBy(path => path, StringComparer.OrdinalIgnoreCase))
            {
                var file = Path.Combine(directory, "SKILL.md");
                if (!File.Exists(file) || !seen.Add(file))
                {
                    continue;
                }

                var skill = ReadSkillHeader(file, Path.GetFileName(directory));
                items.Add(new JsonObject
                {
                    ["name"] = skill.Name,
                    ["description"] = skill.Description,
                    ["path"] = file,
                    ["scope"] = scope,
                    ["commandOnly"] = skill.CommandOnly,
                });
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "skills",
            ["cwd"] = cwd,
            ["items"] = items,
        });
    }

    private static IEnumerable<(string Root, string Scope)> SkillRoots(string cwd)
    {
        var home = CoreSettings.Current.PiHome;
        yield return (Path.Combine(home, ".pi", "agent", "skills"), "用户");
        yield return (Path.Combine(home, ".agents", "skills"), "用户");

        if (string.IsNullOrWhiteSpace(cwd))
        {
            yield break;
        }

        string full;
        try
        {
            full = Path.GetFullPath(cwd);
        }
        catch (Exception)
        {
            yield break;
        }

        yield return (Path.Combine(full, ".pi", "skills"), "项目");
        yield return (Path.Combine(full, ".agents", "skills"), "项目");
    }

    private static (string Name, string Description, bool CommandOnly) ReadSkillHeader(string file, string fallbackName)
    {
        var name = fallbackName;
        var description = string.Empty;
        var commandOnly = false;

        try
        {
            var lines = File.ReadAllLines(file).Take(80).ToList();
            if (lines.Count == 0 || lines[0].Trim() != "---")
            {
                return (name, description, commandOnly);
            }

            for (var index = 1; index < lines.Count; index++)
            {
                var line = lines[index];
                if (line.Trim() == "---")
                {
                    break;
                }

                var colon = line.IndexOf(':');
                if (colon <= 0)
                {
                    continue;
                }

                var key = line[..colon].Trim().ToLowerInvariant();
                var value = line[(colon + 1)..].Trim();

                if (key == "disable-model-invocation")
                {
                    commandOnly = value.Equals("true", StringComparison.OrdinalIgnoreCase);
                    continue;
                }

                if (key == "name" && value.Length > 0)
                {
                    name = Unquote(value);
                    continue;
                }

                if (key != "description")
                {
                    continue;
                }

                // The description may be a folded block (>, |); collect the indented lines below it.
                if (value is ">" or ">-" or "|" or "|-")
                {
                    var parts = new List<string>();
                    while (index + 1 < lines.Count)
                    {
                        var next = lines[index + 1];
                        if (next.Trim().Length == 0)
                        {
                            index++;
                            continue;
                        }

                        if (next.StartsWith(" ", StringComparison.Ordinal) || next.StartsWith('\t'))
                        {
                            parts.Add(next.Trim());
                            index++;
                            continue;
                        }

                        break;
                    }

                    description = string.Join(" ", parts);
                }
                else
                {
                    description = Unquote(value);
                }
            }
        }
        catch (Exception)
        {
            // An unreadable file simply has no description; one bad file must not take down the whole listing.
        }

        return (name, description, commandOnly);
    }

    private static string Unquote(string value)
    {
        if (value.Length >= 2 &&
            ((value[0] == '"' && value[^1] == '"') || (value[0] == '\'' && value[^1] == '\'')))
        {
            return value[1..^1];
        }

        return value;
    }

    /// <summary>
    /// Check for updates 20s after start, then every 6 hours. Say nothing when the check
    /// fails: a dead network should not leave a red dot in the UI.
    /// </summary>
    public void StartUpdateLoop()
    {
        _ = Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromSeconds(20)).ConfigureAwait(false);
            while (true)
            {
                try
                {
                    await CheckUpdatesAsync(force: true).ConfigureAwait(false);
                }
                catch (Exception error)
                {
                    Log.Write($"检查更新失败：{error.Message}");
                }

                await Task.Delay(TimeSpan.FromHours(6)).ConfigureAwait(false);
            }
        });
    }

    /// <summary>
    /// Upgrade: Pi first, then its extensions. One at a time. When conversations are running
    /// the user has to confirm (<paramref name="stopRunning"/>); on confirm they are stopped
    /// first, because the upgrade deletes older version directories that live processes
    /// still point at.
    /// </summary>
    private async Task UpgradePiAsync(bool stopRunning)
    {
        if (_upgrader.Busy)
        {
            Broadcast(JobFailed("已经在升级了，等这一次跑完"));
            return;
        }

        var running = _live.Values.Where(state => state.Streaming).ToList();
        if (running.Count > 0)
        {
            if (!stopRunning)
            {
                // The UI already asked the user; this is only a safety net so a click never looks ignored.
                Broadcast(JobFailed("现在有对话正在跑。要马上升级就先停下它们，或者等这一轮结束。"));
                return;
            }

            Broadcast(new JsonObject
            {
                ["type"] = "update_job",
                ["state"] = "running",
                ["text"] = $"先把 {running.Count} 个正在跑的对话停下…",
            });
            await StopAllForUpgradeAsync(running).ConfigureAwait(false);
        }

        // If it was never checked, check now: clicking before the first round must not be answered with "nothing to upgrade".
        var before = _updates.Current();
        if (before["checkedAt"] is null)
        {
            before = await _updates.CheckAsync(force: true).ConfigureAwait(false);
            Broadcast(WithModels(before));
        }

        var pi = before["pi"];
        var from = pi?["installed"]?.GetValue<string>() ?? string.Empty;
        var to = pi?["latest"]?.GetValue<string>() ?? string.Empty;
        var piOutdated = pi?["hasUpdate"]?.GetValue<bool>() == true;
        var stale = (before["packages"] as JsonArray)?
            .Count(item => item?["hasUpdate"]?.GetValue<bool>() == true) ?? 0;

        if (!piOutdated && stale == 0)
        {
            Broadcast(JobFailed("没有要升级的东西"));
            return;
        }

        if (piOutdated)
        {
            Broadcast(JobRunning("Pi", from, to));
            var (ok, message) = await _upgrader.RunAsync(new[] { "update", "--self" }).ConfigureAwait(false);
            if (!ok)
            {
                var still = from.Length > 0 ? $"，还在 {from}" : string.Empty;
                Broadcast(JobFailed($"升级没成功：{message}{still}"));
                return;
            }
        }

        if (stale > 0)
        {
            Broadcast(JobRunning("extensions", string.Empty, string.Empty));
            var (ok, message) = await _upgrader.RunAsync(new[] { "update", "--extensions" }).ConfigureAwait(false);
            if (!ok)
            {
                Broadcast(JobFailed($"扩展没更新成功：{message}"));
                return;
            }
        }

        // Report the result first so the card flips immediately, without waiting for a re-check round trip.
        var installed = to.Length > 0 ? to : from;
        Broadcast(new JsonObject
        {
            ["type"] = "update_job",
            ["state"] = "done",
            ["text"] = piOutdated && stale > 0
                ? $"Pi 已升级到 {installed}，{stale} 个扩展也更新好了"
                : piOutdated
                    ? $"Pi 已升级到 {installed}，新开的对话就用这个版本"
                    : $"{stale} 个扩展已更新",
        });

        // Then re-check so versions and the banner catch up (and confirm the upgrade really happened).
        Broadcast(WithModels(await _updates.CheckAsync(force: true).ConfigureAwait(false)));
    }

    private static JsonObject JobRunning(string target, string from, string to) => new()
    {
        ["type"] = "update_job",
        ["state"] = "running",
        ["target"] = target,
        ["from"] = from,
        ["to"] = to,
    };

    private static JsonObject JobFailed(string text) => new()
    {
        ["type"] = "update_job",
        ["state"] = "failed",
        ["text"] = text,
    };

    /// <summary>The update message also carries the model list status: the settings "runtime" card shows it.</summary>
    private JsonObject WithModels(JsonObject snapshot)
    {
        var copy = snapshot.DeepClone().AsObject();
        var models = Parse(_store.GetSetting("models"));
        var cachedAt = long.TryParse(_store.GetSetting("modelsAt"), out var stamp) ? stamp : 0;
        copy["models"] = new JsonObject
        {
            ["count"] = (models?["models"] as JsonArray)?.Count ?? 0,
            ["cachedAt"] = cachedAt > 0
                ? DateTimeOffset.FromUnixTimeMilliseconds(cachedAt).ToString("o")
                : null,
        };
        return copy;
    }

    private async Task CheckUpdatesAsync(bool force)
    {
        var snapshot = await _updates.CheckAsync(force).ConfigureAwait(false);
        Broadcast(WithModels(snapshot));
    }

    /// <summary>
    /// Extensions page: packages declared in the Pi config (installed or not, which version),
    /// plus the extension commands Pi reported for the current workspace.
    /// </summary>
    private async Task SendExtensionsAsync(string cwd, CenterConnection sender)
    {
        var home = CoreSettings.Current.PiHome;
        var settingsPath = Path.Combine(home, ".pi", "agent", "settings.json");
        var problems = new JsonArray();
        var packages = new JsonArray();
        var declared = new List<string>();

        try
        {
            if (File.Exists(settingsPath) &&
                JsonNode.Parse(File.ReadAllText(settingsPath)) is JsonObject settings &&
                settings["packages"] is JsonArray list)
            {
                foreach (var entry in list)
                {
                    var text = entry?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        declared.Add(text!);
                    }
                }
            }
        }
        catch (Exception)
        {
            problems.Add("读不出 Pi 的扩展配置");
        }

        foreach (var source in declared)
        {
            var (kind, name) = SplitPackageSource(source);
            var directory = PackageDirectory(home, kind, name);
            packages.Add(new JsonObject
            {
                ["source"] = source,
                ["kind"] = kind,
                ["name"] = name,
                ["path"] = directory ?? string.Empty,
                ["installed"] = directory is not null && Directory.Exists(directory),
                ["version"] = directory is null ? string.Empty : ReadPackageVersion(directory),
            });
        }

        // Extension commands come from cache only: do not quietly start a Pi session just to list
        // them. Once a conversation is opened and / is typed in the composer, Core has the cache
        // for that workspace.
        var commands = new JsonArray();
        if (!string.IsNullOrWhiteSpace(cwd) &&
            ParseNode(_store.GetSetting("commands:" + cwd.ToLowerInvariant())) is JsonArray cached)
        {
            foreach (var entry in cached.OfType<JsonObject>())
            {
                if (entry["source"]?.GetValue<string>() != "extension")
                {
                    continue;
                }

                commands.Add(new JsonObject
                {
                    ["name"] = entry["name"]?.GetValue<string>() ?? string.Empty,
                    ["description"] = entry["description"]?.GetValue<string>() ?? string.Empty,
                    ["scope"] = (entry["sourceInfo"] as JsonObject)?["scope"]?.GetValue<string>() ?? string.Empty,
                });
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "extensions",
            ["cwd"] = cwd,
            ["settingsPath"] = settingsPath,
            ["packages"] = packages,
            ["commands"] = commands,
            ["problems"] = problems,
        });

        await Task.CompletedTask;
    }

    private static (string Kind, string Name) SplitPackageSource(string source)
    {
        if (source.StartsWith("npm:", StringComparison.OrdinalIgnoreCase))
        {
            return ("npm", source[4..].Trim());
        }

        if (source.StartsWith("git:", StringComparison.OrdinalIgnoreCase))
        {
            var rest = source[4..].Trim();
            var at = rest.LastIndexOf('@');
            if (at > rest.LastIndexOf('/'))
            {
                rest = rest[..at];
            }

            return ("git", rest);
        }

        return ("path", source.Trim());
    }

    private static string? PackageDirectory(string home, string kind, string name)
    {
        return kind switch
        {
            "npm" => Path.Combine(home, ".pi", "agent", "npm", "node_modules", name),
            "git" => Path.Combine(home, ".pi", "agent", "git", name),
            "path" => name,
            _ => null,
        };
    }

    private static string ReadPackageVersion(string directory)
    {
        try
        {
            var manifest = Path.Combine(directory, "package.json");
            if (File.Exists(manifest) &&
                JsonNode.Parse(File.ReadAllText(manifest)) is JsonObject json)
            {
                return json["version"]?.GetValue<string>() ?? string.Empty;
            }
        }
        catch (Exception)
        {
        }

        return string.Empty;
    }

    /// <summary>
    /// Custom styles live in Core, so another device sees the same set; changes are pushed to every connected client and apply at once.
    /// </summary>
    private void SetCustomCss(string css)
    {
        _store.SetSetting("custom_css", css);
        Broadcast(new JsonObject
        {
            ["type"] = "css",
            ["css"] = css,
        });
    }

    private static void ReadLog(int lines, CenterConnection sender)
    {
        var tail = Math.Clamp(lines, 20, 500);
        var path = Log.FilePath;
        var text = string.Empty;

        try
        {
            if (File.Exists(path))
            {
                text = string.Join('\n', File.ReadLines(path).TakeLast(tail));
            }
        }
        catch (Exception ex)
        {
            text = "日志读不出来：" + ex.Message;
        }

        sender.Send(new JsonObject
        {
            ["type"] = "log_tail",
            ["path"] = path,
            ["text"] = text,
        });
    }

    private void SearchConversations(string query, CenterConnection sender)
    {
        var hits = _store.Search(query);
        var items = new JsonArray();

        foreach (var (conversation, snippet) in hits)
        {
            items.Add(new JsonObject
            {
                ["id"] = conversation.Id,
                ["title"] = conversation.Title,
                ["cwd"] = conversation.Cwd,
                ["updatedAt"] = conversation.UpdatedAt,
                ["messageCount"] = conversation.MessageCount,
                ["snippet"] = snippet,
            });
        }

        sender.Send(new JsonObject
        {
            ["type"] = "search_results",
            ["query"] = query,
            ["items"] = items,
        });
    }

    /// <summary>Check the directory exists before creating a conversation, so a broken workspace does not surface only after the session is created.</summary>
    private static void CheckPath(string path, CenterConnection sender)
    {
        var cleaned = path.Trim().Trim('"');
        var exists = false;
        var isDirectory = false;
        var reason = string.Empty;

        if (cleaned.Length == 0)
        {
            reason = "先填一个目录";
        }
        else
        {
            try
            {
                var full = Path.GetFullPath(cleaned);
                exists = Directory.Exists(full) || File.Exists(full);
                isDirectory = Directory.Exists(full);
                if (!exists)
                {
                    reason = "这个目录不存在";
                }
                else if (!isDirectory)
                {
                    reason = "这个路径是个文件，不是目录";
                }
                else
                {
                    cleaned = full;
                }
            }
            catch (Exception)
            {
                reason = "这个路径写不出合法路径";
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "path_check",
            ["path"] = cleaned,
            ["exists"] = exists && isDirectory,
            ["reason"] = reason,
        });
    }

    /// <summary>Workspace file browsing: read-only, and paths may not leave the workspace.</summary>
    private void ListDirectory(string id, JsonObject message, CenterConnection sender)
    {
        const int limit = 500;
        var conversation = RequireConversation(id);
        var relative = message["path"]?.GetValue<string>() ?? string.Empty;
        var target = ResolveInWorkspace(conversation.Cwd, relative);
        var items = new JsonArray();

        if (target is not null && Directory.Exists(target))
        {
            try
            {
                var entries = new List<(string Name, bool IsDirectory, long Size, DateTime Modified)>();
                foreach (var directory in Directory.EnumerateDirectories(target))
                {
                    entries.Add((Path.GetFileName(directory), true, 0, SafeModified(directory)));
                }

                foreach (var file in Directory.EnumerateFiles(target))
                {
                    entries.Add((Path.GetFileName(file), false, SafeSize(file), SafeModified(file)));
                }

                foreach (var entry in entries
                             .OrderBy(entry => entry.IsDirectory ? 0 : 1)
                             .ThenBy(entry => entry.Name, StringComparer.OrdinalIgnoreCase)
                             .Take(limit))
                {
                    var childRelative = string.IsNullOrEmpty(relative)
                        ? entry.Name
                        : relative.TrimEnd('/') + "/" + entry.Name;

                    items.Add(new JsonObject
                    {
                        ["name"] = entry.Name,
                        ["path"] = childRelative,
                        ["dir"] = entry.IsDirectory,
                        ["size"] = entry.Size,
                        ["modified"] = entry.Modified.ToString("O"),
                    });
                }
            }
            catch (Exception ex)
            {
                Log.Write($"列目录失败：{target}", ex);
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "dir_listing",
            ["key"] = id,
            ["path"] = relative,
            ["items"] = items,
            ["exists"] = target is not null && Directory.Exists(target),
        });
    }

    /// <summary>Read a text file for the UI. Binary and oversized files are refused with a reason instead of guessed at.</summary>
    private void ReadFile(string id, JsonObject message, CenterConnection sender)
    {
        const long maxBytes = 512 * 1024;
        var conversation = RequireConversation(id);
        var relative = message["path"]?.GetValue<string>() ?? string.Empty;
        var target = ResolveInWorkspace(conversation.Cwd, relative);

        string? content = null;
        string? reason = null;

        if (target is null || !File.Exists(target))
        {
            reason = "找不到这个文件";
        }
        else
        {
            var info = new FileInfo(target);
            if (info.Length > maxBytes)
            {
                reason = "文件超过 512 KB，没有打开";
            }
            else
            {
                try
                {
                    var bytes = File.ReadAllBytes(target);
                    var probe = bytes.AsSpan(0, Math.Min(bytes.Length, 8 * 1024));
                    if (probe.IndexOf((byte)0) >= 0)
                    {
                        reason = "看起来是二进制文件，没有打开";
                    }
                    else
                    {
                        content = System.Text.Encoding.UTF8.GetString(bytes);
                    }
                }
                catch (Exception ex)
                {
                    Log.Write($"读文件失败：{target}", ex);
                    reason = "读不出来：" + ex.Message;
                }
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "file_content",
            ["key"] = id,
            ["path"] = relative,
            ["text"] = content,
            ["reason"] = reason,
        });
    }

    /// <summary>Resolve a relative path inside the workspace. Escapes (.., absolute paths pointing outside) return null.</summary>
    private static string? ResolveInWorkspace(string cwd, string relative)
    {
        try
        {
            var root = Path.GetFullPath(cwd);
            var rootWithSep = root.EndsWith(Path.DirectorySeparatorChar)
                ? root
                : root + Path.DirectorySeparatorChar;
            var target = Path.GetFullPath(Path.Combine(root, relative.Replace('\\', '/')));

            if (string.Equals(target, root, StringComparison.OrdinalIgnoreCase))
            {
                return target;
            }

            return target.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) ? target : null;
        }
        catch
        {
            return null;
        }
    }

    private static long SafeSize(string path)
    {
        try
        {
            return new FileInfo(path).Length;
        }
        catch
        {
            return 0;
        }
    }

    private static DateTime SafeModified(string path)
    {
        try
        {
            return File.GetLastWriteTime(path);
        }
        catch
        {
            return DateTime.MinValue;
        }
    }

    private async Task SendCommandsAsync(string id, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        var cacheKey = "commands:" + conversation.Cwd.ToLowerInvariant();
        if (ParseNode(_store.GetSetting(cacheKey)) is JsonArray cached)
        {
            sender.Send(new JsonObject
            {
                ["type"] = "commands",
                ["key"] = id,
                ["items"] = cached.DeepClone(),
            });
            return;
        }

        var live = EnsureLive(conversation);
        var response = await live.Session.SendAsync(new JsonObject { ["type"] = "get_commands" });
        var commands = Data(response)?["commands"] as JsonArray;
        if (commands is not null)
        {
            _store.SetSetting(cacheKey, commands.ToJsonString());
        }

        sender.Send(new JsonObject
        {
            ["type"] = "commands",
            ["key"] = id,
            ["items"] = commands?.DeepClone() ?? new JsonArray(),
        });
    }

    /// <summary>
    /// Path completion for @ in the composer. Does not go through Pi: Core scans the
    /// workspace itself, so completion reflects the machine the conversation runs on.
    /// </summary>
    private void CompleteFiles(string id, JsonObject message, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        var query = message["query"]?.GetValue<string>() ?? string.Empty;
        var items = new JsonArray();

        var normalized = query.Replace('\\', '/');
        var slash = normalized.LastIndexOf('/');
        var dirPart = slash >= 0 ? normalized[..(slash + 1)] : string.Empty;
        var prefix = slash >= 0 ? normalized[(slash + 1)..] : normalized;

        var root = Path.GetFullPath(conversation.Cwd);
        var baseDir = Path.GetFullPath(Path.Combine(root, dirPart.TrimEnd('/')));

        // Only paths inside the workspace are offered.
        var rootWithSep = root.EndsWith(Path.DirectorySeparatorChar)
            ? root
            : root + Path.DirectorySeparatorChar;
        if (!baseDir.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(baseDir, root, StringComparison.OrdinalIgnoreCase))
        {
            sender.Send(new JsonObject { ["type"] = "file_completions", ["key"] = id, ["query"] = query, ["items"] = items });
            return;
        }

        if (Directory.Exists(baseDir))
        {
            var entries = new List<(string Name, bool IsDirectory)>();
            try
            {
                foreach (var directory in Directory.EnumerateDirectories(baseDir))
                {
                    entries.Add((Path.GetFileName(directory), true));
                }

                foreach (var file in Directory.EnumerateFiles(baseDir))
                {
                    entries.Add((Path.GetFileName(file), false));
                }
            }
            catch (Exception ex)
            {
                Log.Write($"补全时读目录失败：{baseDir}", ex);
            }

            foreach (var entry in entries
                         .Where(entry => entry.Name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                         .OrderBy(entry => entry.IsDirectory ? 0 : 1)
                         .ThenBy(entry => entry.Name, StringComparer.OrdinalIgnoreCase)
                         .Take(60))
            {
                items.Add(new JsonObject
                {
                    ["path"] = dirPart + entry.Name + (entry.IsDirectory ? "/" : string.Empty),
                    ["dir"] = entry.IsDirectory,
                });
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "file_completions",
            ["key"] = id,
            ["query"] = query,
            ["items"] = items,
        });
    }

    /// <summary>Send usage only, never thread content: the UI asks once after settling, and a stale copy from the database must not overwrite the streamed result.</summary>
    /// <summary>Git snapshot of the workspace. Read-only: the UI draws the branch pill from it, this never writes the repository.</summary>
    private async Task SendGitStatusAsync(string id, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        var snapshot = await GitProbe.SnapshotAsync(conversation.Cwd).ConfigureAwait(false);
        sender.Send(new JsonObject
        {
            ["type"] = "git_status",
            ["key"] = id,
            ["data"] = snapshot,
        });
    }

    private async Task SendStatsAsync(string id, CenterConnection sender)
    {
        RequireConversation(id);
        Live? live;
        lock (_gate)
        {
            _live.TryGetValue(id, out live);
        }

        if (live is not null && live.Session.IsRunning)
        {
            var data = await QueryLiveStatsAsync(live);
            if (data is not null)
            {
                _store.SaveTurn(id, null, data, null);
                Broadcast(new JsonObject
                {
                    ["type"] = "stats",
                    ["key"] = id,
                    ["data"] = data.DeepClone(),
                });
                return;
            }
        }

        sender.Send(new JsonObject
        {
            ["type"] = "stats",
            ["key"] = id,
            ["data"] = Parse(RequireConversation(id).Stats),
        });
    }

    /// <summary>
    /// Fill in Pi own default (settings.json defaultProvider + defaultModel) when the
    /// conversation never picked a model. Otherwise the UI falls back to the first entry of
    /// the model list and shows a model that is not the one running.
    /// </summary>
    private JsonObject StateWithModel(Conversation conversation, Live? live)
    {
        var state = BuildState(conversation, live?.Streaming == true, live is null ? null : QueueEntries(live));
        if (!state.ContainsKey("model") && PiDefaultModel() is { } fallback)
        {
            state["model"] = fallback;
        }

        return state;
    }

    private JsonObject? PiDefaultModel()
    {
        var agent = CoreSettings.Current.Agent(AgentRegistry.PiId);
        var directory = agent?.Directory;
        if (string.IsNullOrWhiteSpace(directory)) return null;

        var path = Path.Combine(directory, "settings.json");
        string? provider = null;
        string? modelId = null;
        try
        {
            var settings = JsonNode.Parse(File.ReadAllText(path)) as JsonObject;
            provider = settings?["defaultProvider"]?.GetValue<string>();
            modelId = settings?["defaultModel"]?.GetValue<string>();
        }
        catch
        {
            return null;
        }

        if (string.IsNullOrWhiteSpace(modelId))
        {
            return null;
        }

        if (Parse(_store.GetSetting("models")) is JsonObject cached
            && cached["models"] is JsonArray entries)
        {
            foreach (var entry in entries)
            {
                if (entry is not JsonObject model) continue;
                if (model["id"]?.GetValue<string>() != modelId) continue;
                if (provider is not null && model["provider"]?.GetValue<string>() != provider) continue;
                return (JsonObject)model.DeepClone();
            }
        }

        var bare = new JsonObject { ["id"] = modelId, ["name"] = modelId };
        if (!string.IsNullOrWhiteSpace(provider)) bare["provider"] = provider;
        return bare;
    }

    private static JsonObject BuildState(Conversation conversation, bool streaming, JsonArray? queue)
    {
        var state = new JsonObject
        {
            ["sessionName"] = conversation.Title,
            ["isStreaming"] = streaming,
        };

        if (queue is not null)
        {
            state["queue"] = queue;
        }

        if (Parse(conversation.Model) is { } model)
        {
            state["model"] = model;
        }

        if (!string.IsNullOrEmpty(conversation.ThinkingLevel))
        {
            state["thinkingLevel"] = conversation.ThinkingLevel;
        }

        return state;
    }

    private async Task NewConversationAsync(JsonObject message, CenterConnection sender)
    {
        var cwd = message["cwd"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(cwd) || !Directory.Exists(cwd))
        {
            throw new InvalidOperationException($"工作目录不存在：{cwd}");
        }

        var title = message["title"]?.GetValue<string>();
        var conversation = _store.Create(cwd, title);
        InheritLastSettings(conversation);

        var inherited = RequireConversation(conversation.Id);
        var chosen = new JsonObject();
        if (Parse(inherited.Model) is { } inheritedModel)
        {
            chosen["model"] = inheritedModel.DeepClone();
        }
        if (!string.IsNullOrEmpty(inherited.ThinkingLevel))
        {
            chosen["thinkingLevel"] = inherited.ThinkingLevel;
        }

        var explicitChoice = false;
        if (message["model"] is JsonObject model
            && model["id"]?.GetValue<string>() is { Length: > 0 } modelId)
        {
            var provider = model["provider"]?.GetValue<string>() ?? string.Empty;
            var selected = new JsonObject { ["id"] = modelId };
            if (provider.Length > 0)
            {
                selected["provider"] = provider;
            }
            if (model["name"]?.GetValue<string>() is { Length: > 0 } name)
            {
                selected["name"] = name;
            }
            chosen["model"] = selected;
            RememberRecentModel(provider, modelId);
            explicitChoice = true;
        }
        if (message["thinkingLevel"]?.GetValue<string>() is { Length: > 0 } level)
        {
            chosen["thinkingLevel"] = level;
            explicitChoice = true;
        }
        if (explicitChoice)
        {
            RememberLastSettings(chosen);
            _store.SaveTurn(conversation.Id, null, null, chosen);
        }

        RememberWorkspace(conversation.Cwd);
        Log.Write($"新对话 {conversation.Id} cwd={cwd}");
        SendState(conversation.Id, sender);
        BroadcastConversations();
    }

    private void RenameConversation(string id, JsonObject message, CenterConnection sender)
    {
        RequireConversation(id);
        var title = message["title"]?.GetValue<string>()?.Trim();
        if (string.IsNullOrEmpty(title))
        {
            throw new InvalidOperationException("标题不能为空。");
        }

        _store.Rename(id, title);
        var updated = RequireConversation(id);
        Broadcast(Settings(updated));
        BroadcastConversations();
    }

    private async Task DeleteConversationAsync(string id)
    {
        Live? live;
        lock (_gate)
        {
            _live.Remove(id, out live);
        }

        if (live is not null)
        {
            await live.Session.DisposeAsync();
        }

        StopTerminalInternal(id);
        _store.Delete(id);
        Log.Write($"删除对话 {id}（Pi 那边的会话文件保留在原处）");
    }

    private Live EnsureLive(Conversation conversation)
    {
        lock (_gate)
        {
            if (_live.TryGetValue(conversation.Id, out var existing) && existing.Session.IsRunning)
            {
                return existing;
            }
        }

        if (!Directory.Exists(conversation.Cwd))
        {
            throw new InvalidOperationException(
                $"这个对话的工作目录不在了（{conversation.Cwd}），历史还能看，但没法继续聊。");
        }

        var resume = conversation.PiSessionFile;
        if (!string.IsNullOrEmpty(resume) && !File.Exists(resume))
        {
            // The Pi-side record is gone: history is still in Core, it just cannot resume that context.
            Log.Write($"对话 {conversation.Id} 的 Pi 会话文件已不存在，改开新会话：{resume}");
            resume = null;
        }

        var session = PiSession.Start(conversation.Cwd, resume, conversation.Id);
        var live = new Live
        {
            Conversation = conversation,
            Session = session,
            PiVersion = PiLocator.CurrentVersion(),
        };
        Log.Write($"对话 {conversation.Id} 起子进程 cwd={conversation.Cwd} resume={resume ?? "（新建）"}");

        session.RecordReceived += record =>
        {
            live.LastEventAt = DateTimeOffset.UtcNow;
            var name = record["type"]?.GetValue<string>();
            if (name == "agent_start")
            {
                SetStreaming(live, true);
                // A new turn starts with an empty set, so the dedup set does not grow forever.
                lock (live.Persisted)
                {
                    live.Persisted.Clear();
                }
            }
            else if (name == "turn_end")
            {
                // One turn (this model answer plus its tool calls) ended. Queued input is handed to Pi
                // here, with streamingBehavior: "steer", which Pi adopts before the next model call.
                // Waiting for agent_settled would delay it by however long the whole turn takes, which
                // defeats the point of "append".
                if (live.Streaming && !live.StopRequested) _ = DeliverQueuedAsync(live, steering: true);
            }
            else if (name == "agent_end")
            {
                // Deliberately does NOT clear "busy". agent_end only ends one underlying run; retries,
                // overflow recovery, compaction, steering and follow-ups may follow (Pi rpc docs say so).
                // Clearing here makes the sidebar report "idle" while work continues. Only agent_settled
                // means Pi will not continue on its own.
            }
            else if (name == "agent_settled")
            {
                // The delegated turn is over: from now on this conversation may delegate again.
                live.Delegated = false;
                SetStreaming(live, false);
                _ = PersistTurnAsync(live);

                // Do not resume work for a user who pressed stop: queued input stays in the panel, they decide whether to send or drop it.
                var aborted = record["aborted"]?.GetValue<bool>() == true;
                live.StopRequested = false;
                if (!aborted) _ = DeliverQueuedAsync(live);
            }
            else if (name == "message_end")
            {
                // User messages and every model output are persisted as they arrive: if the user
                // switches conversations mid-turn and comes back, the thread is not blank.
                AppendLiveMessage(live, record["message"] as JsonObject);
                AskLiveStats(live);
            }
            else if (name == "tool_execution_end")
            {
                AppendLiveMessage(live, ToolResultMessage(record));
                AskLiveStats(live);
            }

            Broadcast(new JsonObject
            {
                ["type"] = "event",
                ["key"] = conversation.Id,
                ["event"] = record.DeepClone(),
            });
        };

        session.Exited += (code, stderr) =>
        {
            lock (_gate)
            {
                if (_live.TryGetValue(conversation.Id, out var current) && ReferenceEquals(current.Session, session))
                {
                    _live.Remove(conversation.Id);
                }
            }

            Log.Write($"对话 {conversation.Id} 子进程退出 code={code} stderr={stderr.Replace(Environment.NewLine, " | ")}");

            // Processes we closed ourselves (restart for a model-list refresh, service shutdown) are
            // not failures: Pi exits normally with code=0, and broadcasting that makes the UI claim
            // "Pi runtime exited", which is a false alarm. Log only.
            if (session.ClosedByUs)
            {
                return;
            }

            Broadcast(new JsonObject
            {
                ["type"] = "process_exit",
                ["key"] = conversation.Id,
                ["code"] = code,
                ["stderr"] = stderr,
            });
        };

        lock (_gate)
        {
            _live[conversation.Id] = live;
        }

        // Record the default model and thinking level as soon as the subprocess starts, so opening this conversation later needs no extra query.
        _ = CaptureSettingsAsync(live);
        Broadcast(new JsonObject { ["type"] = "conversation_saved", ["key"] = conversation.Id });

        return live;
    }

    private void AppendLiveMessage(Live live, JsonObject? message)
    {
        if (message is null)
        {
            return;
        }

        var role = message["role"]?.GetValue<string>();
        if (role is not ("user" or "assistant" or "toolResult"))
        {
            return;
        }

        // Tool results dedup by call id, everything else by timestamp; with no id available write it anyway, an extra row beats a missing one.
        var identity = role == "toolResult"
            ? message["toolCallId"]?.GetValue<string>()
            : message["timestamp"]?.ToJsonString();

        lock (live.Persisted)
        {
            if (!string.IsNullOrEmpty(identity) && !live.Persisted.Add(role + ":" + identity))
            {
                return;
            }
        }

        try
        {
            _store.AppendMessages(live.Conversation.Id, new JsonNode?[] { message.DeepClone() });
        }
        catch (Exception ex)
        {
            // A failed write only shortens history; it must not take down the turn that is running.
            Log.Write($"对话 {live.Conversation.Id} 追加消息失败", ex);
        }
    }

    /// <summary>
    /// Convert a tool-result event into the Pi message shape, matching the stored one, so
    /// switching back mid-turn and reading later render through the same path.
    /// </summary>
    private static JsonObject? ToolResultMessage(JsonObject record)
    {
        var id = record["toolCallId"]?.GetValue<string>();
        if (string.IsNullOrEmpty(id))
        {
            return null;
        }

        return new JsonObject
        {
            ["role"] = "toolResult",
            ["toolCallId"] = id,
            ["toolName"] = record["toolName"]?.GetValue<string>(),
            ["content"] = record["result"] is JsonObject result && result["content"] is JsonArray content
                ? content.DeepClone()
                : new JsonArray(),
            ["isError"] = record["isError"]?.GetValue<bool>() ?? false,
            ["durationMs"] = record["durationMs"]?.GetValue<long>() ?? 0,
            ["timestamp"] = DateTimeOffset.Now.ToUnixTimeMilliseconds(),
        };
    }

    /// <summary>
    /// While a turn runs, usage (tokens / context share) has to move too. Ask Pi once after
    /// each output segment and each tool call, throttled to 3s, and skip quietly when it does
    /// not answer. Persisting still waits for the end of the turn (PersistTurnAsync); this
    /// only pushes to the UI.
    /// </summary>
    private void AskLiveStats(Live live)
    {
        var now = DateTimeOffset.UtcNow;
        if (now - live.StatsAskedAt < TimeSpan.FromSeconds(3)) return;
        live.StatsAskedAt = now;
        _ = RefreshLiveStatsAsync(live);
    }

    private async Task<JsonObject?> QueryLiveStatsAsync(Live live)
    {
        try
        {
            var stats = await live.Session.SendAsync(
                new JsonObject { ["type"] = "get_session_stats" },
                TimeSpan.FromSeconds(5));
            return Data(stats);
        }
        catch (Exception error)
        {
            // Pi being busy during a long command is normal: back off 30s instead of logging a line on every throttle tick.
            live.StatsAskedAt = DateTimeOffset.UtcNow.AddSeconds(30);
            Log.Write($"对话 {live.Conversation.Id} 刷新用量失败：{error.Message}");
            return null;
        }
    }

    private async Task RefreshLiveStatsAsync(Live live)
    {
        var data = await QueryLiveStatsAsync(live);
        if (data is null) return;
        Broadcast(new JsonObject
        {
            ["type"] = "stats",
            ["key"] = live.Conversation.Id,
            ["data"] = data.DeepClone(),
        });
    }
    private async Task PersistTurnAsync(Live live)
    {
        try
        {
            var messages = await live.Session.SendAsync(new JsonObject { ["type"] = "get_messages" });
            var stats = await live.Session.SendAsync(new JsonObject { ["type"] = "get_session_stats" });
            var state = await live.Session.SendAsync(new JsonObject { ["type"] = "get_state" });

            var data = Data(messages);
            var stored = data?["messages"] as JsonArray;
            var conversation = _store.Get(live.Conversation.Id);
            var title = string.IsNullOrEmpty(conversation?.Title)
                ? DeriveTitleFrom(stored)
                : null;

            var statsData = Data(stats);
            _store.SaveTurn(live.Conversation.Id, stored, statsData, Data(state), title);

            // Push the latest usage right after persisting, so the UI does not wait for the next refresh.
            Broadcast(new JsonObject
            {
                ["type"] = "stats",
                ["key"] = live.Conversation.Id,
                ["data"] = statsData?.DeepClone(),
            });
            Broadcast(new JsonObject
            {
                ["type"] = "conversation_saved",
                ["key"] = live.Conversation.Id,
            });
        }
        catch (Exception ex)
        {
            // A failed write only loses a slice of history; the conversation itself must not die.
            Log.Write($"对话 {live.Conversation.Id} 保存失败", ex);
        }
    }

    private static string? DeriveTitleFrom(JsonArray? messages)
    {
        if (messages is null)
        {
            return null;
        }

        foreach (var node in messages)
        {
            if (node is not JsonObject message || message["role"]?.GetValue<string>() != "user")
            {
                continue;
            }

            var text = message["content"] switch
            {
                JsonValue value => value.ToString(),
                JsonArray blocks => string.Join(" ", blocks
                    .OfType<JsonObject>()
                    .Where(block => block["type"]?.GetValue<string>() == "text")
                    .Select(block => block["text"]?.GetValue<string>())),
                _ => null,
            };

            if (string.IsNullOrWhiteSpace(text))
            {
                continue;
            }

            var firstLine = text.Split('\n')[0].Trim();
            return firstLine.Length > 40 ? firstLine[..40] + "…" : firstLine;
        }

        return null;
    }

    /// <summary>
    /// After an upgrade the subprocess of an old conversation still points at the previous
    /// version directory: Pi upgrade only moves the <c>current-version</c> pointer, running
    /// processes keep the old code. Compare before prompting and restart on mismatch; Pi
    /// resumes the same session file, so history is safe. Only done while idle, never in the
    /// middle of a turn.
    /// </summary>
    /// <summary>
    /// Close the Pi subprocess of every idle conversation (no restart; EnsureLive starts a
    /// fresh one on next use). Used when the model list may have changed: Pi never re-reads
    /// models.json, so an old process keeps returning the old list. Working conversations are
    /// skipped; callers after <paramref name="exceptId"/> restart on their own.
    /// </summary>
    private async Task RestartIdleSessionsAsync(string exceptId)
    {
        Live[] entries;
        lock (_gate)
        {
            entries = _live.Values.Where(entry => !entry.Streaming).ToArray();
            foreach (var entry in entries)
            {
                _live.Remove(entry.Conversation.Id);
            }
        }

        foreach (var entry in entries)
        {
            try
            {
                await entry.Session.DisposeAsync();
            }
            catch (Exception error)
            {
                Log.Write($"关会话 {entry.Conversation.Id} 失败：{error.Message}");
            }
        }

        if (entries.Length > 0)
        {
            Log.Write($"关闭 {entries.Length} 个空闲会话的子进程，下次发言时重新起");
        }
    }

    private async Task<Live> RollForwardPiVersionAsync(Live live)
    {
        var current = PiLocator.CurrentVersion();
        if (string.IsNullOrEmpty(current)
            || string.IsNullOrEmpty(live.PiVersion)
            || live.PiVersion == current)
        {
            return live;
        }

        Log.Write($"对话 {live.Conversation.Id} 的 Pi 还停在 {live.PiVersion}，换成 {current} 重起");
        lock (_gate)
        {
            _live.Remove(live.Conversation.Id);
        }

        try
        {
            await live.Session.DisposeAsync();
        }
        catch
        {
        }

        return EnsureLive(live.Conversation);
    }

    private bool IsDelegated(string id)
    {
        lock (_gate)
        {
            return _live.TryGetValue(id, out var live) && live.Delegated;
        }
    }

    private async Task PromptAsync(string id, JsonObject message, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        var live = EnsureLive(conversation);

        var delegated = false;

        // Delegation arrives as a normal prompt with two extra fields. Refuse a second hop: the
        // conversation that was handed the work must do it, otherwise two conversations can end up
        // waiting on each other with no way to tell from the UI.
        if (message["delegated"]?.GetValue<bool>() == true)
        {
            var origin = message["from"]?.GetValue<string>();
            if (!string.IsNullOrEmpty(origin) && IsDelegated(origin))
            {
                var refused = "这个对话是被委派的，不能再把活转给别的对话。";
                Log.Write($"拒绝二次委派：{origin} -> {id}");
                sender.Send(new JsonObject { ["type"] = "error", ["key"] = id, ["message"] = refused });
                return;
            }
            delegated = true;
        }

        if (!live.Streaming) live = await RollForwardPiVersionAsync(live);
        await ApplyStoredSettingsAsync(live);
        // Set after the roll-forward: that can hand back a different Live, and the flag has to end
        // up on the one that stays in _live.
        if (delegated) live.Delegated = true;

        // Input typed while working is no longer handed straight to Pi: its queue can only be
        // cleared wholesale, and single entries cannot be edited. Core holds it and delivers it
        // in order at agent_settled.
        if (live.Streaming)
        {
            EnqueuePrompt(live, message);
            return;
        }

        var command = new JsonObject
        {
            ["type"] = "prompt",
            ["message"] = message["message"]?.GetValue<string>() ?? string.Empty,
        };

        if (message["images"] is JsonArray images)
        {
            command["images"] = images.DeepClone();
        }

        // Demo switch: start with SEVENSTATION_DEBUG_FAIL_PROMPT=1 and every prompt fails
        // immediately, which makes the "not sent" red ring easy to inspect. Not needed in normal
        // use. Odd attempts fail and even ones succeed, so the red ring appears first and
        // "resend" shows it spin and deliver.
        if (Environment.GetEnvironmentVariable("SEVENSTATION_DEBUG_FAIL_PROMPT") == "1"
            && Interlocked.Increment(ref _demoAttempts) % 2 == 1)
        {
            sender.Send(new JsonObject
            {
                ["type"] = "error",
                ["key"] = id,
                ["message"] = "（演示）这条没有发出去",
            });
            return;
        }

        // The first message doubles as the title, saving a model call.
        if (string.IsNullOrEmpty(conversation.Title))
        {
            var text = command["message"]?.GetValue<string>() ?? string.Empty;
            var firstLine = text.Split('\n')[0].Trim();
            if (firstLine.Length > 0)
            {
                _store.Rename(id, firstLine.Length > 40 ? firstLine[..40] + "…" : firstLine);
                // The title is decided server-side; pushing it back renames the open UI at once instead of on reopen.
                Broadcast(Settings(RequireConversation(id)));
                Broadcast(new JsonObject { ["type"] = "conversation_saved", ["key"] = id });
            }
        }

        // "Working" starts here: Pi does not always emit agent_start, so the prompt we sent is
        // the signal, which keeps queueing from missing a turn.
        SetStreaming(live, true);
        var response = await live.Session.SendAsync(command, TimeSpan.FromSeconds(60));
        sender.Send(new JsonObject
        {
            ["type"] = "prompt_accepted",
            ["key"] = id,
            ["disposition"] = Data(response)?["disposition"]?.GetValue<string>(),
        });
    }

    private Live? LiveFor(string id)
    {
        lock (_gate)
        {
            return _live.TryGetValue(id, out var live) ? live : null;
        }
    }

    private void EnqueuePrompt(Live live, JsonObject message)
    {
        var text = message["message"]?.GetValue<string>()?.TrimEnd();
        if (string.IsNullOrWhiteSpace(text)) return;

        var images = message["images"] is JsonArray source ? (JsonArray)source.DeepClone() : null;
        var id = "q" + Interlocked.Increment(ref _queueSeq);
        lock (live.Queue)
        {
            live.Queue.Add(new QueuedPrompt(id, text, images));
        }

        BroadcastQueue(live);
    }

    private void EditQueued(Live? live, JsonObject message)
    {
        if (live is null) return;

        var id = message["id"]?.GetValue<string>();
        if (string.IsNullOrEmpty(id)) throw new InvalidOperationException("缺少条目标识。");

        var text = message["message"]?.GetValue<string>()?.TrimEnd();
        if (string.IsNullOrWhiteSpace(text))
        {
            RemoveQueued(live, id);
            return;
        }

        lock (live.Queue)
        {
            var index = live.Queue.FindIndex((item) => item.Id == id);
            if (index >= 0) live.Queue[index] = live.Queue[index] with { Text = text };
        }

        BroadcastQueue(live);
    }

    private void RemoveQueued(Live? live, string? id)
    {
        if (live is null || string.IsNullOrEmpty(id)) return;
        lock (live.Queue)
        {
            live.Queue.RemoveAll((item) => item.Id == id);
        }

        BroadcastQueue(live);
    }

    private void ClearQueue(Live? live)
    {
        if (live is null) return;
        lock (live.Queue)
        {
            live.Queue.Clear();
        }

        BroadcastQueue(live);
    }

    /// <summary>Wire shape of a queued entry: id and text only, images never reach the UI.</summary>
    private static JsonArray QueueEntries(Live live)
    {
        var entries = new JsonArray();
        lock (live.Queue)
        {
            foreach (var item in live.Queue)
            {
                entries.Add(new JsonObject { ["id"] = item.Id, ["text"] = item.Text });
            }
        }

        return entries;
    }

    private void BroadcastQueue(Live live)
    {
        Broadcast(new JsonObject
        {
            ["type"] = "queue_state",
            ["key"] = live.Conversation.Id,
            ["entries"] = QueueEntries(live),
        });
    }

    /// <summary>
    /// Send one queued message to Pi. One at a time; the rest wait for the next turn, which
    /// matches what the queue panel shows. With <paramref name="steering"/> the request
    /// carries <c>streamingBehavior: "steer"</c> and Pi inserts it before the next model call;
    /// when called after the whole turn (agent_settled) it is omitted and starts a new turn.
    /// </summary>
    private async Task DeliverQueuedAsync(Live live, bool steering = false)
    {
        QueuedPrompt? next;
        lock (live.Queue)
        {
            if (live.Queue.Count == 0) return;
            next = live.Queue[0];
            live.Queue.RemoveAt(0);
        }

        BroadcastQueue(live);

        var command = new JsonObject { ["type"] = "prompt", ["message"] = next.Text };
        if (steering)
        {
            command["streamingBehavior"] = "steer";
        }
        if (next.Images is not null)
        {
            command["images"] = next.Images.DeepClone();
        }

        try
        {
            if (!steering) SetStreaming(live, true);
            await live.Session.SendAsync(command, TimeSpan.FromSeconds(60));
        }
        catch (Exception error)
        {
            Log.Write($"送出排队消息失败 {live.Conversation.Id}：{error.Message}");
        }
    }

    /// <summary>
    /// Make conversations pick up the agents / skills / prompts / extensions currently on disk.
    ///
    /// This closes the idle Pi subprocesses instead of sending an in-process reload. Pi does have
    /// one (an extension command calling <c>ctx.reload()</c>, no RPC equivalent) and it does rebuild
    /// the system prompt when resumed sessions are used, which was measured. Two reasons it is still
    /// the wrong tool here: it throws outright unless the conversation is idle at that exact moment,
    /// and whether the new prompt reaches the next request depends on internal rebuild paths that
    /// differ between a fresh session and a resumed one. A subprocess that starts by reading the
    /// files is deterministic, and it is the same mechanism used for rolling a Pi upgrade forward:
    /// the session file is resumed, so this is not a new conversation and history stays.
    ///
    /// Busy conversations are left running. Their next turn still answers from the prompt they
    /// started with, so the notice says how many were skipped.
    /// </summary>
    private async Task ReloadSessionsAsync(string id, CenterConnection sender)
    {
        // Touch the conversation so an unknown id still errors out the same way as other commands.
        RequireConversation(id);

        Live[] idle;
        int busy;
        lock (_gate)
        {
            idle = _live.Values.Where(entry => !entry.Streaming).ToArray();
            busy = _live.Values.Count(entry => entry.Streaming);
        }

        await RestartIdleSessionsAsync(id);

        // The slash-command list (Pi commands and skill:xxx) is cached per cwd; the new subprocess
        // re-reads it, so the cached copy would keep offering the old skills.
        foreach (var cwd in idle.Select(entry => entry.Conversation.Cwd).Distinct())
        {
            _store.SetSetting("commands:" + cwd.ToLowerInvariant(), string.Empty);
        }

        Log.Write($"重新加载：关闭了 {idle.Length} 个空闲对话的子进程，下次发言时重读 agents / skills / prompts / 扩展；跳过 {busy} 个工作中的");

        var text = idle.Length == 0
            ? "没有空闲的对话需要重新加载"
            : idle.Length + " 个对话已重新读取 agents、skills、prompts 和扩展，下次发言生效";
        if (busy > 0) text += $"；{busy} 个正在工作，等它结束再点一次";

        sender.Send(new JsonObject
        {
            ["type"] = "notice",
            ["kind"] = "success",
            ["text"] = text + "。",
        });
    }

    private async Task SimpleAsync(string id, string command, TimeSpan? timeout = null)
    {
        var live = EnsureLive(RequireConversation(id));
        await live.Session.SendAsync(new JsonObject { ["type"] = command }, timeout ?? TimeSpan.FromSeconds(120));
    }

    /// <summary>
    /// Abort the current turn. Pi normally answers at once; if it does not, do not wait out
    /// the generic 120s timeout. Close the subprocess, the turn counts as finished, and the
    /// UI can leave "running".
    /// </summary>
    /// <summary>
    /// Before an upgrade, stop the running turns: send abort and let Pi finish (that turn
    /// output gets persisted), close the subprocess after about ten seconds. The upgrade
    /// waits for it but cannot wait forever.
    /// </summary>
    private async Task StopAllForUpgradeAsync(List<Live> running)
    {
        foreach (var live in running)
        {
            live.StopRequested = true;
            try
            {
                await live.Session.SendAsync(new JsonObject { ["type"] = "abort" }, TimeSpan.FromSeconds(5));
            }
            catch (Exception error)
            {
                Log.Write($"升级前中止 {live.Conversation.Id} 没成功：{error.Message}");
            }
        }

        var deadline = DateTimeOffset.UtcNow.AddSeconds(15);
        while (DateTimeOffset.UtcNow < deadline && running.Any(live => live.Streaming))
        {
            await Task.Delay(300).ConfigureAwait(false);
        }

        foreach (var live in running.Where(live => live.Streaming).ToList())
        {
            Log.Write($"升级前 {live.Conversation.Id} 15 秒内没收尾，收掉子进程");
            live.StopRequested = false;
            try
            {
                await live.Session.DisposeAsync();
            }
            catch
            {
            }

            SetStreaming(live, false);
        }

        Log.Write($"升级前停下了 {running.Count} 个正在跑的对话");
    }

    private async Task AbortAsync(string id, CenterConnection sender)
    {
        var live = EnsureLive(RequireConversation(id));
        live.StopRequested = true;

        try
        {
            await live.Session.SendAsync(new JsonObject { ["type"] = "abort" }, TimeSpan.FromSeconds(5));
            // Keep a line on the success path too: when "stop did nothing" is reported, this shows whether abort actually reached Pi.
            Log.Write($"中止 {id}：Pi 已接受，等它收尾");
            return;
        }
        catch (Exception error)
        {
            Log.Write($"中止 {id} 没成功：{error.Message}，收掉子进程");
        }

        live.StopRequested = false;
        try
        {
            await live.Session.DisposeAsync();
        }
        catch
        {
        }

        SetStreaming(live, false);
        sender.Send(new JsonObject
        {
            ["type"] = "notice",
            ["kind"] = "warning",
            ["text"] = "Pi 没响应中止请求，这一轮已经强制结束。",
        });
        SendState(id, sender);
    }

    private async Task SetModelAsync(string id, JsonObject message, CenterConnection sender)
    {
        var live = EnsureLive(RequireConversation(id));
        await live.Session.SendAsync(new JsonObject
        {
            ["type"] = "set_model",
            ["provider"] = message["provider"]?.GetValue<string>(),
            ["modelId"] = message["modelId"]?.GetValue<string>(),
        });
        await CaptureSettingsAsync(live);
        RememberRecentModel(
            message["provider"]?.GetValue<string>() ?? string.Empty,
            message["modelId"]?.GetValue<string>() ?? string.Empty);
        sender.Send(Settings(RequireConversation(id)));
    }

    /// <summary>
    /// Recently used models, newest first, at most <see cref="RecentModelLimit"/>. The first
    /// item of the model panel left column is this list: people cycle between three or four
    /// models and without the short list every switch means scrolling. Picking an existing
    /// entry only moves it forward; stored in settings so desktop and phone see the same list.
    /// </summary>
    private JsonArray RecentModels()
    {
        return Parse(_store.GetSetting("recentModels"))?["models"] as JsonArray ?? new JsonArray();
    }

    private void RememberRecentModel(string provider, string modelId)
    {
        if (string.IsNullOrWhiteSpace(modelId)) return;

        var next = new JsonArray
        {
            new JsonObject { ["provider"] = provider, ["id"] = modelId },
        };
        foreach (var node in RecentModels())
        {
            if (next.Count >= RecentModelLimit) break;
            if (node is not JsonObject item) continue;
            if (item["id"]?.GetValue<string>() == modelId
                && (item["provider"]?.GetValue<string>() ?? string.Empty) == provider)
            {
                continue;   // 已经在名单里：这次只是回到最前面，不重复占位。
            }

            next.Add(item.DeepClone());
        }

        _store.SetSetting("recentModels", new JsonObject { ["models"] = next }.ToJsonString());

        // The list is global: other conversations and other devices with the panel open must see
        // the new order at once. Sent without a key so the front-end treats it as global data;
        // per-conversation copies would drift apart.
        Broadcast(new JsonObject
        {
            ["type"] = "recent_models",
            ["items"] = next.DeepClone(),
        });
    }

    private async Task SetThinkingAsync(string id, JsonObject message, CenterConnection sender)
    {
        var live = EnsureLive(RequireConversation(id));
        await live.Session.SendAsync(new JsonObject
        {
            ["type"] = "set_thinking_level",
            ["level"] = message["level"]?.GetValue<string>(),
        });
        await CaptureSettingsAsync(live);
        sender.Send(Settings(RequireConversation(id)));
    }

    private async Task CaptureSettingsAsync(Live live)
    {
        var state = await live.Session.SendAsync(new JsonObject { ["type"] = "get_state" });
        var data = Data(state);
        _store.SaveTurn(live.Conversation.Id, null, null, data);
        RememberLastSettings(data);
    }

    /// <summary>
    /// Remember the model and thinking level last used on this machine, applied to new
    /// conversations. Stored in settings rather than read from the most recent conversation,
    /// so deleting it does not lose the choice.
    /// </summary>
    /// <summary>
    /// New conversations inherit the last used model and thinking level. Without this Pi uses
    /// its own default while the UI falls back to the first entry of the level list (usually
    /// low), so the user sees "every new conversation resets to low".
    /// </summary>
    private void InheritLastSettings(Conversation conversation)
    {
        var state = new JsonObject();
        if (Parse(_store.GetSetting("lastModel")) is JsonObject model)
        {
            state["model"] = model.DeepClone();
        }

        if (_store.GetSetting("lastThinkingLevel") is { Length: > 0 } level)
        {
            state["thinkingLevel"] = level;
        }

        if (state.Count == 0) return;
        _store.SaveTurn(conversation.Id, null, null, state);
    }

    /// <summary>
    /// A freshly started Pi subprocess uses its own config (model and thinking level are Pi
    /// defaults) while the UI shows what the database recorded. Without pushing, the user
    /// sees A while B runs. Pushed once per subprocess; a failed push (model deleted, etc.) is
    /// only logged and never blocks the user from sending.
    /// </summary>
    private async Task ApplyStoredSettingsAsync(Live live)
    {
        if (live.SettingsApplied) return;
        live.SettingsApplied = true;

        var conversation = _store.Get(live.Conversation.Id) ?? live.Conversation;
        try
        {
            if (Parse(conversation.Model) is JsonObject model
                && model["id"]?.GetValue<string>() is { Length: > 0 } modelId)
            {
                var command = new JsonObject
                {
                    ["type"] = "set_model",
                    ["modelId"] = modelId,
                };
                if (model["provider"]?.GetValue<string>() is { Length: > 0 } provider)
                {
                    command["provider"] = provider;
                }
                await live.Session.SendAsync(command);
            }

            if (!string.IsNullOrEmpty(conversation.ThinkingLevel))
            {
                await live.Session.SendAsync(new JsonObject
                {
                    ["type"] = "set_thinking_level",
                    ["level"] = conversation.ThinkingLevel,
                });
            }
        }
        catch (Exception error)
        {
            Log.Write($"按对话设置初始化 Pi 失败（{conversation.Id}）：{error.Message}");
        }
    }
    private void RememberLastSettings(JsonObject? state)
    {
        if (state?["model"] is JsonObject model)
        {
            _store.SetSetting("lastModel", model.ToJsonString());
        }

        if (state?["thinkingLevel"]?.GetValue<string>() is { Length: > 0 } level)
        {
            _store.SetSetting("lastThinkingLevel", level);
        }
    }

    private const int RecentModelLimit = 7;

    private JsonObject NewChatDefaults()
    {
        var defaults = new JsonObject();
        if (Parse(_store.GetSetting("lastModel")) is { } last)
        {
            defaults["model"] = last.DeepClone();
        }
        else if (PiDefaultModel() is { } fallback)
        {
            defaults["model"] = fallback.DeepClone();
        }

        if (_store.GetSetting("lastThinkingLevel") is { Length: > 0 } level)
        {
            defaults["thinkingLevel"] = level;
        }

        return defaults;
    }

    private JsonObject ModelsMessage(string? id, JsonObject? models, JsonObject? levels)
    {
        var response = new JsonObject
        {
            ["type"] = "models",
            ["recent"] = RecentModels().DeepClone(),
            ["defaults"] = NewChatDefaults(),
        };
        if (!string.IsNullOrEmpty(id))
        {
            response["key"] = id;
        }
        if (models is not null)
        {
            response["data"] = models.DeepClone();
        }
        if (levels is not null)
        {
            response["thinkingLevels"] = levels.DeepClone();
        }

        return response;
    }

    private async Task SendModelsAsync(string? id, CenterConnection sender, bool force = false)
    {
        var hasConversation = !string.IsNullOrWhiteSpace(id);
        if (hasConversation)
        {
            RequireConversation(id!);
        }

        // The model list is conversation-independent, so cache it: looking at history must not
        // start a Pi process. The cache must expire: when Pi deletes or renames a model, a stale
        // cache keeps showing the old list.
        var cachedModels = Parse(_store.GetSetting("models"));
        var cachedLevels = Parse(_store.GetSetting("thinkingLevels"));
        var cachedAt = long.TryParse(_store.GetSetting("modelsAt"), out var stamp) ? stamp : 0;
        var age = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - cachedAt;
        var fresh = cachedModels is not null && cachedLevels is not null && !force && age < ModelsTtlMs;
        if (fresh)
        {
            sender.Send(ModelsMessage(id, cachedModels, cachedLevels));
            return;
        }

        // The new-chat page has no conversation to ask Pi and should not start one just to
        // show the picker: serve whatever list is cached.
        if (!hasConversation)
        {
            sender.Send(ModelsMessage(null, cachedModels, cachedLevels));
            return;
        }

        var live = EnsureLive(RequireConversation(id!));

        // Asking for the list while Pi is running a turn queues the command until that turn ends,
        // leaving the UI on "refreshing" with a 120s default timeout. Answer from cache and say
        // why it is not fresh.
        if (live.Streaming && cachedModels is not null && cachedLevels is not null)
        {
            sender.Send(ModelsMessage(id, cachedModels, cachedLevels));
            sender.Send(new JsonObject
            {
                ["type"] = "notice",
                ["kind"] = "info",
                ["text"] = "这一轮还在跑，模型清单先用上次的；等它结束再点刷新。",
            });
            return;
        }

        // Pi RPC has no reload/refresh command: get_available_models returns the models.json read
        // at process start and never re-reads it (no file watching). A new list therefore needs
        // restarted subprocesses, and not just the current one: switching to another conversation
        // would still show the old list. Working conversations are left alone (cutting a turn
        // loses context); they roll forward on their next prompt once idle.
        if (force)
        {
            await RestartIdleSessionsAsync(id!);
            live = EnsureLive(RequireConversation(id!));
            await ApplyStoredSettingsAsync(live);
        }

        JsonObject? modelData = null;
        JsonObject? levelData = null;
        try
        {
            // Do not wait out the generic 120s timeout: when Pi is unresponsive the UI needs an answer now.
            var models = await live.Session.SendAsync(
                new JsonObject { ["type"] = "get_available_models" }, TimeSpan.FromSeconds(20));
            var levels = await live.Session.SendAsync(
                new JsonObject { ["type"] = "get_available_thinking_levels" }, TimeSpan.FromSeconds(20));
            modelData = Data(models);
            levelData = Data(levels);
        }
        catch (Exception error)
        {
            Log.Write($"取模型清单失败（{id}）：{error.Message}");
            sender.Send(new JsonObject
            {
                ["type"] = "notice",
                ["kind"] = "warning",
                ["text"] = "模型清单没取到，等这一轮结束再点一次刷新。",
            });
        }

        var refreshed = false;
        if (modelData is not null && levelData is not null)
        {
            // A forced refresh returning the same list means the re-fetch worked and Pi models.json
            // did not change. That file is maintained by magpie (or the user); Pi never asks the
            // provider for a list. Say so, so people do not keep clicking.
            if (force && cachedModels is not null && modelData.ToJsonString() == cachedModels.ToJsonString())
            {
                sender.Send(new JsonObject
                {
                    ["type"] = "notice",
                    ["kind"] = "info",
                    ["text"] = "清单和上次一样。模型是在 magpie 里配的话，要等它写进 Pi 的 models.json 才会出现在这里。",
                });
            }

            _store.SetSetting("models", modelData.ToJsonString());
            _store.SetSetting("thinkingLevels", levelData.ToJsonString());
            _store.SetSetting("modelsAt", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString());
            refreshed = true;
        }
        else
        {
            modelData = Parse(_store.GetSetting("models"));
            levelData = Parse(_store.GetSetting("thinkingLevels"));
        }

        var response = ModelsMessage(id, modelData, levelData);
        if (refreshed) Broadcast(response);
        else sender.Send(response);
    }

    private void RespondToExtension(string id, JsonObject message)
    {
        Live live;
        lock (_gate)
        {
            if (!_live.TryGetValue(id, out live!))
            {
                return;
            }
        }

        var response = new JsonObject
        {
            ["type"] = "extension_ui_response",
            ["id"] = message["id"]?.GetValue<string>(),
        };

        if (message["cancelled"]?.GetValue<bool>() == true)
        {
            response["cancelled"] = true;
        }
        else if (message.ContainsKey("confirmed"))
        {
            response["confirmed"] = message["confirmed"]?.GetValue<bool>() ?? false;
        }
        else
        {
            response["value"] = message["value"]?.DeepClone();
        }

        live.Session.SendNoReply(response);
    }

    /// <summary>
    /// Every 60s, if a running conversation has not received a Pi event, log how long it has
    /// been quiet. Log only, never change state: Pi may genuinely be inside a long command,
    /// and declaring it dead would lose messages halfway. The UI shows the elapsed time so
    /// the user can tell it is stuck.
    /// </summary>
    private void WatchQuietSessions()
    {
        var now = DateTimeOffset.UtcNow;
        List<Live> running;
        lock (_gate)
        {
            running = _live.Values.Where(live => live.Streaming).ToList();
        }

        foreach (var live in running)
        {
            var quiet = now - live.LastEventAt;
            if (quiet < TimeSpan.FromMinutes(5)) continue;
            if (now - live.QuietLoggedAt < TimeSpan.FromMinutes(10)) continue;

            live.QuietLoggedAt = now;
            Log.Write($"对话 {live.Conversation.Id} 已经 {Math.Round(quiet.TotalMinutes)} 分钟没收到 Pi 的事件（streaming=true）");
        }
    }

    public async Task ShutdownAsync()
    {
        _quietTimer?.Dispose();
        _quietTimer = null;

        // Disconnect every client first: host shutdown waits for connections to finish, and a
        // connected client keeps the process alive, so the service sits in "stopping" and the
        // Control restart step times out (this is exactly how it used to hang).
        // Close the door before sweeping: a client retrying during shutdown lands in _clients
        // after the first snapshot, nothing aborts it, and Kestrel waits the full ShutdownTimeout.
        // On 2026-12-09 one such connection held the host for 117 seconds; the exit then became an
        // OperationCanceledException and SCM recorded a crash.
        lock (_gate)
        {
            _shuttingDown = true;
        }

        for (var round = 0; round < 20; round += 1)
        {
            CenterConnection[] clients;
            lock (_gate)
            {
                clients = _clients.ToArray();
                _clients.Clear();
            }

            if (clients.Length == 0)
            {
                break;
            }

            foreach (var client in clients)
            {
                client.Abort();
            }

            // Let a reconnecting client reach the Join gate above instead of racing the next sweep.
            await Task.Delay(25).ConfigureAwait(false);
        }

        Live[] entries;
        lock (_gate)
        {
            entries = _live.Values.ToArray();
            _live.Clear();
        }

        foreach (var entry in entries)
        {
            // At most 3s per conversation: the service must be able to exit even when Pi is
            // unresponsive, instead of letting SCM time out and kill it. A cancelled StopAsync in the
            // .NET service host throws OperationCanceledException and the whole process exits as a
            // crash, after which SCM may not restart it; the user sees "does not come back after a
            // restart".
            try
            {
                var dispose = entry.Session.DisposeAsync().AsTask();
                var finished = await Task.WhenAny(dispose, Task.Delay(TimeSpan.FromSeconds(3)));
                if (finished != dispose)
                {
                    // The budget above only decided how long to look. Awaiting unconditionally made
                    // it a no-op: PiSession's own path can wait 8s twice, so one conversation could
                    // hold shutdown for ~16s and two for over 30, which is how a stop ends up
                    // looking stuck. Abandon it instead - the child is killed on dispose anyway.
                    Log.Write($"关闭会话 {entry.Conversation.Id} 超过 3 秒未完成，不再等它");
                    _ = dispose.ContinueWith(
                        task => _ = task.Exception,
                        TaskContinuationOptions.OnlyOnFaulted);
                    continue;
                }

                await dispose; // 完成但抛错的，由 catch 兜住
            }
            catch (Exception error)
            {
                Log.Write($"关闭会话 {entry.Conversation.Id} 时出错：{error.Message}");
            }
        }

        TerminalSession[] terminals;
        lock (_terminalGate)
        {
            terminals = _terminals.Values.ToArray();
            _terminals.Clear();
        }

        foreach (var terminal in terminals)
        {
            terminal.Dispose();
        }
    }

    /* ---- Terminal: one persistent shell per conversation, every client sees the same output ---- */

    private void StartTerminal(string id, CenterConnection sender)
    {
        var conversation = RequireConversation(id);
        var terminal = EnsureTerminal(conversation);

        sender.Send(new JsonObject
        {
            ["type"] = "terminal_state",
            ["key"] = id,
            ["running"] = terminal.Running,
            ["cwd"] = terminal.Cwd,
            ["shell"] = terminal.ShellName,
        });

        var tail = terminal.Tail;
        if (tail.Length > 0)
        {
            sender.Send(new JsonObject
            {
                ["type"] = "terminal_output",
                ["key"] = id,
                ["text"] = tail,
                ["replay"] = true,
            });
        }
    }

    private void WriteTerminal(string id, JsonObject message)
    {
        var conversation = RequireConversation(id);
        var line = message["text"]?.GetValue<string>() ?? string.Empty;
        var terminal = EnsureTerminal(conversation);
        terminal.Write(line);
    }

    private void StopTerminal(string id, CenterConnection sender)
    {
        StopTerminalInternal(id);
        sender.Send(new JsonObject
        {
            ["type"] = "terminal_state",
            ["key"] = id,
            ["running"] = false,
        });
    }

    private void StopTerminalInternal(string id)
    {
        TerminalSession? terminal;
        lock (_terminalGate)
        {
            _terminals.Remove(id, out terminal);
        }

        terminal?.Dispose();
    }

    private TerminalSession EnsureTerminal(Conversation conversation)
    {
        lock (_terminalGate)
        {
            if (_terminals.TryGetValue(conversation.Id, out var existing) && existing.Running)
            {
                return existing;
            }
        }

        var terminal = new TerminalSession(
            conversation.Cwd,
            onOutput: (text) => Broadcast(new JsonObject
            {
                ["type"] = "terminal_output",
                ["key"] = conversation.Id,
                ["text"] = text,
            }),
            onExit: (code) =>
            {
                lock (_terminalGate)
                {
                    _terminals.Remove(conversation.Id);
                }

                Broadcast(new JsonObject
                {
                    ["type"] = "terminal_exit",
                    ["key"] = conversation.Id,
                    ["code"] = code,
                });
            });

        lock (_terminalGate)
        {
            _terminals[conversation.Id] = terminal;
        }

        return terminal;
    }

    private static JsonNode? ParseNode(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }

        try
        {
            return JsonNode.Parse(json);
        }
        catch
        {
            return null;
        }
    }

    private static JsonObject? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }

        try
        {
            return JsonNode.Parse(json) as JsonObject;
        }
        catch
        {
            return null;
        }
    }

    private static JsonObject? Data(JsonObject response)
    {
        if (response["success"]?.GetValue<bool>() != true)
        {
            throw new InvalidOperationException(
                response["error"]?.GetValue<string>() ?? "Pi 拒绝了这条命令。");
        }

        return response["data"] as JsonObject;
    }
}
