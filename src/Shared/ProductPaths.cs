using System.IO;

namespace SevenStation.Shared;

/// <summary>
/// The two products have their own directories. Core is machine-wide - running as a service
/// there is no "current user", so data, token, config and logs live in
/// <c>%ProgramData%\SevenStation.Core</c>; the client is user-level.
/// </summary>
public static class ProductPaths
{
    /// <summary>
    /// Core root. <c>SEVENSTATION_CORE_HOME</c> moves it entirely; development and tests use that to stay isolated, so the copy in use is never touched.
    /// </summary>
    public static string CoreHome { get; } = Resolve(
        "SEVENSTATION_CORE_HOME",
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "SevenStation.Core"));

    public static string CoreTokenFile => Path.Combine(CoreHome, "token.txt");

    public static string CoreSettingsFile => Path.Combine(CoreHome, "settings.json");

    public static string CoreLogs => Path.Combine(CoreHome, "logs");

    /// <summary>Conversation database directory; <c>SEVENSTATION_DATA_DIR</c> overrides it (tests point it at a temp directory).</summary>
    public static string CoreDataDirectory => Resolve(
        "SEVENSTATION_DATA_DIR",
        Path.Combine(CoreHome, "data"));

    /// <summary>Client data: WebView2 cache, logs, center.json, UI preferences. Machine-wide pairing information lives elsewhere.</summary>
    public static string ClientHome { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "SevenStation");

    private static string Resolve(string variable, string fallback)
    {
        var value = Environment.GetEnvironmentVariable(variable);
        return string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
    }
}
