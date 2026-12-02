using System.Diagnostics;
using System.Runtime.InteropServices;
using SevenStation.Shared;

namespace SevenStation.Core;

/// <summary>
/// Administrator rights. Interactive start of Core requires it: changing the listen address,
/// touching firewall rules and restarting the service all need it, and asking once up front
/// beats a prompt per action. The service role and the execution proxy do not need it (the
/// former is SYSTEM already, the latter deliberately runs unprivileged so Pi never inherits
/// an admin identity).
/// </summary>
internal static class Elevation
{
    private const uint TokenQuery = 0x0008;
    private const int TokenElevation = 20;

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int kind, out int data, int length, out int returned);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static bool IsElevated
    {
        get
        {
            if (!OpenProcessToken(GetCurrentProcess(), TokenQuery, out var token))
            {
                return false;
            }

            try
            {
                return GetTokenInformation(token, TokenElevation, out var elevated, sizeof(int), out _) && elevated != 0;
            }
            finally
            {
                CloseHandle(token);
            }
        }
    }

    /// <summary>
    /// Restart itself elevated. Carries the <c>--elevated</c> marker so the relaunched copy does not ask again - even if the permission check is buggy, this cannot become an infinite UAC loop.
    /// </summary>
    public static bool Relaunch()
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrEmpty(exe))
        {
            return false;
        }

        var script = $"Start-Process -FilePath '{exe}' -ArgumentList '--elevated' -Verb RunAs";
        try
        {
            using var process = Process.Start(new ProcessStartInfo("powershell.exe")
            {
                Arguments = "-NoProfile -WindowStyle Hidden -Command \"" + script.Replace("\"", "\\\"") + "\"",
                UseShellExecute = false,
                CreateNoWindow = true,
            });

            // Start-Process returns on its own; a declined UAC shows up as an error in its output, so all we can check is whether it started.
            return process is not null && process.WaitForExit(15000) && process.ExitCode == 0;
        }
        catch (Exception error)
        {
            Log.Write("起不了管理员进程：" + error.Message, error);
            return false;
        }
    }
}
