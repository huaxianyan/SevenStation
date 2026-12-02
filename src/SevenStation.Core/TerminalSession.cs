using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using SevenStation.Shared;

namespace SevenStation.Core;

/// <summary>
/// The persistent shell behind one conversation.
/// Uses <c>pwsh -Command -</c>: commands are fed line by line on stdin, variables and working
/// directory persist, and neither a PTY nor a terminal emulator in the front-end is needed.
/// The price is that interactive full-screen programs (vim, top) do not work.
/// </summary>
internal sealed partial class TerminalSession : IDisposable
{
    private const int MaxBuffer = 64 * 1024;

    private readonly Process _process;
    private readonly StringBuilder _tail = new();
    private readonly object _gate = new();

    public TerminalSession(string cwd, Action<string> onOutput, Action<int> onExit)
    {
        Cwd = cwd;
        ShellName = OperatingSystem.IsWindows() ? "PowerShell" : "bash";
        var (shell, arguments) = ResolveShell();

        var info = new ProcessStartInfo
        {
            FileName = shell,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = cwd,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };

        foreach (var argument in arguments)
        {
            info.ArgumentList.Add(argument);
        }

        _process = new Process { StartInfo = info, EnableRaisingEvents = true };
        _process.OutputDataReceived += (_, e) => Emit(e.Data, onOutput);
        _process.ErrorDataReceived += (_, e) => Emit(e.Data, onOutput);
        _process.Exited += (_, _) => onExit(_process.ExitCode);

        _process.Start();
        _process.BeginOutputReadLine();
        _process.BeginErrorReadLine();

        if (OperatingSystem.IsWindows())
        {
            // Chinese and newlines go as UTF-8; GBK creeping in would render as garbage.
            Write("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8");
            Write("Write-Output ('PowerShell ' + $PSVersionTable.PSVersion + '  ' + (Get-Location).Path)");
        }
        else
        {
            Write("echo \"bash $BASH_VERSION  $PWD\"");
        }
    }

    /// <summary>Name shown in the UI. PowerShell on Windows, bash elsewhere.</summary>
    public string ShellName { get; }

    public string Cwd { get; set; }

    public bool Running => !_process.HasExited;

    public string Tail
    {
        get
        {
            lock (_gate)
            {
                return _tail.ToString();
            }
        }
    }

    public void Write(string line)
    {
        if (_process.HasExited)
        {
            return;
        }

        try
        {
            _process.StandardInput.WriteLine(line);
            _process.StandardInput.Flush();
        }
        catch (Exception ex)
        {
            Log.Write("终端写入失败", ex);
        }
    }

    public void Dispose()
    {
        try
        {
            if (!_process.HasExited)
            {
                _process.StandardInput.Close();
                if (!_process.WaitForExit(1500))
                {
                    _process.Kill(entireProcessTree: true);
                }
            }
        }
        catch
        {
            // Ignore failures on close.
        }
        finally
        {
            _process.Dispose();
        }
    }

    /// <summary>
    /// Prefer pwsh (7+), fall back to the bundled powershell; bash reading stdin elsewhere.
    /// </summary>
    private static (string Shell, string[] Arguments) ResolveShell()
    {
        if (!OperatingSystem.IsWindows())
        {
            return ("/bin/bash", new[] { "-s" });
        }

        var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        var hasPwsh = path
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Any(directory => File.Exists(Path.Combine(directory, "pwsh.exe")));

        var shell = hasPwsh ? "pwsh" : "powershell.exe";
        return (shell, new[] { "-NoProfile", "-NoLogo", "-NonInteractive", "-Command", "-" });
    }

    private void Emit(string? line, Action<string> onOutput)
    {
        if (line is null)
        {
            return;
        }

        var text = StripAnsi(line) + "\n";
        lock (_gate)
        {
            _tail.Append(text);
            if (_tail.Length > MaxBuffer)
            {
                _tail.Remove(0, _tail.Length - MaxBuffer);
            }
        }

        onOutput(text);
    }

    /// <summary>Strip colour and cursor control sequences: the UI is plain text, where they only become garbage.</summary>
    private static string StripAnsi(string text)
    {
        var stripped = CsiSequence().Replace(text, string.Empty);
        stripped = OscSequence().Replace(stripped, string.Empty);
        return stripped.Replace("\r", string.Empty);
    }

    [GeneratedRegex(@"\x1B\[[0-9;?]*[ -/]*[@-~]")]
    private static partial Regex CsiSequence();

    [GeneratedRegex(@"\x1B\][^\x07\x1B]*(\x07|\x1B\\)")]
    private static partial Regex OscSequence();
}
