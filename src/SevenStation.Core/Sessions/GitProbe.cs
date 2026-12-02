using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using SevenStation.Shared;

namespace SevenStation.Core.Sessions;

/// <summary>
/// <summary>
/// Look, never ask: read the git state of a workspace for the branch pill in the UI.
///
/// Three read-only commands, none of which needs anything installed:
/// <list type="bullet">
/// <item><c>rev-parse --show-toplevel</c>: is this directory in a repository, and where is the root.</item>
/// <item><c>status --porcelain=v2 --branch</c>: current branch, ahead/behind, changed files, all at once.</item>
/// <item><c>for-each-ref refs/heads</c>: local branches, newest commit first.</item>
/// </list>
/// Read-only is a hard rule: no checkout / branch / stash here, not a single write.
/// Switching branches is done through a command the user confirms.
/// </summary>
/// </summary>
public static class GitProbe
{
    /// <summary>Probe a directory at most once every 4s: switching conversations and finishing a turn both ask, and neither should start a process every time.</summary>
    private static readonly ConcurrentDictionary<string, (DateTime At, JsonObject Snapshot)> Cache = new();

    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(4);

    /// <summary>Snapshot of the workspace git state; not a repository, no git installed and timeouts all return <see cref="NotARepo"/>.</summary>
    public static async Task<JsonObject> SnapshotAsync(string workingDirectory, bool force = false)
    {
        if (string.IsNullOrWhiteSpace(workingDirectory)) return NotARepo();

        var key = workingDirectory.TrimEnd('\\', '/');
        if (!force && Cache.TryGetValue(key, out var cached) && DateTime.UtcNow - cached.At < Ttl)
        {
            return (JsonObject)cached.Snapshot.DeepClone();
        }

        var snapshot = await ReadAsync(key).ConfigureAwait(false);
        Cache[key] = (DateTime.UtcNow, snapshot);
        return (JsonObject)snapshot.DeepClone();
    }

    public static JsonObject NotARepo() => new()
    {
        ["repo"] = false,
        ["branch"] = string.Empty,
        ["files"] = new JsonArray(),
        ["branches"] = new JsonArray(),
    };

    private static async Task<JsonObject> ReadAsync(string directory)
    {
        if (!Directory.Exists(directory)) return NotARepo();

        try
        {
            var root = (await RunAsync(directory, "rev-parse --show-toplevel").ConfigureAwait(false)).Trim();
            if (string.IsNullOrEmpty(root)) return NotARepo();

            var status = await RunAsync(root, "status --porcelain=v2 --branch").ConfigureAwait(false);
            // Branch time is unix seconds and "3 days ago" is computed in the UI: git own relative format is English, not worth relying on.
            var branches = await RunAsync(
                root,
                "for-each-ref --sort=-committerdate --count=20 refs/heads " +
                "--format=%(refname:short)%09%(committerdate:unix)").ConfigureAwait(false);

            var snapshot = Parse(root, status, branches);

            // Detached HEAD has no branch name; a short SHA beats an empty pill.
            if (snapshot["detached"]?.GetValue<bool>() == true)
            {
                var sha = (await RunAsync(root, "rev-parse --short HEAD").ConfigureAwait(false)).Trim();
                if (sha.Length > 0) snapshot["branch"] = sha;
            }

            return snapshot;
        }
        catch (Exception error)
        {
            // git missing from PATH, directory without permission, process failing to start: treat as "not a repository" instead of scaring the user with an error.
            Log.Write($"读 git 状态失败（{directory}）：{error.Message}");
            return NotARepo();
        }
    }

    /// <summary>Parse porcelain=v2 output. Branch lines start with <c># branch.</c>; every other line is one change.</summary>
    public static JsonObject Parse(string root, string status, string refs)
    {
        var result = new JsonObject
        {
            ["repo"] = true,
            ["root"] = root.Replace('/', '\\'),
            ["branch"] = string.Empty,
            ["detached"] = false,
            ["ahead"] = 0,
            ["behind"] = 0,
            ["files"] = new JsonArray(),
            ["branches"] = new JsonArray(),
        };

        var files = (JsonArray)result["files"]!;

        foreach (var raw in status.Split('\n'))
        {
            var line = raw.TrimEnd('\r');
            if (line.Length == 0) continue;

            if (line.StartsWith("# branch.head ", StringComparison.Ordinal))
            {
                var head = line["# branch.head ".Length..].Trim();
                // Detached HEAD is reported as "(detached)".
                if (head == "(detached)")
                {
                    result["detached"] = true;
                }
                else
                {
                    result["branch"] = head;
                }
                continue;
            }

            if (line.StartsWith("# branch.ab ", StringComparison.Ordinal))
            {
                foreach (var token in line["# branch.ab ".Length..].Split(' ', StringSplitOptions.RemoveEmptyEntries))
                {
                    if (token.Length < 2) continue;
                    var value = int.TryParse(token[1..], out var parsed) ? parsed : 0;
                    if (token[0] == '+') result["ahead"] = value;
                    else if (token[0] == '-') result["behind"] = value;
                }
                continue;
            }

            if (line.StartsWith('#')) continue;

            // Ordinary change "1 XY ...", rename "2 XY ...", untracked "? path", ignored "!".
            var entry = ParseEntry(line);
            if (entry is not null) files.Add(entry);
        }

        foreach (var raw in refs.Split('\n'))
        {
            var line = raw.TrimEnd('\r');
            if (line.Length == 0) continue;
            var parts = line.Split('\t');
            var name = parts[0].Trim();
            if (name.Length == 0) continue;
            ((JsonArray)result["branches"]!).Add(new JsonObject
            {
                ["name"] = name,
                ["at"] = parts.Length > 1 && long.TryParse(parts[1].Trim(), out var at) ? at : 0,
                ["current"] = name == result["branch"]?.GetValue<string>(),
            });
        }

        return result;
    }

    private static JsonObject? ParseEntry(string line)
    {
        var kind = line[0];

        string path;
        string flag;

        if (kind == '?' || kind == '!')
        {
            path = line[2..].Trim();
            flag = kind == '?' ? "new" : "ignored";
        }
        else if (kind is '1' or '2')
        {
            var fields = line.Split(' ', kind == '1' ? 9 : 10);
            if (fields.Length < (kind == '1' ? 9 : 10)) return null;
            var xy = fields[1];
            path = kind == '1' ? fields[8] : fields[9];
            // On rename the path reads "new\told"; keep the new one.
            var tab = path.IndexOf('\t');
            if (tab > 0) path = path[..tab];
            flag = FileFlag(xy);
        }
        else
        {
            return null;
        }

        if (path.Length == 0) return null;
        return new JsonObject { ["flag"] = flag, ["path"] = path };
    }

    /// <summary>Compress the XY columns into one letter: A added, D deleted, R renamed, C copied, M modified, U conflicted.</summary>
    private static string FileFlag(string xy)
    {
        if (xy.Length < 2) return "M";
        if (xy.Contains('U') || xy == "AA" || xy == "DD") return "U";
        if (xy[0] == 'R' || xy[1] == 'R') return "R";
        if (xy[0] == 'C' || xy[1] == 'C') return "C";
        if (xy[0] == 'A' || xy[1] == 'A') return "A";
        if (xy[0] == 'D' || xy[1] == 'D') return "D";
        return "M";
    }

    private static async Task<string> RunAsync(string directory, string arguments)
    {
        var info = new ProcessStartInfo("git", arguments)
        {
            WorkingDirectory = directory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            // Chinese paths and branch names must be read as UTF-8, not the system code page.
            StandardOutputEncoding = System.Text.Encoding.UTF8,
            StandardErrorEncoding = System.Text.Encoding.UTF8,
        };
        info.Environment["GIT_OPTIONAL_LOCKS"] = "0"; // 连顺手抢锁都不要

        // Core runs as a Windows service under LocalSystem, while the workspace usually belongs to
        // the logged-in user. Since git 2.35.2 a repository whose owner is not the current user is
        // refused (dubious ownership): stdout is empty and the reason is only on stderr. Untreated,
        // every repository would be reported as "not a repository".
        // Only read-only state is queried here (rev-parse / status / for-each-ref); nothing from
        // the repository is executed.
        info.Environment["GIT_CONFIG_COUNT"] = "1";
        info.Environment["GIT_CONFIG_KEY_0"] = "safe.directory";
        info.Environment["GIT_CONFIG_VALUE_0"] = "*";

        using var process = Process.Start(info);
        if (process is null) return string.Empty;

        var output = process.StandardOutput.ReadToEndAsync();
        var error = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(6));
        try
        {
            await process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch { /* 已经退了 */ }
            Log.Write($"git {arguments} 在 {directory} 超过 6 秒没回，先当它不是仓库");
            return string.Empty;
        }

        var stdout = output.Result;
        // No output with the reason stuck on stderr (dubious ownership, permissions, wrong
        // directory): always log a line, otherwise the only thing visible later is "not a
        // repository" with no way to find out why.
        if (stdout.Trim().Length == 0 && error.Result.Trim() is { Length: > 0 } reason)
        {
            Log.Write($"git {arguments} 在 {directory} 没有输出：{reason.Split('\n')[0]}");
        }

        return stdout;
    }
}
