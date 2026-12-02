using System.IO;
using Microsoft.Win32;
using SevenStation.Core.Rpc;
using System.Text.Json;
using System.Text.Json.Serialization;
using SevenStation.Shared;

namespace SevenStation.Core;

/// <summary>
/// Seven Station Core settings. A fresh install does not ask where Pi lives: the first
/// start probes for it, records what it found, and later starts follow the config. Pi is
/// just the first Agent implementation; entries are grouped by Agent so others can be
/// added without changing the structure.
/// </summary>
public sealed class CoreSettings
{
    private static readonly JsonSerializerOptions Format = new()
    {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static CoreSettings Current { get; private set; } = new();

    /// <summary>Listen address. The environment variable wins over this, so dev runs can switch ports.</summary>
    public string Listen { get; set; } = "http://127.0.0.1:8787";

    public Dictionary<string, AgentSettings> Agents { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public AgentSettings? Agent(string id) =>
        Agents.TryGetValue(id, out var found) ? found : null;

    /// <summary>
    /// Home directory of the user who owns Pi. Running as a service under the system account,
    /// the process home is C:\Windows\system32\config\systemprofile, while skills,
    /// extensions and sessions live in the real user home. Always read it from here, never
    /// from the process UserProfile.
    /// </summary>
    public string PiHome
    {
        get
        {
            var home = Agent("pi")?.Home;
            if (!string.IsNullOrWhiteSpace(home) && Directory.Exists(home))
            {
                return home;
            }

            return Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        }
    }

    /// <summary>
    /// Load the config. When the file is missing, probe installed Agents first and write the
    /// file back; that is how a fresh install picks up Pi. A failed probe still writes the
    /// file, and the UI can fill it in later.
    /// </summary>
    public static CoreSettings LoadOrInitialize(string path)
    {
        var exists = File.Exists(path);
        CoreSettings settings;
        if (exists)
        {
            try
            {
                settings = JsonSerializer.Deserialize<CoreSettings>(File.ReadAllText(path), Format) ?? new CoreSettings();
            }
            catch (JsonException ex)
            {
                Log.Write($"配置读不出来，按默认值重来：{ex.Message}");
                settings = new CoreSettings();
            }
        }
        else
        {
            settings = new CoreSettings();
        }

        var discovered = settings.DiscoverMissingAgents() | settings.FillMissingHomes();
        if (!exists || discovered)
        {
            settings.Save(path);
            Log.Write((exists ? "配置里缺的 Agent 已补上：" : "首次启动，已生成配置：") + path);
        }

        Current = settings;
        return settings;
    }

    public void Save(string path)
    {
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }

        File.WriteAllText(path, JsonSerializer.Serialize(this, Format));
    }

    public bool DiscoverMissingAgents()
    {
        var changed = false;
        var pi = FindPi();
        if (pi is not null && !IsUsable(Agent("pi")))
        {
            Agents["pi"] = pi;
            Log.Write($"找到 Pi：{pi.Directory}");
            changed = true;
        }

        // Pi needs a recent node (1.5.x requires 22+). The service account PATH differs from
        // your login PATH and often only has an old node, which dies with a syntax error.
        var current = Agent("pi");

        // Re-check a configured node too: an earlier version may have picked the old system
        // node (Pi 1.5 needs 22+), which would leave subprocesses failing on syntax errors.
        if (current is not null && !string.IsNullOrWhiteSpace(current.Node))
        {
            var version = File.Exists(current.Node) ? NodeVersion(current.Node) : null;
            if (version is null || version.Major < 22)
            {
                Log.Write($"配置里的 node 版本太低或不存在（{current.Node}），重新找");
                current.Node = null;
            }
        }

        if (current is not null && string.IsNullOrWhiteSpace(current.Node))
        {
            var node = FindNode();
            if (node is not null)
            {
                current.Node = node;
                Log.Write($"用这个 node 跑 Pi：{node}");
                changed = true;
            }
        }

        return changed;
    }

    /// <summary>
    /// Pick a node that can run Pi: try common install paths and PATH, run --version, keep
    /// the highest. Only called when the config has no node.
    /// </summary>
    private static string? FindNode()
    {
        var candidates = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var directory in (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
                     .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            candidates.Add(Path.Combine(directory.Trim(), "node.exe"));
        }

        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var usersRoot = Path.Combine(Path.GetDirectoryName(windows) ?? "C:", "Users");

        foreach (var programFiles in new[]
                 {
                     Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                     Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                 })
        {
            if (!string.IsNullOrEmpty(programFiles))
            {
                candidates.Add(Path.Combine(programFiles, "nodejs", "node.exe"));
            }
        }

        try
        {
            foreach (var user in Directory.GetDirectories(usersRoot))
            {
                candidates.Add(Path.Combine(user, "scoop", "apps", "nodejs", "current", "node.exe"));
                // The node Pi installed itself: the service account LOCALAPPDATA points at the system
                // directory, so it is only found by scanning user homes.
                candidates.Add(Path.Combine(user, "AppData", "Local", "pi-node", "current", "node.exe"));

                var nvm = Path.Combine(user, "AppData", "Roaming", "nvm");
                if (Directory.Exists(nvm))
                {
                    foreach (var version in Directory.GetDirectories(nvm, "v*"))
                    {
                        candidates.Add(Path.Combine(version, "node.exe"));
                    }
                }

                foreach (var programFiles in new[] { "Program Files", "Program Files (x86)" })
                {
                    candidates.Add(Path.Combine(user, "AppData", "Local", programFiles, "nodejs", "node.exe"));
                }
            }
        }
        catch (Exception)
        {
            // A user directory that cannot be read does not invalidate the candidates found so far.
        }

        string? best = null;
        var bestVersion = new Version(0, 0);
        foreach (var candidate in candidates)
        {
            if (!File.Exists(candidate))
            {
                continue;
            }

            var version = NodeVersion(candidate);
            if (version is null || version <= bestVersion)
            {
                continue;
            }

            best = candidate;
            bestVersion = version;
        }

        return best;
    }

    private static Version? NodeVersion(string nodePath)
    {
        try
        {
            using var process = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(nodePath, "--version")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            });
            if (process is null)
            {
                return null;
            }

            var output = process.StandardOutput.ReadToEnd().Trim();
            if (!process.WaitForExit(3000))
            {
                try { process.Kill(true); } catch (Exception) { }
                return null;
            }

            return Version.TryParse(output.TrimStart('v', 'V'), out var version) ? version : null;
        }
        catch (Exception)
        {
            return null;
        }
    }

    /// <summary>
    /// PI_AGENT_DIR as set by a logged-in user. The service account cannot see user
    /// variables; only the per-user registry hive has them. That hive is not mounted while
    /// the user is logged out, so a miss falls back to scanning user profiles.
    /// </summary>
    private static IEnumerable<string> UserEnvironmentPiDirectories()
    {
        string[] sids;
        try
        {
            using var users = Registry.Users;
            sids = users.GetSubKeyNames();
        }
        catch (Exception)
        {
            yield break;
        }

        foreach (var sid in sids)
        {
            string? value = null;
            try
            {
                using var environment = Registry.Users.OpenSubKey(sid + @"\Environment");
                value = environment?.GetValue("PI_AGENT_DIR") as string;
            }
            catch (Exception)
            {
                // A hive belonging to another user that cannot be read is skipped, not an error.
            }

            if (string.IsNullOrWhiteSpace(value)) continue;
            yield return Environment.ExpandEnvironmentVariables(value.Trim());
        }
    }

    /// <summary>
    /// Home directories of all users: ProfileList in the registry is the most complete
    /// source (homes can live on another drive or be custom paths), with directories under
    /// C:\Users as a fallback.
    /// </summary>
    private static IEnumerable<string> UserHomes()
    {
        var homes = new List<string>();

        try
        {
            using var list = Registry.LocalMachine.OpenSubKey(
                @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList");
            foreach (var sid in list?.GetSubKeyNames() ?? [])
            {
                using var entry = list?.OpenSubKey(sid);
                if (entry?.GetValue("ProfileImagePath") is not string raw) continue;

                var home = Environment.ExpandEnvironmentVariables(raw);
                // The system account and the default profile never have Pi; scanning them is wasted work.
                var name = Path.GetFileName(home.TrimEnd(Path.DirectorySeparatorChar));
                if (string.Equals(name, "systemprofile", StringComparison.OrdinalIgnoreCase)) continue;
                if (string.Equals(name, "Default", StringComparison.OrdinalIgnoreCase)) continue;
                if (Directory.Exists(home)) homes.Add(home);
            }
        }
        catch (Exception)
        {
            // Without the registry, the fallback below is all we have.
        }

        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var usersRoot = Path.Combine(Path.GetDirectoryName(windows) ?? "C:", "Users");
        try
        {
            foreach (var directory in Directory.GetDirectories(usersRoot))
            {
                if (!homes.Contains(directory, StringComparer.OrdinalIgnoreCase)) homes.Add(directory);
            }
        }
        catch (Exception)
        {
        }

        return homes;
    }

    private static IEnumerable<(string Directory, string Home)> ProfileCandidates()
    {
        // The service account home is under C:\Windows\system32\config; real user
        // directories come from the registry and C:\Users.
        var users = UserHomes().ToList();
        if (users.Count == 0)
        {
            yield break;
        }

        var found = new List<(string Directory, string Home, DateTime Stamp)>();
        foreach (var user in users)
        {
            // Both install layouts are checked: the official installer uses .pi\agent, npm uses AppData\Local\pi-node\current.
            try
            {
                foreach (var directory in new[]
                         {
                             Path.Combine(user, ".pi", "agent"),
                             Path.Combine(user, "AppData", "Local", "pi-node", "current"),
                         })
                {
                    var script = PiLocator.ResolveLaunchScript(directory);
                    if (script is null) continue;
                    found.Add((directory, user, File.GetLastWriteTimeUtc(script)));
                }
            }
            catch (Exception)
            {
            }
        }

        foreach (var entry in found.OrderByDescending(item => item.Stamp))
        {
            yield return (entry.Directory, entry.Home);
        }
    }

    /// <summary>
    /// Older configs recorded the directory but not the home. When the directory sits under
    /// a user home, restore it: running as a service without it makes Pi look under the
    /// system account ~/.pi.
    /// </summary>
    public bool FillMissingHomes()
    {
        var changed = false;
        foreach (var agent in Agents.Values)
        {
            if (string.IsNullOrWhiteSpace(agent.Directory))
            {
                continue;
            }

            // The service account own home in the config is wrong (Pi would look there), so fix it too.
            if (!string.IsNullOrWhiteSpace(agent.Home) && !IsSystemProfile(agent.Home))
            {
                continue;
            }

            var home = HomeOf(agent.Directory);
            if (home is not null)
            {
                agent.Home = home;
                changed = true;
            }
        }

        return changed;
    }

    /// <summary>
    /// The service account own home (systemprofile). Writing it to the config makes Pi look
    /// there and find nothing.
    /// </summary>
    private static bool IsSystemProfile(string home)
    {
        var normalized = home.Replace('/', '\\').TrimEnd('\\');
        return normalized.EndsWith(@"\config\systemprofile", StringComparison.OrdinalIgnoreCase);
    }

    private static string? HomeOf(string agentDirectory)
    {
        // npm layout: <home>\AppData\Local\pi-node\current
        var segments = agentDirectory.Replace('/', '\\').TrimEnd('\\').Split('\\');
        if (segments.Length >= 4
            && string.Equals(segments[^1], "current", StringComparison.OrdinalIgnoreCase)
            && string.Equals(segments[^2], "pi-node", StringComparison.OrdinalIgnoreCase)
            && string.Equals(segments[^3], "Local", StringComparison.OrdinalIgnoreCase)
            && string.Equals(segments[^4], "AppData", StringComparison.OrdinalIgnoreCase))
        {
            return segments.Length >= 5
                ? string.Join('\\', segments[..^4])
                : null;
        }

        var pi = Path.GetDirectoryName(agentDirectory);
        if (pi is null || !string.Equals(Path.GetFileName(pi), ".pi", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var home = Path.GetDirectoryName(pi);
        return string.IsNullOrEmpty(home) || !Directory.Exists(home) ? null : home;
    }

    private static bool IsUsable(AgentSettings? agent) =>
        agent is not null && Directory.Exists(agent.Directory);

    /// <summary>
    /// Locate the Pi install. Pi puts the agent under the user home at a fixed path, so a
    /// few well-known locations are enough. PI_AGENT_DIR wins, which is how a service
    /// account is pointed at it.
    /// </summary>
    private static AgentSettings? FindPi()
    {
        var candidates = new List<string>();

        // Machine-level variables (visible to the service and every account).
        var fromEnvironment = Environment.GetEnvironmentVariable("PI_AGENT_DIR");
        if (!string.IsNullOrWhiteSpace(fromEnvironment))
        {
            candidates.Add(fromEnvironment.Trim());
        }

        // User variables: running as a service, Environment.GetEnvironmentVariable only returns
        // the machine-level set. Values set in the "Environment Variables" dialog live in
        // HKEY_USERS\<SID>\Environment and must be read directly.
        candidates.AddRange(UserEnvironmentPiDirectories());

        var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (!string.IsNullOrEmpty(profile))
        {
            candidates.Add(Path.Combine(profile, ".pi", "agent"));
        }

        var common = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
        if (!string.IsNullOrEmpty(common))
        {
            candidates.Add(Path.Combine(common, "pi", "agent"));
        }

        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (!string.IsNullOrEmpty(local))
        {
            candidates.Add(Path.Combine(local, "pi", "agent"));
        }

        foreach (var candidate in candidates)
        {
            if (PiLocator.IsPiDirectory(candidate))
            {
                return new AgentSettings
                {
                    Directory = candidate,
                    Home = HomeOf(candidate) ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                };
            }
        }

        // Running as a service, Seven Station Core uses the system account, whose home has no
        // Pi; Pi lives under some real user home. Scan the user directories and take the most
        // recently touched one; this is how a fresh install finds Pi.
        foreach (var (directory, home) in ProfileCandidates())
        {
            if (PiLocator.IsPiDirectory(directory))
            {
                return new AgentSettings { Directory = directory, Home = home };
            }
        }

        return null;
    }
}

/// <summary>
/// Where an Agent lives on this machine. <see cref="Node"/> is for Agents that need
/// their own interpreter; currently only Pi uses it (Windows runs the launcher through
/// node).
/// </summary>
public sealed class AgentSettings
{
    public string Directory { get; set; } = string.Empty;

    public string? Node { get; set; }

    /// <summary>
    /// Which user home to run this Agent under. Running as a service, the process belongs
    /// to the system account, while Pi config and keys live in the real user home, so it
    /// must be pointed there explicitly.
    /// </summary>
    public string? Home { get; set; }
}
