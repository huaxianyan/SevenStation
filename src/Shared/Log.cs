using System.IO;

namespace SevenStation.Shared;

/// <summary>
/// Minimal runtime log. Neither process has a Control window, so when something goes wrong a file is the only evidence. Each process calls <see cref="Initialize"/> once at startup, writes to its own directory, and truncates past 1 MB.
/// </summary>
public static class Log
{
    private static readonly object Gate = new();
    private static string _path = DefaultPath();

    public static string FilePath => _path;

    /// <summary>Example: <c>Log.Initialize(ProductPaths.CoreLogs, "center.log")</c>. Takes an absolute directory.</summary>
    public static void Initialize(string directory, string fileName = "app.log")
    {
        _path = Path.Combine(directory, fileName);
    }

    public static void Write(string message)
    {
        try
        {
            lock (Gate)
            {
                var directory = Path.GetDirectoryName(_path);
                if (!string.IsNullOrEmpty(directory))
                {
                    Directory.CreateDirectory(directory);
                }

                var info = new FileInfo(_path);
                if (info.Exists && info.Length > 1024 * 1024)
                {
                    File.Delete(_path);
                }

                File.AppendAllText(
                    _path,
                    $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}{Environment.NewLine}");
            }
        }
        catch
        {
            // If the log cannot be written, so be it: logging must never crash the process.
        }
    }

    public static void Write(string message, Exception? exception)
    {
        Write(exception is null ? message : $"{message} :: {exception.GetType().Name}: {exception.Message}{Environment.NewLine}{exception.StackTrace}");
    }

    private static string DefaultPath() =>
        Path.Combine(ProductPaths.ClientHome, "logs", "app.log");
}
