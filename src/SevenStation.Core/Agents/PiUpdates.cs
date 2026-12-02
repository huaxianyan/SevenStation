using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using SevenStation.Shared;

namespace SevenStation.Core.Agents;

/// <summary>
/// <summary>
/// Whether Pi itself and the installed extensions have a newer version.
///
/// The rule mirrors Pi <c>PackageManager.checkForAvailableUpdates()</c>
/// (core/package-manager.js): pinned entries are skipped (npm with an exact version or
/// range, git with any ref), npm compares semver, git compares the local upstream branch
/// against <c>ls-remote</c>. Any step failing counts as "no update": a failed check must
/// not raise an alarm in the UI.
/// Check only, never install: upgrading is a separate concern.
/// </summary>
/// </summary>
public sealed class PiUpdates
{
    /// <summary>How long a cached result may be reused after a manual "check for updates" (the automatic cadence is 6 hours).</summary>
    private static readonly TimeSpan ManualTtl = TimeSpan.FromMinutes(10);

    private static readonly HttpClient Http = new()
    {
        Timeout = TimeSpan.FromSeconds(8),
    };

    private readonly Func<string> _home;
    private readonly object _lock = new();
    private readonly SemaphoreSlim _gate = new(1, 1);

    private JsonObject? _snapshot;
    private DateTime _checkedAtUtc = DateTime.MinValue;
    private bool _checking;

    public PiUpdates(Func<string> home)
    {
        _home = home;
    }

    /// <summary>Result of the last check (a bare "checking" marker if there was none yet), replayed for clients that just connected.</summary>
    public JsonObject Current()
    {
        lock (_lock)
        {
            var copy = _snapshot is null
                ? new JsonObject()
                : _snapshot.DeepClone().AsObject();
            copy["type"] = "updates";
            copy["checking"] = _checking;
            return copy;
        }
    }

    /// <summary>Run one check. Concurrent callers share a single result instead of starting several network calls.</summary>
    public async Task<JsonObject> CheckAsync(bool force)
    {
        if (!force)
        {
            lock (_lock)
            {
                if (_snapshot is not null && DateTime.UtcNow - _checkedAtUtc < ManualTtl)
                {
                    return Current();
                }
            }
        }

        if (!await _gate.WaitAsync(0).ConfigureAwait(false))
        {
            // Someone is already checking; wait for their result.
            await _gate.WaitAsync().ConfigureAwait(false);
            _gate.Release();
            return Current();
        }

        try
        {
            lock (_lock)
            {
                _checking = true;
            }

            var home = _home();
            var agent = Path.Combine(home, ".pi", "agent");
            var pi = await CheckPiAsync(agent).ConfigureAwait(false);
            var packages = await CheckPackagesAsync(agent).ConfigureAwait(false);

            var snapshot = new JsonObject
            {
                ["type"] = "updates",
                ["checkedAt"] = DateTime.UtcNow.ToString("o"),
                ["pi"] = pi,
                ["packages"] = packages,
            };

            lock (_lock)
            {
                _snapshot = snapshot;
                _checkedAtUtc = DateTime.UtcNow;
                _checking = false;
            }

            // The automatic check is silent on success, so the UI cannot tell "really no update" from
            // "never checked". Write one line per result: that is where "why no notification" starts.
            var outdated = (snapshot["packages"] as JsonArray)?.OfType<JsonObject>()
                .Where(entry => entry["hasUpdate"]?.GetValue<bool>() == true)
                .Select(entry => entry["name"]?.GetValue<string>())
                .Where(name => !string.IsNullOrEmpty(name))
                .ToList() ?? [];
            var errors = (snapshot["packages"] as JsonArray)?.OfType<JsonObject>()
                .Where(entry => (entry["error"]?.GetValue<string>() ?? string.Empty).Length > 0)
                .Select(entry => entry["name"]?.GetValue<string>() + "（" + entry["error"]?.GetValue<string>() + "）")
                .ToList() ?? [];
            Log.Write($"检查更新完成：Pi {(snapshot["pi"] is JsonObject piEntry && piEntry["hasUpdate"]?.GetValue<bool>() == true ? "有新版 " + piEntry["latest"]?.GetValue<string>() : "已是最新")}，" +
                $"扩展 {outdated.Count} 个待更新{(outdated.Count > 0 ? "（" + string.Join("、", outdated) + "）" : string.Empty)}" +
                (errors.Count > 0 ? $"，{errors.Count} 个查询失败（{string.Join("、", errors)}）" : string.Empty));

            return Current();
        }
        finally
        {
            lock (_lock)
            {
                _checking = false;
            }

            _gate.Release();
        }
    }

    // ---- Pi itself ------------------------------------------------------

    private static async Task<JsonObject> CheckPiAsync(string agent)
    {
        var package = ReadInstalledPackage(agent);
        var installed = ReadInstalledPiVersion(agent, package);
        var entry = new JsonObject
        {
            ["name"] = "Pi",
            ["package"] = package,
            ["installed"] = installed,
            ["latest"] = string.Empty,
            ["hasUpdate"] = false,
            ["pinned"] = false,
            ["error"] = string.Empty,
        };

        // Not installed from npm (running from source, or installed elsewhere): there is no "latest" to compare against.
        if (installed.Length == 0 || package.Length == 0)
        {
            return entry;
        }

        try
        {
            var latest = await LatestNpmAsync(package).ConfigureAwait(false);
            entry["latest"] = latest;
            entry["hasUpdate"] = latest.Length > 0 && CompareVersions(latest, installed) > 0;
        }
        catch (Exception)
        {
            entry["error"] = "查不到 Pi 的最新版本";
        }

        return entry;
    }

    /// <summary>
    /// Which npm package the installed Pi came from: the one in dependencies of
    /// install/releases/<version>/package.json. Not hard-coded: an upstream rename does not
    /// need a change here.
    /// </summary>
    private static string ReadInstalledPackage(string agent)
    {
        try
        {
            var root = Path.Combine(agent, "install", "releases", ReadInstalledPi(agent));
            var file = Path.Combine(root, "package.json");
            if (!File.Exists(file) ||
                JsonNode.Parse(File.ReadAllText(file)) is not JsonObject payload ||
                payload["dependencies"] is not JsonObject dependencies)
            {
                return string.Empty;
            }

            foreach (var entry in dependencies)
            {
                if (!string.IsNullOrWhiteSpace(entry.Key))
                {
                    return entry.Key;
                }
            }
        }
        catch (Exception)
        {
            // Unreadable counts as not installed.
        }

        return string.Empty;
    }

    /// <summary>The version comes from the installed package itself; install/current-version is only a fallback.</summary>
    private static string ReadInstalledPiVersion(string agent, string package)
    {
        if (package.Length > 0)
        {
            var version = ReadPackageVersion(Path.Combine(
                agent, "install", "releases", ReadInstalledPi(agent), "node_modules", package));
            if (version.Length > 0)
            {
                return version;
            }
        }

        return ReadInstalledPi(agent);
    }

    private static string ReadInstalledPi(string agent)
    {
        try
        {
            var file = Path.Combine(agent, "install", "current-version");
            if (File.Exists(file))
            {
                var text = File.ReadAllText(file).Trim();
                if (text.Length > 0)
                {
                    return text;
                }
            }
        }
        catch (Exception)
        {
            // Unreadable means no version.
        }

        return string.Empty;
    }

    // ---- Extensions ------------------------------------------------------

    private async Task<JsonArray> CheckPackagesAsync(string agent)
    {
        var result = new JsonArray();
        foreach (var source in DeclaredPackages(agent))
        {
            var (kind, name) = SplitSource(source);
            if (name.Length == 0)
            {
                continue;
            }

            var entry = new JsonObject
            {
                ["source"] = source,
                ["kind"] = kind,
                ["name"] = name,
                ["installed"] = string.Empty,
                ["latest"] = string.Empty,
                ["hasUpdate"] = false,
                ["pinned"] = false,
                ["error"] = string.Empty,
            };

            try
            {
                switch (kind)
                {
                    case "npm":
                        entry["installed"] = ReadPackageVersion(
                            Path.Combine(agent, "npm", "node_modules", name));
                        entry["pinned"] = SourceHasVersion(source);
                        if (!entry["pinned"]!.GetValue<bool>() && entry["installed"]!.GetValue<string>().Length > 0)
                        {
                            var latest = await LatestNpmAsync(name).ConfigureAwait(false);
                            entry["latest"] = latest;
                            entry["hasUpdate"] = latest.Length > 0 &&
                                CompareVersions(latest, entry["installed"]!.GetValue<string>()) > 0;
                        }

                        break;

                    case "git":
                        var directory = Path.Combine(agent, "git", name);
                        entry["pinned"] = SourceHasVersion(source);
                        if (Directory.Exists(Path.Combine(directory, ".git")))
                        {
                            // Pinned entries still report which commit is installed, they just do not compare against the remote.
                            await CheckGitAsync(directory, entry, entry["pinned"]!.GetValue<bool>())
                                .ConfigureAwait(false);
                        }

                        break;
                }
            }
            catch (Exception)
            {
                entry["error"] = "查不到这个扩展的最新版本";
            }

            result.Add(entry);
        }

        return result;
    }

    private static async Task CheckGitAsync(string directory, JsonObject entry, bool pinned)
    {
        var head = (await GitAsync(directory, "rev-parse HEAD").ConfigureAwait(false)).Trim();
        entry["installed"] = head.Length > 7 ? head[..7] : head;

        // Pinned entries do not compare against the remote; neither do those with no upstream branch (nothing to compare with).
        if (pinned || head.Length == 0)
        {
            return;
        }

        var upstreamRef = (await GitAsync(directory, "rev-parse --abbrev-ref @{upstream}").ConfigureAwait(false)).Trim();
        var slash = upstreamRef.IndexOf('/');
        if (slash <= 0)
        {
            return;
        }

        var remote = upstreamRef[..slash];
        var branch = upstreamRef[(slash + 1)..];
        if (branch.Length == 0)
        {
            return;
        }

        // ls-remote returns "commit<TAB>ref"; split on any whitespace, otherwise the whole line is taken as the hash.
        var remoteLine = (await GitAsync(directory, $"ls-remote {remote} refs/heads/{branch}").ConfigureAwait(false)).Trim();
        var remoteHead = remoteLine.Split(new[] { ' ', '	' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? string.Empty;

        if (remoteHead.Length >= 7)
        {
            entry["latest"] = remoteHead[..7];
            entry["hasUpdate"] = !string.Equals(remoteHead, head, StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>Extension packages declared in settings.json (user-level config only, matching how Pi installs them).</summary>
    private static List<string> DeclaredPackages(string agent)
    {
        var list = new List<string>();
        try
        {
            var file = Path.Combine(agent, "settings.json");
            if (!File.Exists(file) ||
                JsonNode.Parse(File.ReadAllText(file)) is not JsonObject settings ||
                settings["packages"] is not JsonArray packages)
            {
                return list;
            }

            foreach (var entry in packages)
            {
                var text = entry?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(text))
                {
                    list.Add(text!);
                }
            }
        }
        catch (Exception)
        {
            // Unreadable config counts as no extensions.
        }

        return list;
    }

    private static (string Kind, string Name) SplitSource(string source)
    {
        if (source.StartsWith("npm:", StringComparison.OrdinalIgnoreCase))
        {
            return ("npm", BareName(source[4..].Trim()));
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

        return ("path", source);
    }

    /// <summary>
    /// An npm name may carry a range (<c>@scope/pkg@^1.2.3</c>); take the part before the
    /// version. The @ of a scope is at the start, so "@ after the last /" separates the two.
    /// </summary>
    private static string BareName(string text)
    {
        var at = text.LastIndexOf('@');
        return at > text.LastIndexOf('/') ? text[..at] : text;
    }

    /// <summary>A version or ref written into the source is pinned; Pi does not check those either.</summary>
    private static bool SourceHasVersion(string source)
    {
        var text = source.Contains(':') ? source[(source.IndexOf(':') + 1)..] : source;
        text = text.Trim();
        return text.IndexOf('@', text.StartsWith('@') ? 1 : 0) > 0;
    }

    // ---- The outside world ----------------------------------------------

    private static async Task<string> LatestNpmAsync(string name)
    {
        var url = "https://registry.npmjs.org/" + Uri.EscapeDataString(name) + "/latest";
        var text = await Http.GetStringAsync(url).ConfigureAwait(false);
        if (JsonNode.Parse(text) is JsonObject payload &&
            payload["version"]?.GetValue<string>() is { Length: > 0 } version)
        {
            return version;
        }

        return string.Empty;
    }

    private static async Task<string> GitAsync(string directory, string arguments)
    {
        var info = new ProcessStartInfo("git", arguments)
        {
            WorkingDirectory = directory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
        };

        using var process = Process.Start(info);
        if (process is null)
        {
            return string.Empty;
        }

        var output = await process.StandardOutput.ReadToEndAsync().ConfigureAwait(false);
        await process.WaitForExitAsync().ConfigureAwait(false);
        return output;
    }

    private static string ReadPackageVersion(string directory)
    {
        try
        {
            var file = Path.Combine(directory, "package.json");
            if (File.Exists(file) &&
                JsonNode.Parse(File.ReadAllText(file)) is JsonObject payload &&
                payload["version"]?.GetValue<string>() is { Length: > 0 } version)
            {
                return version;
            }
        }
        catch (Exception)
        {
            // No version read means empty.
        }

        return string.Empty;
    }

    /// <summary>
    /// Compare versions. Only one shape is recognised: three numeric segments plus an optional -prerelease, enough for the places Pi uses semver.
    /// </summary>
    internal static int CompareVersions(string left, string right)
    {
        var (leftNumbers, leftPre) = VersionParts(left);
        var (rightNumbers, rightPre) = VersionParts(right);

        for (var i = 0; i < Math.Max(leftNumbers.Length, rightNumbers.Length); i++)
        {
            var a = i < leftNumbers.Length ? leftNumbers[i] : 0;
            var b = i < rightNumbers.Length ? rightNumbers[i] : 0;
            if (a != b)
            {
                return a < b ? -1 : 1;
            }
        }

        // An update without the prerelease marker (1.0.0 > 1.0.0-beta.1).
        if (leftPre.Length == 0 && rightPre.Length > 0)
        {
            return 1;
        }

        if (rightPre.Length == 0 && leftPre.Length > 0)
        {
            return -1;
        }

        return string.Compare(leftPre, rightPre, StringComparison.OrdinalIgnoreCase);
    }

    private static (int[] Numbers, string Pre) VersionParts(string version)
    {
        var text = version.Trim();
        if (text.StartsWith('v') || text.StartsWith('V'))
        {
            text = text[1..];
        }

        var dash = text.IndexOf('-');
        var pre = dash >= 0 ? text[(dash + 1)..] : string.Empty;
        var core = dash >= 0 ? text[..dash] : text;
        // Drop build metadata (1.2.3+abc).
        var plus = core.IndexOf('+');
        if (plus >= 0)
        {
            core = core[..plus];
        }

        var parts = core.Split('.');
        var numbers = new int[parts.Length];
        for (var i = 0; i < parts.Length; i++)
        {
            numbers[i] = int.TryParse(parts[i], out var value) ? value : 0;
        }

        return (numbers, pre);
    }
}
