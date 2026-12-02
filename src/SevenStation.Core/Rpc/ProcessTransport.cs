using System.Diagnostics;
using System.IO;
using System.Text;

namespace SevenStation.Core.Rpc;

/// <summary>
/// A Pi subprocess started by Core itself. Only used when Core runs inside the user session
/// (direct run during development, or a user-level resident). Running as a service in
/// Session 0 goes through <see cref="RunnerClient"/>, otherwise Pi gets the SYSTEM environment.
/// </summary>
internal sealed class ProcessTransport : IPiTransport
{
    private readonly Process _process;

    private ProcessTransport(Process process) => _process = process;

    public Stream Input => _process.StandardInput.BaseStream;

    public TextReader Output => _process.StandardOutput;

    public TextReader Error => _process.StandardError;

    public bool HasExited
    {
        get
        {
            try
            {
                return _process.HasExited;
            }
            catch
            {
                return true;
            }
        }
    }

    public int ExitCode
    {
        get
        {
            try
            {
                return _process.ExitCode;
            }
            catch
            {
                return -1;
            }
        }
    }

    public static ProcessTransport Start(PiCommand command, string workingDirectory)
    {
        var psi = new ProcessStartInfo(command.Exe)
        {
            WorkingDirectory = workingDirectory,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false),
        };
        foreach (var argument in command.Arguments)
        {
            psi.ArgumentList.Add(argument);
        }

        // Pi home is derived from the real user: when Core was started by another account, the process own ~ is not the user ~.
        foreach (var pair in command.Environment)
        {
            psi.Environment[pair.Key] = pair.Value;
        }

        var process = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 Pi 子进程。");
        return new ProcessTransport(process);
    }

    public bool WaitForExit(TimeSpan timeout) => _process.WaitForExit((int)timeout.TotalMilliseconds);

    public void Kill()
    {
        try
        {
            _process.Kill(entireProcessTree: true);
        }
        catch
        {
            // Already gone.
        }
    }

    public ValueTask DisposeAsync()
    {
        try
        {
            _process.StandardInput.Close();
        }
        catch
        {
            // Already exited.
        }

        if (!WaitForExit(TimeSpan.FromSeconds(8)))
        {
            Kill();
        }

        _process.Dispose();
        return ValueTask.CompletedTask;
    }
}
