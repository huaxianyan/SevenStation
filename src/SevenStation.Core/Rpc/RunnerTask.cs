using System.Diagnostics;
using System.IO;
using System.Text;
using SevenStation.Shared;

namespace SevenStation.Core.Rpc;

/// <summary>
/// Owns the logon task that starts the execution proxy inside the user session.
///
/// Control used to be the only thing that created it, so an install that never opened Control
/// left Core without a proxy and Pi could not start at all. Core creates it too now: the service
/// runs as SYSTEM, which may register a task whose principal is the INTERACTIVE group
/// (S-1-5-4), so no user name has to be known and the task fires for whoever logs on.
/// </summary>
internal static class RunnerTask
{
    internal const string Name = "SevenStation Core Runner";

    private static readonly object Gate = new();
    private static DateTime _lastCheck = DateTime.MinValue;

    /// <summary>Creates the task when it is missing. Throttled: callers probe often.</summary>
    public static void Ensure()
    {
        lock (Gate)
        {
            var now = DateTime.UtcNow;
            if (now - _lastCheck < TimeSpan.FromMinutes(5))
            {
                return;
            }

            _lastCheck = now;
        }

        if (Exists())
        {
            return;
        }

        Create();
    }

    public static bool Exists() => Run("/query /tn \"" + Name + "\"").Code == 0;

    private static void Create()
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrEmpty(exe))
        {
            Log.Write("认不出自己的路径，建不了执行代理的登录任务。");
            return;
        }

        var file = Path.Combine(Path.GetTempPath(), "sevenstation-runner-task.xml");
        try
        {
            // Task Scheduler only accepts Unicode here: UTF-16LE with a BOM.
            File.WriteAllBytes(file, [0xFF, 0xFE, .. Encoding.Unicode.GetBytes(Xml(exe))]);

            var result = Run("/create /tn \"" + Name + "\" /xml \"" + file + "\" /f");
            Log.Write(result.Code == 0
                ? "已建好执行代理的登录任务。"
                : "建不了执行代理的登录任务：" + result.Text.Trim());
        }
        catch (Exception error)
        {
            Log.Write("建不了执行代理的登录任务：" + error.Message);
        }
        finally
        {
            try
            {
                File.Delete(file);
            }
            catch
            {
                // Best effort; the temp file is overwritten next time.
            }
        }
    }

    private static string Xml(string exe) => $"""
        <?xml version="1.0" encoding="UTF-16"?>
        <Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
          <RegistrationInfo>
            <Description>让 Pi 在登录的桌面会话里运行（Seven Station Core 通过它起 Pi）。</Description>
          </RegistrationInfo>
          <Triggers>
            <LogonTrigger>
              <Enabled>true</Enabled>
            </LogonTrigger>
          </Triggers>
          <Principals>
            <Principal id="Author">
              <GroupId>S-1-5-4</GroupId>
              <RunLevel>LeastPrivilege</RunLevel>
            </Principal>
          </Principals>
          <Settings>
            <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
            <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
            <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
            <AllowHardTerminate>true</AllowHardTerminate>
            <StartWhenAvailable>true</StartWhenAvailable>
            <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
            <IdleSettings>
              <StopOnIdleEnd>false</StopOnIdleEnd>
              <RestartOnIdle>false</RestartOnIdle>
            </IdleSettings>
            <AllowStartOnDemand>true</AllowStartOnDemand>
            <Enabled>true</Enabled>
            <Hidden>false</Hidden>
            <RunOnlyIfIdle>false</RunOnlyIfIdle>
            <WakeToRun>false</WakeToRun>
            <RestartOnFailure>
              <Interval>PT1M</Interval>
              <Count>3</Count>
            </RestartOnFailure>
            <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
            <Priority>7</Priority>
          </Settings>
          <Actions Context="Author">
            <Exec>
              <Command>{exe}</Command>
              <Arguments>--runner</Arguments>
            </Exec>
          </Actions>
        </Task>
        """;

    private static (int Code, string Text) Run(string arguments)
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo("schtasks.exe", arguments)
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            });

            if (process is null)
            {
                return (-1, "起不来 schtasks");
            }

            // Wait first, read after: reading a pipe that never closes blocks forever, and from a
            // service schtasks did stop answering at least once.
            if (!process.WaitForExit(8_000))
            {
                try
                {
                    process.Kill(entireProcessTree: true);
                }
                catch
                {
                    // Already gone; nothing to do.
                }

                return (-1, "schtasks 没在 8 秒内返回");
            }

            return (process.ExitCode, process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd());
        }
        catch (Exception error)
        {
            return (-1, error.Message);
        }
    }
}
