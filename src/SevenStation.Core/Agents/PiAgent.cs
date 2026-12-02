using SevenStation.Core.Rpc;

namespace SevenStation.Core.Agents;

/// <summary>
/// The card and capabilities of Pi as an Agent. Pi-specific paths, version and session directory stay here and never leak into Host dispatch.
/// </summary>
public static class PiAgent
{
    public static AgentDescriptor Describe()
    {
        // Core runs under the system account, so the process home is not the user home; the session directory is derived from PiHome.
        var home = CoreSettings.Current.PiHome;

        var agentDirectory = PiLocator.AgentDirectory;
        var launcher = PiLocator.LauncherPath;
        // The two install layouts put the session directory in different places; PiLocator picks (environment variables still win).
        var sessions = Environment.GetEnvironmentVariable("PI_CODING_AGENT_SESSION_DIR")
            ?? PiLocator.SessionsDirectory();

        return new AgentDescriptor(
            AgentRegistry.PiId,
            "Pi",
            InstalledVersion(agentDirectory),
            File.Exists(launcher),
            new AgentCapabilities
            {
                Tools = true,
                ThinkingLevels = true,
                Models = true,
                ContextUsage = true,
                Compaction = true,
                Extensions = true,
                Skills = true,
                Commands = true,
                Attachments = true,
            },
            [
                new AgentInfoRow("版本", InstalledVersion(agentDirectory)),
                new AgentInfoRow("程序目录", agentDirectory),
                new AgentInfoRow("会话目录", sessions),
            ]);
    }

    /// <summary>When several versions are installed, report the most recent; empty when unreadable, the UI shows unknown.</summary>
    private static string InstalledVersion(string agentDirectory)
    {
        try
        {
            var releases = Path.Combine(agentDirectory, "install", "releases");
            if (!Directory.Exists(releases))
            {
                return "";
            }

            return Directory.GetDirectories(releases)
                .Select(Path.GetFileName)
                .Where(name => !string.IsNullOrWhiteSpace(name))
                .OrderByDescending(name => name, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault() ?? "";
        }
        catch
        {
            return "";
        }
    }
}
