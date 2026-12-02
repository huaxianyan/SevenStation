using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using SevenStation.Core.Agents;
using SevenStation.Core.Rpc;

namespace SevenStation.Core.Sessions;

/// <summary>One entry scanned from the Pi session directory: enough to list a row and to tell whether it was already restored.</summary>
public sealed record RestoreCandidate(
    string Id,
    string Cwd,
    string Title,
    long StartedAt,
    int MessageCount,
    long SizeBytes,
    string? Model,
    string Path,
    string LastMessage);

/// <summary>
/// Pi own session file (`<agent dir>\sessions\<workspace>\<time>_<id>.jsonl`).
/// Read only: restoring copies that session into the Seven Station conversation store, the
/// original file stays with Pi.
/// </summary>
public static class PiSessionLibrary
{
    private static readonly Dictionary<string, CacheEntry> Cache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly object Gate = new();

    private sealed record CacheEntry(long Ticks, long Length, RestoreCandidate? Summary);

    public static string Root => PiLocator.SessionsDirectory();

    /// <summary>Scan the session directory, newest first by start time.</summary>
    public static IReadOnlyList<RestoreCandidate> Scan()
    {
        var root = Root;
        if (!Directory.Exists(root))
        {
            return [];
        }

        var items = new List<RestoreCandidate>();
        string[] files;
        try
        {
            files = Directory.GetFiles(root, "*.jsonl", SearchOption.AllDirectories);
        }
        catch (IOException)
        {
            return [];
        }
        catch (UnauthorizedAccessException)
        {
            return [];
        }

        lock (Gate)
        {
            foreach (var file in files)
            {
                var summary = Summarize(file);
                if (summary is not null)
                {
                    items.Add(summary);
                }
            }

            // Old files deleted from disk should not linger in the cache.
            var alive = files.ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var stale in Cache.Keys.Where(key => !alive.Contains(key)).ToList())
            {
                Cache.Remove(stale);
            }
        }

        return items.OrderByDescending(item => item.StartedAt).ToList();
    }

    /// <summary>Find that entry by session id, file name or full path.</summary>
    public static RestoreCandidate? Resolve(string idOrPath)
    {
        var text = (idOrPath ?? string.Empty).Trim().Trim('"', '\'');
        if (text.Length == 0)
        {
            return null;
        }

        if (text.EndsWith(".jsonl", StringComparison.OrdinalIgnoreCase) && File.Exists(text))
        {
            return Summarize(text);
        }

        if (text.EndsWith(".jsonl", StringComparison.OrdinalIgnoreCase) && File.Exists(Path.Combine(Root, text)))
        {
            return Summarize(Path.Combine(Root, text));
        }

        return Scan().FirstOrDefault(item =>
            item.Id.StartsWith(text, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// magpie hands over a whole command line, like
    /// <c>Set-Location -LiteralPath 'E:\Dev\Android'; pi --session 01a1ed4e-...</c>.
    /// Take the session id out of it to match; the working directory only matters when the
    /// session file itself has no cwd.
    /// </summary>
    public static (string? Id, string? Cwd) ParseResumeCommand(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return (null, null);
        }

        var id = FirstMatch(text, @"--session[=\s]+[""']?([0-9a-fA-F-]{8,})");
        var cwd = FirstMatch(text, @"-LiteralPath\s+[""']([^""']+)[""']")
            ?? FirstMatch(text, @"(?:Set-Location|cd|chdir)\s+[""']([^""']+)[""']")
            ?? FirstMatch(text, @"-Path\s+[""']([^""']+)[""']");

        return (id, cwd);
    }

    /// <summary>
    /// Copy the actual conversation out of the session file: only user, assistant and tool
    /// results. <paramref name="progress"/> is reported per chunk (bytes read, total bytes,
    /// messages so far): a 37 MB file takes a second or two, and without progress the UI just
    /// spins.
    /// </summary>
    public static JsonArray ReadMessages(string path, Action<long, long, int>? progress = null)
    {
        var messages = new JsonArray();
        long total = 0;
        try
        {
            total = new FileInfo(path).Length;
        }
        catch (IOException)
        {
            // No size available: skip progress reporting but still read.
        }

        long read = 0;
        try
        {
            foreach (var line in File.ReadLines(path))
            {
                read += System.Text.Encoding.UTF8.GetByteCount(line) + 1;
                if (progress is not null && (messages.Count % 200 == 0))
                {
                    progress(read, total, messages.Count);
                }

                if (line.Length == 0)
                {
                    continue;
                }

                JsonNode? node;
                try
                {
                    node = JsonNode.Parse(line);
                }
                catch (JsonException)
                {
                    continue;
                }

                if (node?["type"]?.GetValue<string>() != "message")
                {
                    continue;
                }

                var message = node["message"];
                var role = message?["role"]?.GetValue<string>();
                if (role is not ("user" or "assistant" or "toolResult"))
                {
                    continue;
                }

                messages.Add(message!.DeepClone());
            }
        }
        catch (IOException)
        {
            // File moved away mid-read: use what was already read.
        }

        progress?.Invoke(total, total, messages.Count);
        return messages;
    }

    private static RestoreCandidate? Summarize(string file)
    {
        var info = new FileInfo(file);
        if (!info.Exists)
        {
            return null;
        }

        lock (Gate)
        {
            if (Cache.TryGetValue(file, out var entry) && entry.Ticks == info.LastWriteTimeUtc.Ticks && entry.Length == info.Length)
            {
                return entry.Summary;
            }
        }

        RestoreCandidate? summary;
        try
        {
            summary = ReadSummary(file, info);
        }
        catch (IOException)
        {
            return null;
        }
        catch (UnauthorizedAccessException)
        {
            return null;
        }

        lock (Gate)
        {
            Cache[file] = new CacheEntry(info.LastWriteTimeUtc.Ticks, info.Length, summary);
        }

        return summary;
    }

    private static RestoreCandidate? ReadSummary(string file, FileInfo info)
    {
        string id = string.Empty;
        string cwd = string.Empty;
        long startedAt = 0;
        var messageCount = 0;
        string? model = null;
        var title = string.Empty;
        var lastAssistant = string.Empty;

        foreach (var line in File.ReadLines(file))
        {
            if (line.Length == 0)
            {
                continue;
            }

            JsonNode? node;
            try
            {
                node = JsonNode.Parse(line);
            }
            catch (JsonException)
            {
                continue;
            }

            var type = node?["type"]?.GetValue<string>();
            if (type == "session")
            {
                id = node?["id"]?.GetValue<string>() ?? string.Empty;
                cwd = node?["cwd"]?.GetValue<string>() ?? string.Empty;
                startedAt = ToUnixMilliseconds(node?["timestamp"]?.GetValue<string>());
                continue;
            }

            if (type == "model_change")
            {
                model ??= string.Join("/", new[]
                {
                    node?["provider"]?.GetValue<string>(),
                    node?["modelId"]?.GetValue<string>(),
                }.Where(part => !string.IsNullOrWhiteSpace(part)));
                continue;
            }

            if (type != "message")
            {
                continue;
            }

            var message = node?["message"];
            var role = message?["role"]?.GetValue<string>();
            if (role == "user")
            {
                messageCount += 1;
                if (title.Length == 0)
                {
                    title = Clip(Flatten(message?["content"]), 90);
                }
            }
            else if (role == "assistant")
            {
                var text = Flatten(message?["content"]);
                if (text.Length > 0)
                {
                    lastAssistant = Clip(text, 400);
                }
            }
        }

        if (id.Length == 0 && startedAt == 0 && messageCount == 0)
        {
            return null;
        }

        if (id.Length == 0)
        {
            // Old files without a metadata first line still have the id in the file name.
            var name = Path.GetFileNameWithoutExtension(file);
            var underscore = name.IndexOf('_');
            id = underscore >= 0 ? name[(underscore + 1)..] : name;
        }

        if (startedAt == 0)
        {
            startedAt = new DateTimeOffset(info.LastWriteTimeUtc, TimeSpan.Zero).ToUnixTimeMilliseconds();
        }

        if (title.Length == 0)
        {
            title = lastAssistant.Length > 0 ? Clip(lastAssistant, 60) : "（空会话）";
        }

        return new RestoreCandidate(id, cwd, title, startedAt, messageCount, info.Length, model, file, lastAssistant);
    }

    private static string Flatten(JsonNode? content)
    {
        if (content is null)
        {
            return string.Empty;
        }

        if (content is JsonValue value && value.TryGetValue<string>(out var text))
        {
            return text;
        }

        var parts = new List<string>();
        if (content is JsonArray array)
        {
            foreach (var block in array)
            {
                var piece = block?["text"]?.GetValue<string>() ?? block?["content"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(piece))
                {
                    parts.Add(piece);
                }
            }
        }

        return string.Join(" ", parts);
    }

    private static string Clip(string text, int length)
    {
        var flat = text.Replace("\r", " ").Replace("\n", " ").Trim();
        return flat.Length <= length ? flat : flat[..length] + "…";
    }

    private static string? FirstMatch(string text, string pattern)
    {
        var match = System.Text.RegularExpressions.Regex.Match(text, pattern, System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return match.Success ? match.Groups[1].Value.Trim() : null;
    }

    private static long ToUnixMilliseconds(string? iso)
    {
        if (string.IsNullOrWhiteSpace(iso))
        {
            return 0;
        }

        return DateTimeOffset.TryParse(iso, out var parsed) ? parsed.ToUnixTimeMilliseconds() : 0;
    }
}
