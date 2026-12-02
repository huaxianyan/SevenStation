using System.Diagnostics;
using System.IO;
using System.Text.Json;
using SevenStation.Core.Agents;
using SevenStation.Shared;

namespace SevenStation.Core.Rpc;

/// <summary>
/// Locate the Pi installed on this machine. We do not ship our own Pi; the copy under
/// ~/.pi/agent is used.
/// On Windows neither ~/.pi/agent/bin/pi.cmd nor the sh script can be started directly by
/// CreateProcess, so everything goes through node + pi-launcher.js, which resolves the
/// current version directory itself.
/// </summary>
public static class PiLocator
{
    public static string AgentDirectory => CoreSettings.Current.Agent(AgentRegistry.PiId)?.Directory ?? string.Empty;

    /// <summary>
    /// The entry point fed to node. Pi has two install layouts:
    /// the official installer puts it under <c>~/.pi/agent</c> with <c>bin/pi-launcher.js</c>;
    /// npm installs it somewhere like <c>%LOCALAPPDATA%\pi-node\current</c> with the entry at
    /// <c>node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js</c> (see the bin field
    /// of its package.json).
    /// Both must be recognised, otherwise a perfectly good install is reported as "no Pi".
    /// </summary>
    public static string LauncherPath => ResolveLaunchScript(AgentDirectory) ?? string.Empty;

    public static string? ResolveLaunchScript(string? directory)
    {
        if (string.IsNullOrWhiteSpace(directory))
        {
            return null;
        }

        var launcher = Path.Combine(directory, "bin", "pi-launcher.js");
        if (File.Exists(launcher))
        {
            return launcher;
        }

        return ResolveNpmEntry(Path.Combine(directory, "node_modules", "@earendil-works", "pi-coding-agent"));
    }

    /// <summary>Entry point of the npm layout: follow the package package.json first, fall back to the known path.</summary>
    private static string? ResolveNpmEntry(string package)
    {
        var manifest = Path.Combine(package, "package.json");
        if (File.Exists(manifest))
        {
            try
            {
                using var document = JsonDocument.Parse(File.ReadAllText(manifest));
                if (document.RootElement.TryGetProperty("bin", out var bin))
                {
                    var entry = bin.ValueKind == JsonValueKind.String
                        ? bin.GetString()
                        : bin.TryGetProperty("pi", out var named) ? named.GetString() : null;

                    if (!string.IsNullOrWhiteSpace(entry))
                    {
                        var resolved = Path.Combine(package, entry.Replace('/', Path.DirectorySeparatorChar));
                        if (File.Exists(resolved)) return resolved;
                    }
                }
            }
            catch (Exception)
            {
                // A broken package.json: try the fixed path below.
            }
        }

        foreach (var relative in new[] { "dist/bundle/cli.js", "dist/cli.js" })
        {
            var candidate = Path.Combine(package, relative.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(candidate)) return candidate;
        }

        return null;
    }

    public static bool IsPiDirectory(string? directory) => ResolveLaunchScript(directory) is not null;


    /// <summary>
    /// Whether this Pi accepts <c>--append-system-prompt</c>. Older versions exit with an error
    /// on unknown arguments, so ask <c>--help</c> once first; the result is cached per process.
    /// </summary>
    public static bool SupportsAppendSystemPrompt => HelpText.Value.Contains("--append-system-prompt", StringComparison.Ordinal);

    /// <summary>Whether <c>-e/--extension</c> is accepted: the per-turn discipline extension depends on it.</summary>
    public static bool SupportsExtensionFlag => HelpText.Value.Contains("--extension", StringComparison.Ordinal);

    private static readonly Lazy<string> HelpText = new(ProbeHelp);

    /// <summary>Run <c>pi --help</c> once and keep the raw text; a log line is written on first access, which is where "the rules did not apply" starts.</summary>
    private static string ProbeHelp()
    {
        var text = ReadHelp();
        if (text.Length == 0)
        {
            Log.Write("给 Pi 的界面说明：读不到 pi --help，按不支持处理（说明与扩展都没有注入）");
            return text;
        }

        Log.Write("给 Pi 的界面说明：--append-system-prompt "
            + (text.Contains("--append-system-prompt", StringComparison.Ordinal) ? "支持" : "不支持")
            + "，-e/--extension "
            + (text.Contains("--extension", StringComparison.Ordinal) ? "支持" : "不支持"));
        return text;
    }

    private static string ReadHelp()
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo(ResolveNode())
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                ArgumentList = { LauncherPath, "--help" },
            });
            if (process is null) return string.Empty;

            var text = process.StandardOutput.ReadToEndAsync();
            process.StandardError.ReadToEnd();
            return process.WaitForExit(4000) ? text.Result : string.Empty;
        }
        catch (Exception)
        {
            return string.Empty;
        }
    }

    /// <summary>Node interpreter: environment override first, then node from PATH, then the copy bundled with Pi.</summary>
    public static string ResolveNode()
    {
        var configured = CoreSettings.Current.Agent(AgentRegistry.PiId)?.Node;
        if (!string.IsNullOrWhiteSpace(configured) && File.Exists(configured))
        {
            return configured;
        }

        var overridePath = Environment.GetEnvironmentVariable("PI_GUI_NODE");
        if (!string.IsNullOrWhiteSpace(overridePath) && File.Exists(overridePath))
        {
            return overridePath;
        }

        // The npm layout keeps node next to Pi; the service account LOCALAPPDATA has no such thing.
        if (!string.IsNullOrEmpty(AgentDirectory))
        {
            var beside = Path.Combine(AgentDirectory, "node.exe");
            if (File.Exists(beside)) return beside;
        }

        var managed = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "pi-node", "current", "node.exe");
        if (File.Exists(managed))
        {
            return managed;
        }

        return "node";
    }


    /// <summary>
    /// Pi session directory. The two layouts differ:
    /// the official installer uses &lt;home&gt;\.pi\agent\sessions (sessions under the agent
    /// directory), npm uses &lt;home&gt;\.pi\sessions. Pick the one that exists; if neither does,
    /// answer with the agent layout.
    /// </summary>
    public static string SessionsDirectory()
    {
        var agent = AgentDirectory;
        var home = CoreSettings.Current.PiHome;

        var candidates = new List<string>();
        if (!string.IsNullOrEmpty(agent)) candidates.Add(Path.Combine(agent, "sessions"));
        if (!string.IsNullOrEmpty(home))
        {
            candidates.Add(Path.Combine(home, ".pi", "agent", "sessions"));
            candidates.Add(Path.Combine(home, ".pi", "sessions"));
        }

        foreach (var candidate in candidates)
        {
            if (Directory.Exists(candidate)) return candidate;
        }

        return candidates.Count > 0 ? candidates[0] : string.Empty;
    }

    public static void EnsureInstalled()
    {
        if (string.IsNullOrEmpty(AgentDirectory))
        {
            throw new InvalidOperationException(
                "还没有配置 Pi。在 Seven Station Core 的设置里填上 Pi 的安装目录，或设置环境变量 PI_AGENT_DIR 后重启 Seven Station Core。");
        }

        if (string.IsNullOrEmpty(LauncherPath) || !File.Exists(LauncherPath))
        {
            throw new FileNotFoundException(
                $"配置里的 Pi 目录下既没有 bin/pi-launcher.js，也没有 npm 包里的 dist/bundle/cli.js：{AgentDirectory}。检查目录是否被删掉或换过盘。");
        }
    }

    public static string Describe()
    {
        return $"node={ResolveNode()}; launcher={LauncherPath}";
    }

    /// <summary>
    /// The Pi version in effect (contents of <c>install\current-version</c>). The npm layout has
    /// no such file, so an empty string is returned and callers skip the "restart when the
    /// version does not match" check.
    /// </summary>
    public static string CurrentVersion()
    {
        try
        {
            var file = Path.Combine(AgentDirectory, "install", "current-version");
            return File.Exists(file) ? File.ReadAllText(file).Trim() : string.Empty;
        }
        catch
        {
            return string.Empty;
        }
    }

    public static bool TryStartProbe(out string detail)
    {
        try
        {
            EnsureInstalled();
            detail = Describe();
            return true;
        }
        catch (Exception ex)
        {
            detail = ex.Message;
            return false;
        }
    }
}
